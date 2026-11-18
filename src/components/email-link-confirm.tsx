"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { emailLinkErrorMessage, type EmailOtpType } from "@/lib/auth/recovery-links";

// يعمل التحقق داخل المتصفح بعد تحميل الصفحة، لا على الخادم عند فتح الرابط.
// بهذا لا يستهلك ماسح الروابط في البريد رمز الاستعادة قبل أن يضغط المستخدم.
export function EmailLinkConfirm({
  tokenHash,
  type,
  next,
  errorCode,
}: {
  tokenHash?: string;
  type: EmailOtpType | null;
  next: string;
  errorCode?: string;
}) {
  const router = useRouter();
  const [error, setError] = useState<string>(() =>
    errorCode ? emailLinkErrorMessage(errorCode) : !tokenHash || !type ? emailLinkErrorMessage(undefined) : "",
  );
  const startedRef = useRef(false);

  useEffect(() => {
    if (errorCode || !tokenHash || !type) return;
    // React Strict Mode يشغّل التأثير مرتين في التطوير، والرمز يُستخدم مرة واحدة فقط.
    if (startedRef.current) return;
    startedRef.current = true;

    const supabase = createClient();
    supabase.auth
      .verifyOtp({ token_hash: tokenHash, type })
      .then(({ error: verifyError }) => {
        if (verifyError) {
          setError(emailLinkErrorMessage(verifyError.code));
          return;
        }
        router.replace(next);
        router.refresh();
      })
      .catch(() => {
        setError("تعذر الاتصال بخدمة الحساب. حاول مجددًا بعد قليل.");
      });
  }, [errorCode, tokenHash, type, next, router]);

  return (
    <main className="auth-screen">
      <section className="auth-card">
        <h1>{error ? "تعذر فتح الرابط" : "جارٍ التحقق من الرابط"}</h1>
        {error ? (
          <>
            <p className="form-error" role="alert">{error}</p>
            <p className="muted">
              {type === "recovery" ? (
                <Link href="/forgot-password">اطلب رابط استعادة جديدًا</Link>
              ) : (
                <Link href="/login">العودة إلى تسجيل الدخول</Link>
              )}
            </p>
          </>
        ) : (
          <p className="muted">لحظات قليلة وتنتقل تلقائيًا.</p>
        )}
      </section>
    </main>
  );
}
