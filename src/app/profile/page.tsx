import Link from "next/link";
import { LogOut } from "lucide-react";
import { redirect } from "next/navigation";
import {
  EmailChangeForm,
  PasswordChangeForm,
  PersonalProfileForm,
} from "@/components/profile-forms";
import { isInvalidRefreshTokenError } from "@/lib/supabase/auth-errors";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

export default async function PersonalProfilePage() {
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

  // الأعمدة الأساسية موجودة دائمًا. الأعمدة الأحدث (مثل الصورة) تُقرأ
  // في استعلامات منفصلة، فإن لم ينفَّذ ترحيلها تظهر الحقول فارغة بدل إيقاف الصفحة.
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("full_name, created_at")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError) {
    throw new Error(`تعذر تحميل الملف الشخصي: ${profileError.message}`);
  }
  if (!profile) {
    throw new Error("ملف المستخدم غير موجود. أعد تسجيل الدخول أو تواصل مع الدعم.");
  }

  const { data: extra } = await supabase
    .from("profiles")
    .select("avatar_path")
    .eq("id", user.id)
    .maybeSingle();

  const avatarPath = (extra as { avatar_path?: string | null } | null)?.avatar_path ?? "";

  let avatarUrl = "";
  if (avatarPath) {
    // إن لم يكن مخزن الصور مهيأ بعد تبقى الصورة الافتراضية بدل إيقاف الصفحة.
    const { data } = await supabase.storage.from("profile-avatars").createSignedUrl(avatarPath, 3600);
    avatarUrl = data?.signedUrl ?? "";
  }

  return (
    <main className="account-page">
      <header className="account-page-header">
        <Link className="brand auth-brand" href="/">
          <span className="brand-mark">A</span>
          <span>
            <strong>ARQO V</strong>
            <small>BUSINESS PLATFORM</small>
          </span>
        </Link>
        <div className="account-header-actions">
          <Link className="text-button" href="/company">
            ملف الشركة
          </Link>
          <Link className="button account-back-button" href="/">
            <span aria-hidden="true">→</span> العودة إلى لوحة التحكم
          </Link>
        </div>
      </header>

      <div className="account-page-content">
        <div className="account-page-title">
          <p className="eyebrow">حسابك في ARQO V</p>
          <h1>ملفي الشخصي</h1>
          <p className="muted">
            بياناتك الشخصية مستقلة عن بيانات ملف شركتك.
          </p>
        </div>

        <section className="account-card">
          <div className="account-section-heading">
            <div>
              <p className="eyebrow">المعلومات الشخصية</p>
              <h2>بيانات الحساب</h2>
            </div>
            <span className="account-status">
              {user.email_confirmed_at ? "البريد مؤكد" : "البريد غير مؤكد"}
            </span>
          </div>
          <PersonalProfileForm
            avatarPath={avatarPath}
            avatarUrl={avatarUrl}
            fullName={profile.full_name || user.user_metadata.full_name || ""}
          />
          <div className="account-meta">
            <span>البريد الإلكتروني</span>
            <bdi>{user.email}</bdi>
            <span>تاريخ إنشاء الحساب</span>
            <time dateTime={user.created_at}>
              {new Intl.DateTimeFormat("ar-SA-u-nu-latn", {
                year: "numeric",
                month: "long",
                day: "numeric",
              }).format(new Date(user.created_at))}
            </time>
          </div>
        </section>

        <section className="account-card">
          <div className="account-section-heading">
            <div>
              <p className="eyebrow">حماية الحساب</p>
              <h2>تغيير البريد الإلكتروني</h2>
            </div>
          </div>
          <p className="muted">
            سيبقى البريد الحالي مستخدمًا حتى تأكيد الرابط المرسل إلى بريدك الجديد.
          </p>
          <EmailChangeForm email={user.email ?? ""} />
        </section>

        <section className="account-card">
          <div className="account-section-heading">
            <div>
              <p className="eyebrow">حماية الحساب</p>
              <h2>تغيير كلمة المرور</h2>
            </div>
          </div>
          <p className="muted">
            استخدم كلمة مرور لا تقل عن 8 أحرف وتحتوي على حرف ورقم.
          </p>
          <PasswordChangeForm />
        </section>

        <form action="/auth/signout" className="account-signout" method="post">
          <button className="app-logout-button" type="submit">
            <LogOut size={18} aria-hidden="true" />
            <span>تسجيل الخروج من الحساب</span>
          </button>
        </form>
      </div>
    </main>
  );
}
