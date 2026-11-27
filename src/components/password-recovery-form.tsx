"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { recoveryRequestErrorInfo } from "@/lib/auth/recovery-links";

export function PasswordRecoveryForm({
  mode,
  notice,
}: {
  mode: "request" | "reset";
  notice?: string;
}) {
  const router = useRouter();
  const [error, setError] = useState(notice ?? "");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const isReset = mode === "reset";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setPending(true);

    const formData = new FormData(event.currentTarget);
    const supabase = createClient({ timeoutMs: 15_000 });

    if (isReset) {
      const password = String(formData.get("password") ?? "");
      const confirmation = String(formData.get("confirmation") ?? "");
      if (password.length < 8) {
        setPending(false);
        setError("يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.");
        return;
      }
      if (password !== confirmation) {
        setPending(false);
        setError("كلمتا المرور غير متطابقتين.");
        return;
      }
    }

    try {
      const result = isReset
        ? await supabase.auth.updateUser({
            password: String(formData.get("password") ?? ""),
          })
        : await supabase.auth.resetPasswordForEmail(
            String(formData.get("email") ?? "").trim(),
            {
              redirectTo: `${window.location.origin}/auth/confirm?type=recovery&next=/reset-password`,
            },
          );

      if (result.error) {
        if (isReset) {
          setError("تعذر تحديث كلمة المرور. أعد فتح رابط الاستعادة أو اطلب رابطًا جديدًا.");
          return;
        }
        // نسجل الرمز والحالة فقط، دون البريد الإلكتروني أو أي رمز.
        const info = recoveryRequestErrorInfo(result.error);
        console.error("[recovery] resetPasswordForEmail failed", { code: info.code });
        setError(`${info.message} (رمز الخطأ: ${info.code})`);
        return;
      }

      if (isReset) {
        router.replace("/");
        router.refresh();
        return;
      }

      setMessage(
        "إذا كان البريد مرتبطًا بحساب، فستصلك رسالة تحتوي على رابط استعادة كلمة المرور.",
      );
    } catch {
      setError(
        isReset
          ? "تعذر الاتصال بخدمة الحساب. تحقق من اتصالك وحاول مجددًا."
          : "تعذر إرسال رابط الاستعادة الآن. تحقق من اتصالك وحاول مجددًا.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="auth-screen">
      <section className="auth-card">
        <Link className="brand auth-brand" href="/">
          <span className="brand-mark">A</span>
          <span>
            <strong>ARQO V</strong>
            <small>BUSINESS PLATFORM</small>
          </span>
        </Link>
        <p className="eyebrow">{isReset ? "تأمين حسابك" : "استعادة الوصول"}</p>
        <h1>{isReset ? "تعيين كلمة مرور جديدة" : "نسيت كلمة المرور؟"}</h1>
        <p className="muted">
          {isReset
            ? "اختر كلمة مرور جديدة لا تقل عن 8 أحرف."
            : "أدخل بريدك الإلكتروني وسنرسل رابط الاستعادة إذا كان الحساب موجودًا."}
        </p>
        <form aria-busy={pending} className="auth-form" onSubmit={handleSubmit}>
          {isReset ? (
            <>
              <label>
                كلمة المرور الجديدة
                <input
                  autoComplete="new-password"
                  minLength={8}
                  name="password"
                  required
                  type="password"
                />
              </label>
              <label>
                تأكيد كلمة المرور
                <input
                  autoComplete="new-password"
                  minLength={8}
                  name="confirmation"
                  required
                  type="password"
                />
              </label>
            </>
          ) : (
            <label>
              البريد الإلكتروني
              <input
                autoComplete="email"
                name="email"
                required
                type="email"
              />
            </label>
          )}
          {error && <p aria-live="polite" className="form-message error" role="alert">{error}</p>}
          {message && <p aria-live="polite" className="form-message success" role="status">{message}</p>}
          <button className="button button-primary full-width" disabled={pending}>
            {pending
              ? "جارٍ التحقق من الطلب..."
              : isReset
                ? "حفظ كلمة المرور"
                : "إرسال رابط الاستعادة"}
          </button>
        </form>
        <p className="auth-switch">
          <Link href="/login">العودة إلى تسجيل الدخول</Link>
        </p>
      </section>
    </main>
  );
}
