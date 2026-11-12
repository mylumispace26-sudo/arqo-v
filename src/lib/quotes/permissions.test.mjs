import assert from "node:assert/strict";
import test from "node:test";
import { allowedQuoteTransitions, canArchiveQuote, canCreateQuote, canDeleteQuote, canUnarchiveQuote, canEditQuote } from "./permissions.ts";
import { templatePermissions } from "../team/permissions.ts";

// كل قالب يمثل عضوًا بصلاحياته الفعلية، والدور ليس مدخلًا للاختبار إلا للمالك.
const actor = (template) => ({ role: "member", permissions: templatePermissions(template) });
const owner = { role: "owner", permissions: [] };
const manager = actor("manager");
const sales = actor("sales");
const viewer = actor("viewer");
const accountant = actor("accountant");
const member = actor("member");

test("owner can move a quote to any other status, including approval", () => {
  assert.deepEqual(allowedQuoteTransitions(owner, "sent"), ["draft", "approved"]);
  assert.deepEqual(allowedQuoteTransitions(owner, "draft"), ["sent", "approved"]);
});

test("manager with quotes.approve moves quotes freely", () => {
  assert.deepEqual(allowedQuoteTransitions(manager, "approved"), ["draft", "sent"]);
});

test("a user without quotes.approve cannot approve or un-approve", () => {
  assert.deepEqual(allowedQuoteTransitions(sales, "draft"), ["sent"]);
  assert.deepEqual(allowedQuoteTransitions(sales, "sent"), ["draft"]);
  assert.deepEqual(allowedQuoteTransitions(sales, "approved"), []);
});

test("viewer and accountant without quotes.edit cannot change status", () => {
  assert.deepEqual(allowedQuoteTransitions(viewer, "draft"), []);
  assert.deepEqual(allowedQuoteTransitions(accountant, "draft"), []);
});

test("delete only drafts, and only with quotes.delete", () => {
  assert.equal(canDeleteQuote(manager, "draft"), true);
  assert.equal(canDeleteQuote(manager, "sent"), false);
  assert.equal(canDeleteQuote(sales, "draft"), false);
  assert.equal(canDeleteQuote(owner, "draft"), true);
});

test("archive needs quotes.delete; unarchive needs quotes.edit", () => {
  assert.equal(canArchiveQuote(manager), true);
  assert.equal(canArchiveQuote(sales), false);
  assert.equal(canArchiveQuote(member), false);
  assert.equal(canUnarchiveQuote(sales), true);
  assert.equal(canUnarchiveQuote(viewer), false);
  assert.equal(canArchiveQuote(undefined), false);
});

test("create and edit follow their own permissions", () => {
  assert.equal(canCreateQuote(sales), true);
  assert.equal(canEditQuote(sales), true);
  assert.equal(canCreateQuote(viewer), false);
  assert.equal(canEditQuote(accountant), false);
  assert.equal(canCreateQuote(null), false);
});
