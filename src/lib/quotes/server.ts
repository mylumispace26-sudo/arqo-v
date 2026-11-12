import { redirect } from "next/navigation";
import { isInvalidRefreshTokenError } from "@/lib/supabase/auth-errors";
import { createClient } from "@/lib/supabase/server";
import { loadMembership } from "@/lib/quotes/membership";
import { legacyRolePermissions } from "@/lib/team/permissions";

export async function getQuoteWorkspace() {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError && isInvalidRefreshTokenError(authError)) {
    redirect("/login?error=session-expired");
  }
  if (authError && authError.name !== "AuthSessionMissingError") {
    throw new Error(`تعذر التحقق من الجلسة: ${authError.message}`);
  }
  if (!user) redirect("/login");
  if (!user.email_confirmed_at) {
    const { error } = await supabase.auth.signOut();
    if (error) {
      throw new Error(`تعذر إنهاء جلسة البريد غير المؤكد: ${error.message}`);
    }
    redirect("/login?error=confirmation-required");
  }

  const [membershipResult, profileResult] = await Promise.all([
    loadMembership(supabase, user.id, legacyRolePermissions),
    supabase
      .from("profiles")
      .select("full_name")
      .eq("id", user.id)
      .maybeSingle(),
  ]);

  if (membershipResult.error) {
    throw new Error(`تعذر تحميل ملف الشركة: ${membershipResult.error.message}`);
  }
  if (profileResult.error) {
    throw new Error(`تعذر تحميل الملف الشخصي: ${profileResult.error.message}`);
  }
  const membership = membershipResult.data;
  // العضو المعطل يرى صفحة توضيح. المحذوف أو غير المنضم يصل إلى الرئيسية (إنشاء شركة جديدة).
  if (membership?.status === "disabled") redirect("/account-status");
  if (!membership || membership.status !== "active") redirect("/");

  const organization = Array.isArray(membership.organizations)
    ? membership.organizations[0]
    : null;

  return {
    supabase,
    user,
    organizationId: membership.organization_id,
    organizationName: organization?.name ?? "ملف الشركة",
    role: membership.role,
    permissions: (membership.permissions ?? []) as string[],
    displayName:
      profileResult.data?.full_name ||
      user.user_metadata.full_name ||
      user.email ||
      "مستخدم ARQO V",
    email: user.email ?? "",
  };
}

export function isQuotesSchemaMissing(error: { code?: string }) {
  return (
    error.code === "PGRST205" ||
    error.code === "PGRST204" ||
    error.code === "PGRST202" ||
    error.code === "42P01" ||
    error.code === "42703"
  );
}
