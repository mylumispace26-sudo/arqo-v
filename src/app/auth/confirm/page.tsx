import { EmailLinkConfirm } from "@/components/email-link-confirm";
import { parseEmailOtpType, safeNextPath } from "@/lib/auth/recovery-links";

export const instant = false;

// صفحة تأكيد روابط البريد (استعادة كلمة المرور وتأكيد الحساب).
// تستقبل token_hash ونوع الرابط، ويتم التحقق منه داخل المتصفح في EmailLinkConfirm.
export default async function EmailLinkConfirmPage({
  searchParams,
}: {
  searchParams: Promise<{
    token_hash?: string;
    type?: string;
    next?: string;
    error_code?: string;
  }>;
}) {
  const { token_hash, type, next, error_code } = await searchParams;
  const otpType = parseEmailOtpType(type);
  const fallbackNext = otpType === "recovery" ? "/reset-password" : "/";

  return (
    <EmailLinkConfirm
      tokenHash={token_hash}
      type={otpType}
      next={safeNextPath(next, fallbackNext)}
      errorCode={error_code}
    />
  );
}
