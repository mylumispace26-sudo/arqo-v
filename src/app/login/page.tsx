import { AuthForm } from "@/components/auth-form";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const instant = false;

export default async function LoginPage({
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
            أضف مفاتيح Supabase إلى ملف .env.local لتفعيل تسجيل الدخول.
          </p>
        </section>
      </main>
    );
  }

  const { error } = await searchParams;
  const notice =
    error === "confirmation-required" || error === "confirmation"
      ? "أكد بريدك الإلكتروني من الرابط المرسل إليك قبل تسجيل الدخول."
      : error === "session-expired"
        ? "انتهت صلاحية الجلسة أو تعذر تحديثها. سجّل الدخول مجددًا للمتابعة."
        : error === "session-missing"
          ? "تمت العودة من تسجيل الدخول، لكن الخادم لم يستلم جلسة صالحة. أعد المحاولة، وإذا تكرر ذلك فتحقق من إعدادات عنوان الموقع في Supabase."
      : undefined;
  return <AuthForm mode="login" notice={notice} />;
}
