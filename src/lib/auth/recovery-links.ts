// روابط البريد الإلكتروني للمصادقة: تحقق من token_hash داخل التطبيق.
// الرابط لا يحتاج إلى PKCE ولا يُستهلك بمجرد فتحه من ماسح الروابط في البريد.

export const EMAIL_OTP_TYPES = ["recovery", "signup", "email"] as const;
export type EmailOtpType = (typeof EMAIL_OTP_TYPES)[number];

export function parseEmailOtpType(value: string | null | undefined): EmailOtpType | null {
  return EMAIL_OTP_TYPES.find((type) => type === value) ?? null;
}

// لا نقبل إلا مسارًا داخليًا بسيطًا، حتى لا تصبح صفحة التأكيد أداة لتحويل المستخدم إلى موقع خارجي.
export function safeNextPath(value: string | null | undefined, fallback: string): string {
  if (!value) return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return fallback;
  if (/[\u0000-\u001f]/.test(value)) return fallback;
  return value;
}

// تحويل خطأ طلب الاستعادة إلى رسالة مفهومة. نعرض الرمز والحالة فقط، ولا نعرض البريد أو أي رمز.
export function recoveryRequestErrorInfo(error: {
  code?: string;
  status?: number;
  message?: string;
}): { message: string; code: string } {
  const code = error.code ?? (error.status ? `http_${error.status}` : "unknown");
  const lower = (error.message ?? "").toLowerCase();

  if (
    error.code === "over_email_send_rate_limit" ||
    error.code === "over_request_rate_limit" ||
    error.code === "too_many_requests" ||
    error.status === 429
  ) {
    return { code, message: "طلبات كثيرة خلال وقت قصير. انتظر بضع دقائق ثم حاول مجددًا." };
  }
  if (error.code === "unexpected_failure" || lower.includes("error sending recovery email")) {
    return {
      code,
      message: "تعذر إرسال البريد من خادم الإرسال. يلزم التحقق من إعداد SMTP في Supabase.",
    };
  }
  if (error.code === "email_provider_disabled" || lower.includes("email") && lower.includes("disabled")) {
    return { code, message: "إرسال البريد غير مفعّل في إعدادات Supabase." };
  }
  if (error.code === "captcha_failed") {
    return { code, message: "تعذر التحقق من الطلب. أعد تحميل الصفحة ثم حاول مجددًا." };
  }
  return { code, message: "تعذر إرسال رابط الاستعادة. حاول مجددًا." };
}

// رسائل واضحة لأخطاء Supabase التي تعود في الرابط بصيغة error / error_code.
export function emailLinkErrorMessage(errorCode: string | null | undefined): string {
  switch (errorCode) {
    case "otp_expired":
      return "انتهت صلاحية رابط البريد أو سبق استخدامه. اطلب رابطًا جديدًا.";
    case "access_denied":
      return "تم رفض الرابط. اطلب رابطًا جديدًا ثم افتحه من آخر رسالة وصلتك.";
    default:
      return "رابط البريد غير صالح. اطلب رابطًا جديدًا.";
  }
}
