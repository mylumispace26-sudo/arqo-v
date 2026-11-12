import test from "node:test";
import assert from "node:assert/strict";
import {
  getSignInErrorMessage,
  isInvalidRefreshTokenError,
} from "./auth-errors.ts";

test("recognizes reused Supabase refresh tokens as expired sessions", () => {
  assert.equal(
    isInvalidRefreshTokenError({ message: "Invalid Refresh Token: Already Used" }),
    true,
  );
});

test("does not classify unrelated authentication failures as refresh-token errors", () => {
  assert.equal(isInvalidRefreshTokenError({ message: "Email not confirmed" }), false);
});

test("explains invalid credentials without exposing backend details", () => {
  assert.match(
    getSignInErrorMessage({ code: "invalid_credentials" }),
    /البريد الإلكتروني أو كلمة المرور غير صحيحة/,
  );
});

test("reports login connectivity failures distinctly", () => {
  assert.match(
    getSignInErrorMessage({ name: "AuthRetryableFetchError" }),
    /تعذر الاتصال/,
  );
});
