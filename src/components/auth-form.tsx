"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { registerAccount, signInAccount } from "@/app/actions";
import { createClient } from "@/lib/supabase/client";
import { getSignInErrorMessage } from "@/lib/supabase/auth-errors";

export function AuthForm({
  mode,
  notice,
}: {
  mode: "login" | "signup";
  notice?: string;
}) {
  const [error, setError] = useState("");
  const [message, setMessage] = useState(notice ?? "");
  const [pending, setPending] = useState(false);
  const router = useRouter();
  const [confirmationEmail, setConfirmationEmail] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const isSignup = mode === "signup";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setConfirmationEmail("");
    setPending(true);

    const formData = new FormData(event.currentTarget);
    const password = String(formData.get("password") ?? "");
    const confirmation = String(formData.get("confirmation") ?? "");
    if (isSignup) {
      const fullName = String(formData.get("full_name") ?? "").trim();
      if (formData.get("accept_terms") !== "on") {
        setPending(false);
        setError("يجب الموافقة على الشروط وسياسة الخصوصية للمتابعة.");
        return;
      }
      if (fullName.length < 2 || fullName.length > 120 || password.length > 128) {
        setPending(false);
        setError("تحقق من الاسم الكامل (حرفان إلى 120) وطول كلمة المرور.");
        return;
      }
      if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        setPending(false);
        setError("استخدم 8 أحرف على الأقل، مع حرف ورقم.");
        return;
      }
      if (password !== confirmation) {
        setPending(false);
        setError("كلمتا المرور غير متطابقتين.");
        return;
      }
    }

    if (isSignup) {
      try {
        const registration = await registerAccount(formData);
        if (registration.error) {
          setError(registration.error);
          return;
        }
        if (!registration.confirmationEmail) {
          setError("تعذر بدء تأكيد البريد. حاول مرة أخرى.");
          return;
        }
        setConfirmationEmail(registration.confirmationEmail);
        setMessage(registration.success ?? "تحقق من بريدك الإلكتروني لتأكيده قبل الدخول.");
      } catch (caught) {
        setError(
          getSignInErrorMessage(
            caught instanceof Error
              ? { message: caught.message, name: caught.name }
              : {},
          ),
        );
      } finally {
        setPending(false);
      }
      return;
    }

    try {
      const result = await signInAccount(formData);
      if (result.success) {
        router.replace("/");
        router.refresh();
        return;
      }
      setPending(false);
      if (result.error) {
        setError(result.error);
        setConfirmationEmail(result.confirmationEmail ?? "");
      }
    } catch (caught) {
      setPending(false);
      setError(
        getSignInErrorMessage(
          caught instanceof Error
            ? { message: caught.message, name: caught.name }
            : {},
        ),
      );
    }
  }

  async function resendConfirmation() {
    if (!confirmationEmail || pending) return;
    setPending(true);
    setError("");
    setMessage("");
    try {
      const { error: resendError } = await createClient({ timeoutMs: 15_000 }).auth.resend({
        type: "signup",
        email: confirmationEmail,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (resendError) {
        setError(`تعذر إعادة إرسال رسالة التأكيد: ${resendError.message}`);
        return;
      }
      setMessage("تم طلب إعادة إرسال رسالة التأكيد. افحص بريدك الوارد والرسائل غير المرغوب فيها.");
    } catch (caught) {
      setError(
        getSignInErrorMessage(
          caught instanceof Error
            ? { message: caught.message, name: caught.name }
            : {},
        ),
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
        <p className="eyebrow">{isSignup ? "ابدأ ملفك الشخصي" : "مرحبًا بعودتك"}</p>
        <h1>{isSignup ? "إنشاء حساب جديد" : "تسجيل الدخول"}</h1>
        <p className="muted">
          {isSignup
            ? "أنشئ حسابك الشخصي، ثم أضف ملف شركة واحدًا."
            : "أدخل بيانات حسابك للوصول إلى مساحة العمل."}
        </p>
        <form aria-busy={pending} className="auth-form" onSubmit={handleSubmit}>
          {isSignup && (
            <label>
              الاسم الكامل
              <input
                autoComplete="name"
                maxLength={120}
                name="full_name"
                required
              />
            </label>
          )}
          <label>
            البريد الإلكتروني
            <input
              autoComplete="email"
              name="email"
              required
              type="email"
            />
          </label>
          <label>
            كلمة المرور
            <input
              autoComplete={isSignup ? "new-password" : "current-password"}
              minLength={8}
              name="password"
              required
              type={showPassword ? "text" : "password"}
            />
            <button
              aria-label={showPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
              className="password-toggle"
              onClick={() => setShowPassword((visible) => !visible)}
              type="button"
            >
              {showPassword ? "إخفاء" : "إظهار"}
            </button>
          </label>
          {isSignup && (
            <>
              <label>
                تأكيد كلمة المرور
                <input
                  autoComplete="new-password"
                  minLength={8}
                  name="confirmation"
                  required
                  type={showConfirmation ? "text" : "password"}
                />
                <button
                  aria-label={
                    showConfirmation
                      ? "إخفاء تأكيد كلمة المرور"
                      : "إظهار تأكيد كلمة المرور"
                  }
                  className="password-toggle"
                  onClick={() => setShowConfirmation((visible) => !visible)}
                  type="button"
                >
                  {showConfirmation ? "إخفاء" : "إظهار"}
                </button>
              </label>
              <label className="auth-terms">
                <input name="accept_terms" required type="checkbox" />
                <span>
                  أوافق على <Link href="/terms">الشروط</Link> و
                  <Link href="/privacy"> سياسة الخصوصية</Link>
                </span>
              </label>
            </>
          )}
          {error && <p aria-live="polite" className="form-message error" role="alert">{error}</p>}
          {message && <p aria-live="polite" className="form-message success" role="status">{message}</p>}
          <button className="button button-primary full-width" disabled={pending}>
            {pending
              ? "جارٍ التحقق من بياناتك..."
              : isSignup
                ? "إنشاء الحساب"
                : "دخول آمن"}
          </button>
          {confirmationEmail && (
            <button
              className="text-button resend-confirmation"
              disabled={pending}
              onClick={resendConfirmation}
              type="button"
            >
              إعادة إرسال رسالة التأكيد
            </button>
          )}
        </form>
        <Link className="auth-recovery-link" href="/forgot-password">
          <span aria-hidden="true">؟</span>
          <span>
            {isSignup
              ? "هل نسيت كلمة المرور؟ استعد حسابك"
              : "نسيت كلمة المرور؟ استعادة الحساب"}
          </span>
          <span aria-hidden="true">←</span>
        </Link>
        <p className="auth-switch">
          {isSignup ? "لديك حساب بالفعل؟" : "ليس لديك حساب؟"}{" "}
          <Link href={isSignup ? "/login" : "/signup"}>
            {isSignup ? "سجّل الدخول" : "أنشئ حسابًا"}
          </Link>
        </p>
      </section>
    </main>
  );
}
