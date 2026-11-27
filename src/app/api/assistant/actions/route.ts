import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isInvalidRefreshTokenError } from "@/lib/supabase/auth-errors";
import { loadMembership } from "@/lib/quotes/membership";
import { legacyRolePermissions } from "@/lib/team/permissions";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "طلب غير صالح." }, { status: 400 }); }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "طلب غير صالح." }, { status: 400 });
  const { kind, id } = body as { kind?: unknown; id?: unknown };
  if ((kind !== "delete_product" && kind !== "archive_customer") || typeof id !== "string" || !uuidPattern.test(id)) return NextResponse.json({ error: "الإجراء أو معرّف السجل غير صالح." }, { status: 400 });

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if ((authError && isInvalidRefreshTokenError(authError)) || authError || !user?.email_confirmed_at) return NextResponse.json({ error: "سجّل الدخول مجددًا لتنفيذ الإجراء." }, { status: 401 });
  const membership = await loadMembership(supabase, user.id, legacyRolePermissions);
  const actor = membership.data?.status === "active" ? membership.data : null;
  if (!actor) return NextResponse.json({ error: "لا يوجد ملف شركة نشط لهذا المستخدم." }, { status: 403 });
  const permission = kind === "delete_product" ? "products.delete" : "customers.delete";
  if (actor.role !== "owner" && !actor.permissions.includes(permission)) return NextResponse.json({ error: "لا تملك صلاحية هذا الإجراء." }, { status: 403 });

  if (kind === "delete_product") {
    const { data, error } = await supabase.from("products").delete().eq("id", id).eq("organization_id", actor.organization_id).select("id");
    if (error) return NextResponse.json({ error: "تعذر حذف المنتج. قد يكون مرتبطًا بسجل يمنع الحذف." }, { status: 409 });
    if (!data?.length) return NextResponse.json({ error: "المنتج غير موجود أو لا تملك صلاحية الوصول إليه." }, { status: 404 });
  } else {
    const { data, error } = await supabase.from("customers").update({ is_active: false, updated_at: new Date().toISOString() }).eq("id", id).eq("organization_id", actor.organization_id).eq("is_active", true).select("id");
    if (error) return NextResponse.json({ error: "تعذرت أرشفة العميل." }, { status: 409 });
    if (!data?.length) return NextResponse.json({ error: "العميل غير موجود أو مؤرشف مسبقًا." }, { status: 404 });
  }
  return NextResponse.json({ deleted: kind === "delete_product", archived: kind === "archive_customer" });
}
