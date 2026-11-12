import { PasswordRecoveryForm } from "@/components/password-recovery-form";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const instant = false;

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  if (!isSupabaseConfigured()) {
    return (
      <main className="auth-screen">
        <section className="auth-card">
          <h1>إعداد الاتصال مطلوب</h1>
          <p className="muted">
            أضف مفاتيح Supabase إلى ملف .env.local لإعداد كلمة مرور جديدة.
          </p>
        </section>
      </main>
    );
  }

  const { error } = await searchParams;
  return (
    <PasswordRecoveryForm
      mode="reset"
      notice={
        error === "invalid-link"
          ? "رابط الاستعادة غير صالح أو انتهت صلاحيته. اطلب رابطًا جديدًا."
          : undefined
      }
    />
  );
}
