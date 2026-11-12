import assert from "node:assert/strict";
import test from "node:test";
import { assistantModeBadge } from "./mode.ts";

test("shows Claude AI when Claude answered", () => {
  const badge = assistantModeBadge("ai", false);
  assert.equal(badge.label, "Claude AI");
  assert.equal(badge.tone, "ai");
});

test("shows the traditional assistant when rules answered, including after a fallback", () => {
  assert.equal(assistantModeBadge("rules", false).label, "المساعد التقليدي");
  const fallback = assistantModeBadge("rules_fallback", false);
  assert.equal(fallback.label, "المساعد التقليدي");
  assert.match(fallback.title, /تعذر/);
});

test("shows no badge for old messages without a stored mode", () => {
  assert.equal(assistantModeBadge(undefined, false), null);
});

test("English labels", () => {
  assert.equal(assistantModeBadge("rules", true).label, "Traditional assistant");
});
