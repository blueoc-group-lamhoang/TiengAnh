import test from "node:test";
import assert from "node:assert/strict";

globalThis.window = {}; // backend.js looks for window.supabase on load
const { requestTimedOut, withRequestDeadline } = await import("../public/backend.js");

test("requestTimedOut recognises fetch and SDK timeouts only", () => {
  assert.equal(requestTimedOut({ name: "TimeoutError" }), true);
  assert.equal(requestTimedOut({ message: "The request timed out." }), true);
  assert.equal(requestTimedOut(new Error("boom")), false);
  assert.equal(requestTimedOut(undefined), false);
});

test("withRequestDeadline returns the result", async () => {
  assert.equal(await withRequestDeadline(async () => 42), 42);
});

test("withRequestDeadline rejects when a newer request cancels it", async () => {
  const parent = new AbortController();
  const pending = withRequestDeadline(() => new Promise(() => {}), parent.signal);
  parent.abort(new Error("replaced"));
  await assert.rejects(pending, /replaced/);
});
