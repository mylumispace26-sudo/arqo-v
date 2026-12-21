import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { renderPagePdf } from "@/lib/pdf/render-page-pdf";

export const maxDuration = 60;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// تنزيل عرض السعر PDF: يُطبع العرض نفسه الذي تراه في الصفحة، بالخط والألوان والتخطيط ذاتها.
export async function GET(request: NextRequest, ctx: RouteContext<"/quotes/[id]/pdf">) {
  const { id } = await ctx.params;
  if (!uuidPattern.test(id)) return NextResponse.json({ error: "معرّف العرض غير صالح." }, { status: 400 });

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "سجّل الدخول لتنزيل العرض." }, { status: 401 });

  // الصفحة نفسها تتحقق من الصلاحيات، فنفتحها بجلسة المستخدم؛ إن لم يملك صلاحية لا يظهر المستند وتُرفض العملية.
  let pdf: Buffer | null;
  try {
    pdf = await renderPagePdf({
      url: `${request.nextUrl.origin}/quotes/${id}`,
      cookie: request.headers.get("cookie") ?? undefined,
      selector: ".qp-document",
      marginMm: 14,
    });
  } catch (error) {
    console.error("quote-pdf: render failed", error);
    return NextResponse.json({ error: "تعذر إنشاء ملف PDF، حاول مرة أخرى." }, { status: 500 });
  }
  if (!pdf) return NextResponse.json({ error: "العرض غير موجود أو لا تملك صلاحية الوصول إليه." }, { status: 404 });

  const number = (request.nextUrl.searchParams.get("number") ?? id).replace(/[^\w-]+/g, "-").slice(0, 60);
  const filename = `عرض-سعر-${number}.pdf`;
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "cache-control": "private, no-store",
    },
  });
}
