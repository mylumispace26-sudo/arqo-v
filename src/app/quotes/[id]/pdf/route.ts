import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { renderPagePdf } from "@/lib/pdf/render-page-pdf";

export const maxDuration = 60;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const exportIdPattern = /^[A-Za-z0-9-]{8,64}$/;

// تنزيل عرض السعر PDF: يُطبع العرض نفسه الذي تراه في الصفحة، بالخط والألوان والتخطيط ذاتها.
// كل عملية تصدير لها معرّف (exportId) يأتي من المتصفح، ويظهر في سجلات المتصفح والسيرفر ويُرجع في الرد للربط بينهما.
export async function GET(request: NextRequest, ctx: RouteContext<"/quotes/[id]/pdf">) {
  const started = Date.now();
  const sent = request.headers.get("x-export-id");
  const exportId = sent && exportIdPattern.test(sent) ? sent : crypto.randomUUID();
  const stage = (name: string, details?: Record<string, unknown>) =>
    // سطر واحد لكل مرحلة (JSON) حتى يرتبط بمعرّف العملية عند قراءة السجل
    console.info(`[quote-pdf] ${name} ${JSON.stringify({ exportId, ms: Date.now() - started, ...details })}`);
  const reply = (body: unknown, status: number, headers: Record<string, string> = {}) =>
    NextResponse.json(body, { status, headers: { "x-export-id": exportId, ...headers } });

  const { id } = await ctx.params;
  stage("server:received", { idValid: uuidPattern.test(id), hasCookie: Boolean(request.headers.get("cookie")), exportIdFromClient: Boolean(sent) });
  if (!uuidPattern.test(id)) return reply({ error: "معرّف العرض غير صالح.", reference: exportId.slice(0, 8) }, 400);

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  stage("server:auth", { signedIn: Boolean(user), authErrorName: authError?.name ?? null });
  if (!user) return reply({ error: "سجّل الدخول لتنزيل العرض.", reference: exportId.slice(0, 8) }, 401);

  // الصفحة نفسها تتحقق من الصلاحيات، فنفتحها بجلسة المستخدم؛ إن لم يملك صلاحية لا يظهر المستند وتُرفض العملية.
  let pdf: Buffer | null;
  try {
    pdf = await renderPagePdf({
      url: `${request.nextUrl.origin}/quotes/${id}`,
      cookie: request.headers.get("cookie") ?? undefined,
      selector: ".qp-document",
      // لا هامش للصفحة: المستند يحمل حشوته 14 ملم بنفسه (كما في المعاينة)، فالهامش الإضافي كان يقلّص المحتوى مرتين
      marginMm: 0,
      onStage: stage,
    });
  } catch (error) {
    stage("server:render-error", {
      name: error instanceof Error ? error.name : "unknown",
      message: error instanceof Error ? error.message.slice(0, 300) : "unknown",
    });
    return reply({ error: "تعذر إنشاء ملف PDF، حاول مرة أخرى.", reference: exportId.slice(0, 8) }, 500);
  }
  if (!pdf) {
    stage("server:document-not-found");
    return reply({ error: "العرض غير موجود أو لا تملك صلاحية الوصول إليه.", reference: exportId.slice(0, 8) }, 404);
  }

  const number = (request.nextUrl.searchParams.get("number") ?? id).replace(/[^\w-]+/g, "-").slice(0, 60);
  const filename = `عرض-سعر-${number}.pdf`;
  stage("server:done", { bytes: pdf.length });
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "cache-control": "private, no-store",
      "x-export-id": exportId,
    },
  });
}
