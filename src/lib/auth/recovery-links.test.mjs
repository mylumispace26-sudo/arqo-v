import test from "node:test";
import assert from "node:assert/strict";
import {
  emailLinkErrorMessage,
  parseEmailOtpType,
  recoveryRequestErrorInfo,
  safeNextPath,
} from "./recovery-links.ts";

test("maps recovery request failures to a message and a code, never the email", () => {
  const smtp = recoveryRequestErrorInfo({ code: "unexpected_failure", status: 500, message: "Error sending recovery email" });
  assert.equal(smtp.code, "unexpected_failure");
  assert.match(smtp.message, /SMTP/);

  const rate = recoveryRequestErrorInfo({ code: "over_email_send_rate_limit", status: 429 });
  assert.equal(rate.code, "over_email_send_rate_limit");
  assert.match(rate.message, /طلبات كثيرة/);

  const byStatus = recoveryRequestErrorInfo({ status: 429 });
  assert.equal(byStatus.code, "http_429");
  assert.match(byStatus.message, /طلبات كثيرة/);

  const disabled = recoveryRequestErrorInfo({ code: "email_provider_disabled" });
  assert.match(disabled.message, /غير مفعّل/);

  const unknown = recoveryRequestErrorInfo({ status: 400, message: "something else" });
  assert.equal(unknown.code, "http_400");
  assert.match(unknown.message, /تعذر إرسال/);

  const none = recoveryRequestErrorInfo({});
  assert.equal(none.code, "unknown");
  assert.ok(!none.message.includes("@"));
});

test("accepts only the email OTP types the app handles", () => {
  assert.equal(parseEmailOtpType("recovery"), "recovery");
  assert.equal(parseEmailOtpType("signup"), "signup");
  assert.equal(parseEmailOtpType("email"), "email");
  assert.equal(parseEmailOtpType("magiclink"), null);
  assert.equal(parseEmailOtpType("invite"), null);
  assert.equal(parseEmailOtpType(""), null);
  assert.equal(parseEmailOtpType(null), null);
  assert.equal(parseEmailOtpType("constructor"), null);
});

test("keeps only internal relative paths as the post-verification destination", () => {
  assert.equal(safeNextPath("/reset-password", "/"), "/reset-password");
  assert.equal(safeNextPath("/quotes/new", "/"), "/quotes/new");
  assert.equal(safeNextPath("https://evil.example", "/"), "/");
  assert.equal(safeNextPath("//evil.example", "/"), "/");
  assert.equal(safeNextPath("/\\evil.example", "/"), "/");
  assert.equal(safeNextPath("/ok\nbad", "/"), "/");
  assert.equal(safeNextPath("", "/reset-password"), "/reset-password");
  assert.equal(safeNextPath(undefined, "/"), "/");
});

test("maps an expired or reused email link to an actionable Arabic message", () => {
  assert.match(emailLinkErrorMessage("otp_expired"), /انتهت صلاحية/);
  assert.match(emailLinkErrorMessage("access_denied"), /رفض الرابط/);
  assert.match(emailLinkErrorMessage(undefined), /غير صالح/);
  assert.match(emailLinkErrorMessage("unknown_code"), /غير صالح/);
});
