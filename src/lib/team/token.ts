// رموز دعوة الفريق. الرمز الخام يُعرض لمرسل الدعوة مرة واحدة فقط، ويُخزَّن هاشه (SHA-256) في قاعدة البيانات.
import { createHash, randomBytes } from "node:crypto";

export function hashInvitationToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function createInvitationToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashInvitationToken(token) };
}

export function isWellFormedInvitationToken(token: string) {
  return /^[A-Za-z0-9_-]{43}$/.test(token);
}
