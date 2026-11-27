import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { answerAssistantQuestion, type AssistantAnswer, type AssistantData } from "@/lib/assistant/analytics";
import { answerWithClaude, AgentLimitError } from "@/lib/assistant/agent";
import { messageRows } from "@/lib/assistant/rows";
import { callClaude, ClaudeError, resolveClaudeModel } from "@/lib/assistant/claude-client";
import { assistantTools, runAssistantTool } from "@/lib/assistant/tools";
import { isInvalidRefreshTokenError } from "@/lib/supabase/auth-errors";
import { createClient } from "@/lib/supabase/server";
import { isQuotesSchemaMissing } from "@/lib/quotes/server";
import { loadMembership } from "@/lib/quotes/membership";
import { legacyRolePermissions } from "@/lib/team/permissions";

const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// حد الاستهلاك لكل مستخدم: عدد الأسئلة في الدقيقة. يعمل لكل عملية خادم (لا يُشارك بين نسخ متعددة).
const rateWindowMs = 60_000;
const rateLimit = 20;
const requestTimes = new Map<string, number[]>();

function withinRateLimit(userId: string) {
  const now = Date.now();
  const recent = (requestTimes.get(userId) ?? []).filter((time) => now - time < rateWindowMs);
  if (recent.length >= rateLimit) {
    requestTimes.set(userId, recent);
    return false;
  }
  recent.push(now);
  requestTimes.set(userId, recent);
  return true;
}

