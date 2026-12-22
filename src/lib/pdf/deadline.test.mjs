import assert from "node:assert/strict";
import test from "node:test";
import { DeadlineError, withDeadline } from "./deadline.ts";

test("returns the result when the work finishes before the deadline", async () => {
  const result = await withDeadline(Promise.resolve("ok"), 1000, () => "stage");
  assert.equal(result, "ok");
});

test("rejects with the stage that was current when a stalled step hits the deadline", async () => {
  let stage = "render:loaded";
  const stalled = new Promise(() => {});
  await assert.rejects(
    withDeadline(stalled, 20, () => stage),
    (error) => {
      assert.ok(error instanceof DeadlineError);
      assert.equal(error.name, "DeadlineError");
      assert.match(error.message, /render:loaded/);
      return true;
    },
  );
});

test("keeps the original error when the work fails before the deadline", async () => {
  await assert.rejects(
    withDeadline(Promise.reject(new Error("launch failed")), 1000, () => "stage"),
    /launch failed/,
  );
});

test("does not keep the timer alive after the work finished", async () => {
  const started = Date.now();
  await withDeadline(Promise.resolve(1), 60_000, () => "stage");
  assert.ok(Date.now() - started < 5000, "the pending timer must be cleared");
});
