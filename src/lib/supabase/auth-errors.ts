export function isInvalidRefreshTokenError(error: {
  message?: string;
  code?: string;
}) {
  const message = error.message?.toLowerCase() ?? "";
  return (
    error.code === "refresh_token_not_found" ||
    message.includes("invalid refresh token") ||
    message.includes("refresh token has been revoked")
  );
}

export function getSignInErrorMessage(error: {
  message?: string;
  code?: string;
  name?: string;
}) {
  if (error.code === "email_not_confirmed") {
    return "أكد بريدك الإلكتروني من الرابط المرسل إليك قبل تسجيل الدخول.";
  }
  if (error.code === "invalid_credentials" || /invalid login credentials/i.test(error.message ?? "")) {
    return "البريد الإلكتروني أو كلمة المرور غير صحيحة. إذا نسيت كلمة المرور، استخدم رابط استعادة الحساب.";
  }
  if (error.code === "too_many_requests" || error.code === "over_request_rate_limit") {
    return "محاولات كثيرة خلال وقت قصير. انتظر قليلًا ثم حاول مجددًا.";
  }
  if (error.name === "AuthRetryableFetchError" || error instanceof TypeError) {
    return "تعذر الاتصال بخدمة تسجيل الدخول. تحقق من اتصال الإنترنت وحاول مجددًا.";
  }
  return "تعذر إكمال تسجيل الدخول حاليًا. حاول مجددًا أو استخدم استعادة كلمة المرور.";
}
