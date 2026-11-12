import { AuthForm } from "@/components/auth-form";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export default function SignupPage() {
  if (!isSupabaseConfigured()) {
    return (
      <main className="auth-screen">
        <section className="auth-card">
          <h1>إعداد الاتصال مطلوب</h1>
          <p className="muted">
            أضف مفاتيح Supabase إلى ملف .env.local لتفعيل إنشاء الحسابات.
          </p>
        </section>
      </main>
    );
  }

  return <AuthForm mode="signup" />;
}
