import assert from "node:assert/strict";
import test from "node:test";
import { addDaysIso, arabicDays, daysBetween } from "./validity.ts";

test("adds validity days to the issue date", () => {
  assert.equal(addDaysIso("2026-11-02", 2), "2026-11-04");
  assert.equal(addDaysIso("2026-02-27", 2), "2026-03-01");
  assert.equal(addDaysIso("2026-11-02", 0), "2026-11-02");
});

test("counts days between issue and expiry", () => {
  assert.equal(daysBetween("2026-11-02", "2026-11-04"), 2);
});

test("writes the Arabic day phrase", () => {
  assert.equal(arabicDays(1), "يوم");
  assert.equal(arabicDays(2), "يومان");
  assert.equal(arabicDays(5), "5 أيام");
  assert.equal(arabicDays(15), "15 يومًا");
});
