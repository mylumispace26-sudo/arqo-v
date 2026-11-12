import { PasswordRecoveryForm } from "@/components/password-recovery-form";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export default function ForgotPasswordPage() {
  if (!isSupabaseConfigured()) {
    return (
      <main className="auth-screen">
        <section className="auth-card">
          <h1>إعداد الاتصال مطلوب</h1>
          <p className="muted">
            أضف مفاتيح Supabase إلى ملف .env.local لتفعيل استعادة كلمة المرور.
          </p>
        </section>
      </main>
    );
  }

  return <PasswordRecoveryForm mode="request" />;
}
