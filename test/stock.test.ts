import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { fetchStock } from "../src/stock.ts";

const ITEM = { part_number: "RL104165", warehouses: { DAL: 25 }, as_of: "2026-10-12T08:00:00-05:00" };

/** Fakes fetch with the given responses in order (the last one repeats) and removes the jitter. */
function fakeApi(t: TestContext, ...responses: [status: number, body: object][]) {
  let calls = 0;
  t.mock.method(Math, "random", () => 0);
  const log = t.mock.method(console, "warn", () => {});
  t.mock.method(globalThis, "fetch", async () => {
    const [status, body] = responses[Math.min(calls++, responses.length - 1)]!;
    return Response.json(body, { status });
  });
  return { calls: () => calls, logged: () => log.mock.calls.map((c) => String(c.arguments[0])) };
}

test("Stock client: recovers after a 503 and respects retry_after_seconds", async (t) => {
  const api = fakeApi(t, [503, { retry_after_seconds: 0.4 }], [200, { items: [ITEM], not_found: [] }]);
  assert.deepEqual(await fetchStock("http://stock.test", ["RL104165"]),
    { ok: true, items: new Map([["RL104165", ITEM]]) });
  assert.equal(api.calls(), 2);
  assert.deepEqual(api.logged(), ["[stock] attempt 1/4 failed: HTTP 503, retrying in 400 ms"]);
});

test("Stock client: stops after 4 attempts with exponential backoff", async (t) => {
  const api = fakeApi(t, [503, {}]);
  assert.deepEqual(await fetchStock("http://stock.test", ["RL104165"]),
    { ok: false, reason: "stock unavailable after retries" });
  assert.equal(api.calls(), 4);
  assert.deepEqual(api.logged().map((line) => line.split("HTTP 503, ")[1]),
    ["retrying in 250 ms", "retrying in 500 ms", "retrying in 1000 ms", "giving up"]);
});

test("Stock client: does not retry a 400", async (t) => {
  const api = fakeApi(t, [400, { error: "bad request" }]);
  assert.deepEqual(await fetchStock("http://stock.test", ["RL104165"]),
    { ok: false, reason: "stock unavailable: HTTP 400" });
  assert.equal(api.calls(), 1);
});