export type AssistantMode = "ai" | "rules" | "rules_fallback";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "بيانات الطلب غير صالحة." }, { status: 400 });
  }
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "بيانات الطلب غير صالحة." }, { status: 400 });
  }
  const payload = body as { question?: unknown; conversationId?: unknown; image?: unknown };
  const question = typeof payload.question === "string" ? payload.question.trim() : "";
  let image: import("@/lib/assistant/claude-client").ClaudeImageBlock | undefined;
  if (payload.image !== undefined) {
    if (!payload.image || typeof payload.image !== "object") return NextResponse.json({ error: "صيغة الصورة غير صالحة." }, { status: 400 });
    const candidate = payload.image as { mediaType?: unknown; data?: unknown };
    const supported = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;
    if (typeof candidate.mediaType !== "string" || !supported.includes(candidate.mediaType as typeof supported[number]) || typeof candidate.data !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(candidate.data) || candidate.data.length > 3_700_000) {
      return NextResponse.json({ error: "ارفع صورة JPEG أو PNG أو GIF أو WebP بحجم لا يتجاوز 2.7 ميغابايت." }, { status: 400 });
    }
    const bytes = Buffer.from(candidate.data, "base64");
    if (bytes.length > 2_700_000 || bytes.toString("base64") !== candidate.data) return NextResponse.json({ error: "حجم الصورة أو ترميزها غير صالح." }, { status: 400 });
    const magicValid = candidate.mediaType === "image/jpeg" ? bytes[0] === 0xff && bytes[1] === 0xd8
      : candidate.mediaType === "image/png" ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      : candidate.mediaType === "image/gif" ? bytes.subarray(0, 3).toString("ascii") === "GIF"
      : bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP";
    if (!magicValid) return NextResponse.json({ error: "نوع الصورة لا يطابق محتواها." }, { status: 400 });
    image = { type: "image", source: { type: "base64", media_type: candidate.mediaType as typeof supported[number], data: candidate.data } };
  }
  const conversationId = typeof payload.conversationId === "string" ? payload.conversationId : null;
  if ((!question && !image) || question.length > 2000) {
    return NextResponse.json({ error: "اكتب سؤالًا لا يتجاوز 2000 حرف." }, { status: 400 });
  }
  if (conversationId && !idPattern.test(conversationId)) {
    return NextResponse.json({ error: "معرّف المحادثة غير صالح." }, { status: 400 });
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError && isInvalidRefreshTokenError(authError)) {
    return NextResponse.json({ error: "انتهت صلاحية الجلسة. سجّل الدخول مجددًا." }, { status: 401 });
  }
  if (authError && authError.name !== "AuthSessionMissingError") {
    return NextResponse.json({ error: "تعذر التحقق من جلسة الدخول." }, { status: 401 });
  }
  if (!user || !user.email_confirmed_at) {
    return NextResponse.json({ error: "سجّل الدخول ببريد مؤكد للمتابعة." }, { status: 401 });
  }
  if (!withinRateLimit(user.id)) {
    return NextResponse.json({ error: "أرسلت أسئلة كثيرة في وقت قصير. انتظر دقيقة ثم أعد المحاولة." }, { status: 429 });
  }
  const membershipLookup = await loadMembership(supabase, user.id, legacyRolePermissions);
  const membershipError = membershipLookup.error;
  const membership = membershipLookup.data?.status === "active" ? membershipLookup.data : null;
  if (membershipError) {
    return NextResponse.json({ error: "تعذر التحقق من ملف الشركة." }, { status: 500 });
  }
  if (!membership) {
    return NextResponse.json({ error: "أنشئ ملف الشركة قبل استخدام المساعد." }, { status: 403 });
  }
  const organizationId = membership.organization_id;

  // المسار الأول: Claude مع أدوات القراءة، عند توفر المفتاح.
  let answer: AssistantAnswer | null = null;
  let pendingActions: import("@/lib/assistant/tools").PendingAssistantAction[] = [];
  let mode: AssistantMode = "rules";
  const apiKey = (process.env.ANTHROPIC_API_KEY ?? "").trim();
  if (apiKey) {
    try {
      const ai = await answerWithClaude({
        question,
        image,
        apiKey,
        model: resolveClaudeModel(process.env.ANTHROPIC_MODEL),
        context: {
          supabase: supabase as unknown as Parameters<typeof answerWithClaude>[0]["context"]["supabase"],
          organizationId,
          role: membership.role,
          permissions: membership.permissions,
        },
        deps: { call: callClaude, runTool: runAssistantTool, tools: assistantTools },
      });
      answer = { content: ai.content, sources: ai.sources };
      pendingActions = ai.pendingActions;
      mode = "ai";
    } catch (error) {
      // لا نطبع المفتاح ولا تفاصيل الاستجابة؛ الخطأ مصنّف فقط.
      const reason = error instanceof ClaudeError || error instanceof AgentLimitError ? error.message : "خطأ غير متوقع";
      console.error("Assistant Claude path failed:", reason);
      mode = "rules_fallback";
    }
  }

  // المسار الثاني: الإجابة بالقواعد الثابتة، وهو الاحتياطي عند غياب المفتاح أو تعطل الخدمة.
  if (!answer) {
    const loaded = await loadRulesData(supabase, organizationId);
    if (!loaded.ok) return NextResponse.json({ error: loaded.error }, { status: 500 });
    answer = answerAssistantQuestion(question, loaded.data);
  }

  const savedQuestion = image ? `${question || "تحليل صورة منتج"} [صورة مرفقة غير محفوظة]` : question;
  const title = (question || "بحث عن منتج من صورة").slice(0, 120);
  let conversationIdValue = conversationId;
  const transientResponse = () => {
    const createdAt = new Date().toISOString();
    return NextResponse.json({
      conversationId: null,
      persistenceAvailable: false,
      mode,
      messages: [
        { id: randomUUID(), role: "user", content: savedQuestion, sources: [], created_at: createdAt },
        { id: randomUUID(), role: "assistant", content: answer!.content, sources: answer!.sources, created_at: createdAt, mode, pendingActions },
      ],
      answer,
      pendingActions,
    });
  };
  if (conversationIdValue) {
    const { data: conversation, error } = await supabase
      .from("assistant_conversations")
      .select("id")
      .eq("id", conversationIdValue)
      .eq("organization_id", organizationId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (error) {
      if (isQuotesSchemaMissing(error)) return transientResponse();
      return NextResponse.json({ error: "تعذر فتح المحادثة. تحقق من تطبيق ترحيل المساعد." }, { status: 503 });
    }
    if (!conversation) return NextResponse.json({ error: "المحادثة غير موجودة أو لا تملك صلاحية الوصول إليها." }, { status: 404 });
  } else {
    const { data: conversation, error } = await supabase
      .from("assistant_conversations")
      .insert({ organization_id: organizationId, user_id: user.id, title })
      .select("id")
      .single();
    if (error || !conversation) {
      if (error && isQuotesSchemaMissing(error)) return transientResponse();
      console.error("Smart assistant conversation creation failed:", error?.code, error?.message);
      return NextResponse.json({ error: "تعذر بدء المحادثة. تأكد من تطبيق ترحيل المساعد." }, { status: 503 });
    }
    conversationIdValue = conversation.id;
  }

  const { error: updateError } = await supabase
    .from("assistant_conversations")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", conversationIdValue)
    .eq("organization_id", organizationId)
    .eq("user_id", user.id);
  if (updateError) {
    console.error("Smart assistant conversation update failed:", updateError.code, updateError.message);
    return NextResponse.json({ error: "تعذر تحديث المحادثة قبل حفظ الرسالة." }, { status: 500 });
  }

  const { data: savedMessages, error: messageError } = await supabase
    .from("assistant_messages")
    .insert(messageRows({ conversationId: conversationIdValue!, organizationId, userId: user.id, question: savedQuestion, answer }))
    .select("id, role, content, sources, created_at");
  if (messageError) {
    if (isQuotesSchemaMissing(messageError)) return transientResponse();
    console.error("Smart assistant message persistence failed:", messageError.code, messageError.message);
    return NextResponse.json({ error: "تعذر حفظ المحادثة. لم تُحفظ الرسالة." }, { status: 500 });
  }
  return NextResponse.json({
    conversationId: conversationIdValue,
    persistenceAvailable: true,
    mode,
    // المصدر يُضاف لرسالة المساعد في هذه الاستجابة فقط؛ لا يُخزَّن في قاعدة البيانات.
    messages: (savedMessages ?? []).map((message) => (message.role === "assistant" ? { ...message, mode, pendingActions } : message)),
    answer,
    pendingActions,
  });
}

