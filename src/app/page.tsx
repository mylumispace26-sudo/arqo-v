import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { CreateOrganizationForm } from "@/components/create-organization-form";
import { WorkspaceDashboard } from "@/components/workspace-dashboard";
import { loadDashboard } from "@/lib/dashboard/server";
import { loadMembership } from "@/lib/quotes/membership";
import { legacyRolePermissions } from "@/lib/team/permissions";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { isInvalidRefreshTokenError } from "@/lib/supabase/auth-errors";
import { createClient } from "@/lib/supabase/server";

type Membership = {
  organization_id: string;
  role: string;
  organizations: { name: string }[];
};

export const instant = false;

export default async function Home() {
  if (!isSupabaseConfigured()) {
    return (
      <main className="setup-screen">
        <section className="setup-card">
          <div className="brand-mark">A</div>
          <p className="eyebrow">ARQO V · إدارة أعمالك ببساطة</p>
          <h1>كل شغلك في مكان واحد.</h1>
          <p className="muted">
            عروض الأسعار، المبيعات والمشتريات، المنتجات والعملاء — في واجهة
            واحدة خفيفة.
          </p>
          <div className="setup-steps">
            <span>أضف إعدادات Supabase في ملف .env.local</span>
            <span>نفّذ الترحيل المرفق لتهيئة ملف الشركة</span>
          </div>
          <Link className="button button-primary" href="/login">
            تسجيل الدخول
          </Link>
        </section>
      </main>
    );
  }

  await connection();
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
  if (!user) redirect("/login?error=session-missing");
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

  // العضوية المعطلة أو المنتهية لا تُعامل كشركة نشطة هنا؛ التوجيه للمعطل يتم في getQuoteWorkspace.
  const membership = membershipResult.data;
  const company = membership && membership.status === "active" ? (membership as Membership) : null;
  const profile = profileResult.data;
  const displayName =
    profile?.full_name || user.user_metadata.full_name || user.email || "مستخدم ARQO V";

  if (!company) {
    return (
      <main className="setup-screen company-setup-screen">
        <section className="setup-card company-setup-card">
          <Link className="brand auth-brand" href="/">
            <span className="brand-mark">A</span>
            <span>
              <strong>ARQO V</strong>
              <small>BUSINESS PLATFORM</small>
            </span>
          </Link>
          <p className="eyebrow">خطوة واحدة للبدء</p>
          <h1>أضف ملف شركتك</h1>
          <p className="muted">
            ملف شركة واحد مرتبط بحسابك. تقدر تكمل تفاصيل الملف لاحقًا.
          </p>
          <CreateOrganizationForm />
          <form action="/auth/signout" method="post">
            <button className="text-button company-setup-signout" type="submit">
              تسجيل الخروج
            </button>
          </form>
        </section>
      </main>
    );
  }

  const dashboard = await loadDashboard(supabase, company.organization_id);

  return (
    <WorkspaceDashboard
      companyName={company.organizations[0]?.name ?? "ملف الشركة"}
      data={dashboard}
      displayName={displayName}
      email={user.email ?? ""}
    />
  );
}
