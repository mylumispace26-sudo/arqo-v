import Link from "next/link";
import { connection } from "next/server";
import { SmartAssistant } from "@/components/smart-assistant";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { getQuoteWorkspace, isQuotesSchemaMissing } from "@/lib/quotes/server";
import { resolveClaudeModel } from "@/lib/assistant/claude-client";

export const instant = false;

type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources: { label: string; href: string }[];
  created_at: string;
};

function safeSources(value: unknown): Message["sources"] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((source): Message["sources"] => {
    if (!source || typeof source !== "object") return [];
    const item = source as { label?: unknown; href?: unknown };
    if (
      typeof item.label !== "string" ||
      typeof item.href !== "string" ||
      !/^\/(quotes|sales|purchases|customers|products)\/[0-9a-f-]{36}$/i.test(item.href)
    ) return [];
    return [{ label: item.label.slice(0, 180), href: item.href }];
  });
}

export default async function AssistantPage({
  searchParams,
}: {
  searchParams: Promise<{ conversation?: string }>;
}) {
  await connection();
  const context = await getQuoteWorkspace();
  // الحالة تُعرض فقط: لا تُرسل قيمة المفتاح إلى المتصفح.
  const aiConfigured = Boolean((process.env.ANTHROPIC_API_KEY ?? "").trim());
  const aiModel = resolveClaudeModel(process.env.ANTHROPIC_MODEL);
  const { conversation: requestedConversation } = await searchParams;
  const conversationsResult = await context.supabase
    .from("assistant_conversations")
    .select("id, title, updated_at")
    .eq("organization_id", context.organizationId)
    .eq("user_id", context.user.id)
    .order("updated_at", { ascending: false })
    .limit(30);
  const conversationsSchemaMissing = Boolean(
    conversationsResult.error && isQuotesSchemaMissing(conversationsResult.error),
  );
  if (conversationsResult.error && !conversationsSchemaMissing) {
    throw new Error(`تعذر تحميل سجل محادثات المساعد: ${conversationsResult.error.message}`);
  }
  const conversations = conversationsResult.data ?? [];
  let selectedConversation = conversations.find((item) => item.id === requestedConversation) ?? null;
  let messages: Message[] = [];
  if (selectedConversation) {
    const messagesResult = await context.supabase
      .from("assistant_messages")
      .select("id, role, content, sources, created_at")
      .eq("conversation_id", selectedConversation.id)
      .eq("organization_id", context.organizationId)
      .eq("user_id", context.user.id)
      .order("created_at")
      .limit(100);
    if (messagesResult.error && isQuotesSchemaMissing(messagesResult.error)) {
      selectedConversation = null;
    } else if (messagesResult.error) {
      throw new Error(`تعذر تحميل رسائل المحادثة: ${messagesResult.error.message}`);
    } else {
      messages = (messagesResult.data ?? []).map((message) => ({
        ...message,
        sources: safeSources(message.sources),
      })) as Message[];
    }
  }

  return (
    <QuoteWorkspace
      activeSection="assistant"
      companyName={context.organizationName}
      displayName={context.displayName}
      email={context.email}
      title="المساعد الذكي"
    >
      <header className="sales-heading assistant-route-heading">
        <div>
          <p className="eyebrow">ARQO · تحليل بيانات شركتك</p>
          <h2>المساعد الذكي</h2>
          <p>اسأل عن سجلاتك المحفوظة، وتحقق من المستندات المرتبطة بكل إجابة.</p>
        </div>
        <Link className="button button-primary" href="/assistant">محادثة جديدة</Link>
      </header>
      {conversationsSchemaMissing && (
        <section className="quote-migration-notice">
          <span className="module-intro-icon">✳</span>
          <div>
            <h3>المساعد يحتاج إلى تهيئة قاعدة البيانات</h3>
            <p>يمكنك تجربة تحليل البيانات المتاحة الآن، لكن سجل المحادثات لن يُحفظ حتى تطبيق الترحيلات بالترتيب حتى <code>202611010007_smart_assistant.sql</code>.</p>
          </div>
        </section>
      )}
      <p className={`assistant-mode ${aiConfigured ? "is-ai" : "is-rules"}`} role="status">
        {aiConfigured
          ? `متصل بنموذج الذكاء الاصطناعي (${aiModel}). الإجابات تستند إلى بيانات شركتك عبر أدوات قراءة فقط.`
          : "الوضع التقليدي: المساعد يجيب بقواعد تحليل ثابتة. لتفعيل نموذج الذكاء الاصطناعي أضف ANTHROPIC_API_KEY في ملف الإعداد."}
      </p>
      <p className="assistant-privacy" role="note">
        <strong>الخصوصية:</strong> عند تفعيل نموذج الذكاء الاصطناعي تُرسل أسئلتك، والإجماليات والأعداد المجمعة اللازمة للإجابة، إلى Anthropic.
        لا تُرسل أسماء العملاء أو الموردين، ولا أرقام الهواتف، ولا السجلات الفردية، ولا بيانات التعريف.
        روابط المصادر تبقى داخل البرنامج.
      </p>
      <SmartAssistant
        key={selectedConversation?.id ?? "new"}
        conversations={conversations}
        initialConversationId={selectedConversation?.id ?? null}
        initialMessages={messages}
      />
    </QuoteWorkspace>
  );
}