// قراءة بيانات القواعد الثابتة كما كانت قبل إضافة Claude، دون تغيير في منطق الإجابة.
async function loadRulesData(
  supabase: Awaited<ReturnType<typeof createClient>>,
  organizationId: string,
): Promise<{ ok: true; data: AssistantData } | { ok: false; error: string }> {
  const [quotesResult, salesResult, purchasesResult, productsResult, customersResult, quoteLinesResult, salesLinesResult, purchaseLinesResult] = await Promise.all([
    supabase.from("quotes").select("id, quote_number, status, issue_date, expiry_date, customer_id, customer_snapshot, currency_code, grand_total").eq("organization_id", organizationId).order("issue_date", { ascending: false }).limit(1000),
    supabase.from("sales_invoice_archive").select("id, invoice_number, issue_date, due_date, currency_code, customer_id, customer_snapshot, source_grand_total, source_paid_total, outstanding_total, derived_status").eq("organization_id", organizationId).order("issue_date", { ascending: false }).limit(1000),
    supabase.from("purchase_invoice_archive").select("id, invoice_number, issue_date, due_date, currency_code, supplier_snapshot, source_grand_total, source_paid_total, outstanding_total, derived_status").eq("organization_id", organizationId).order("issue_date", { ascending: false }).limit(1000),
    supabase.from("products").select("id, name_ar, name_en, sku, sale_price, currency_code, is_active").eq("organization_id", organizationId).order("name_ar").limit(1000),
    supabase.from("customers").select("id, name, is_active").eq("organization_id", organizationId).order("name").limit(1000),
    supabase.from("quote_items").select("product_id, name_snapshot").eq("organization_id", organizationId).limit(10000),
    supabase.from("sales_invoice_items").select("product_id, name_snapshot").eq("organization_id", organizationId).limit(10000),
    supabase.from("purchase_invoice_items").select("product_id, name_snapshot").eq("organization_id", organizationId).limit(10000),
  ]);
  const dataResults = [
    ["quotes", quotesResult],
    ["sales", salesResult],
    ["purchases", purchasesResult],
    ["products", productsResult],
    ["customers", customersResult],
    ["quoteLines", quoteLinesResult],
    ["salesLines", salesLinesResult],
    ["purchaseLines", purchaseLinesResult],
  ] as const;
  const failed = dataResults.find(([, result]) => result.error && !isQuotesSchemaMissing(result.error));
  if (failed?.[1].error) {
    console.error("Smart assistant data query failed:", failed[1].error.code, failed[1].error.message);
    return { ok: false, error: "تعذر قراءة بعض بيانات الشركة. لم يتم إعداد إجابة جزئية." };
  }
  const unavailableSections = dataResults
    .filter(([, result]) => result.error && isQuotesSchemaMissing(result.error))
    .map(([key]) => (key === "quoteLines" || key === "salesLines" || key === "purchaseLines" ? "product_lines" : key))
    .filter((section, index, sections) => sections.indexOf(section) === index);

  const data: AssistantData = {
    quotes: quotesResult.data ?? [],
    sales: salesResult.data ?? [],
    purchases: purchasesResult.data ?? [],
    products: productsResult.data ?? [],
    customers: customersResult.data ?? [],
    quoteLines: quoteLinesResult.data ?? [],
    salesLines: salesLinesResult.data ?? [],
    purchaseLines: purchaseLinesResult.data ?? [],
    unavailableSections,
    truncatedSections: [
      ...(quotesResult.data?.length === 1000 ? ["quotes"] : []),
      ...(salesResult.data?.length === 1000 ? ["sales"] : []),
      ...(purchasesResult.data?.length === 1000 ? ["purchases"] : []),
      ...(productsResult.data?.length === 1000 ? ["products"] : []),
      ...(customersResult.data?.length === 1000 ? ["customers"] : []),
      ...(quoteLinesResult.data?.length === 1000 || salesLinesResult.data?.length === 1000 || purchaseLinesResult.data?.length === 1000 ? ["product_lines"] : []),
    ],
    defaultCurrency: "SAR",
  };
  return { ok: true, data };
}
