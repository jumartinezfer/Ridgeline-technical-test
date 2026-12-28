import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import { createApp } from "../src/app.ts";
import { REPORTING_DIR } from "../src/paths.ts";
import { loadReporting } from "../src/reporting.ts";
import { QuoteStore } from "../src/store.ts";
import type { Draft, RoutingResult } from "../src/types.ts";

const dir = mkdtempSync(join(tmpdir(), "quotes-"));
const store = new QuoteStore(join(dir, "test.db"));
const server = createApp(store, loadReporting(REPORTING_DIR).approvers).listen(0);
after(() => {
  server.close();
  store.close();
  rmSync(dir, { recursive: true });
});

let count = 0;
/** Saves a quote (approver_required, routed to U01, no flags unless overridden) and returns its id. */
function addQuote(overrides: Partial<RoutingResult> = {}): string {
  const id = `T-${++count}`;
  const draft: Draft = {
    draft_id: id, rfq_id: id, customer_id: "C1002", created_at: "2026-10-12T08:00:00-05:00", proposed_discount_pct: 18,
    lines: [{ line: 1, part_number: "RL104165", quantity: 1, unit: "EA", extraction_confidence: 0.97 }],
  };
  store.save(draft, {
    draft_id: id, status: "approver_required", net_total: 100, effective_discount_pct: 18, approver_id: "U01",
    specialist_review_flags: [], duplicate_of: null, ...overrides,
  });
  return id;
}

async function call(method: string, path: string, user?: string, note?: string) {
  const { port } = server.address() as AddressInfo;
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(user && { "X-User-Id": user }) },
    body: note === undefined ? undefined : JSON.stringify({ note }),
  });
  return { status: response.status, body: await response.json() as any };
}
const post = (id: string, action: string, user: string, note?: string) => call("POST", `/quotes/${id}/${action}`, user, note);

test("unknown or missing user gets 401", async () => {
  assert.equal((await call("GET", "/quotes")).status, 401);
  assert.equal((await call("GET", "/quotes", "U99")).status, 401);
});

test("a quote with no complete price can never be approved", async () => {
  const id = addQuote({ net_total: null, effective_discount_pct: null, approver_id: null });
  assert.equal((await post(id, "approve", "S01", "looks fine")).status, 409);
  assert.equal(store.get(id)?.status, "pending_specialist");
  assert.equal(store.auditTrail(id).length, 1);
  assert.equal((await post(id, "reject", "S01", "unknown part")).status, 200);
});

test("a quote with no available approver can never be approved", async () => {
  const id = addQuote({ approver_id: null });
  assert.equal((await post(id, "approve", "S01", "looks fine")).status, 409);
  assert.equal(store.get(id)?.status, "pending_specialist");
});

test("specialist first, then only the routed approver, then release", async () => {
  const id = addQuote();
  assert.equal((await post(id, "approve", "U01")).status, 403);
  assert.deepEqual((await post(id, "approve", "S02")).body,
    { draft_id: id, status_before: "pending_specialist", status_after: "pending_approver" });
  assert.equal((await post(id, "approve", "S02")).status, 403);
  assert.equal((await post(id, "approve", "U05")).status, 403);
  assert.equal((await post(id, "release", "S01")).status, 409);
  assert.equal((await post(id, "approve", "U01")).body.status_after, "approved");
  assert.equal((await post(id, "approve", "U01")).status, 409);
  assert.equal((await post(id, "release", "U01")).status, 403);
  assert.equal((await post(id, "release", "S01")).body.status_after, "released");
  assert.equal((await post(id, "release", "S01")).status, 409);
});

test("specialist_only quotes are approved by the specialist alone", async () => {
  const id = addQuote({ status: "specialist_only", approver_id: null });
  assert.equal((await post(id, "approve", "S01")).body.status_after, "approved");
});

test("flagged approvals and all rejections need a note", async () => {
  const id = addQuote({ specialist_review_flags: [{ line: 1, reason: "out of stock in all warehouses" }] });
  assert.equal((await post(id, "approve", "S01")).status, 400);
  assert.equal((await post(id, "approve", "S01", "  ")).status, 400);
  assert.equal((await post(id, "approve", "S01", "backorder agreed")).status, 200);
  assert.equal((await post(id, "approve", "U01")).status, 400);
  assert.equal((await post(id, "reject", "U01")).status, 400);
  assert.equal((await post(id, "reject", "U01", "too low")).body.status_after, "rejected");
});

test("duplicates cannot be decided", async () => {
  const id = addQuote({ status: "duplicate", net_total: null, approver_id: null, duplicate_of: "T-1" });
  assert.equal((await post(id, "approve", "S01", "x")).status, 409);
  assert.equal((await post(id, "reject", "S01", "x")).status, 409);
  assert.equal(store.auditTrail(id)[0]?.action, "mark_duplicate");
});

test("the status update checks the current status", () => {
  const id = addQuote();
  const change = { draftId: id, userId: "S01", action: "approve", note: null, from: "pending_specialist", to: "pending_approver" } as const;
  assert.equal(store.changeStatus(change), true);
  assert.equal(store.changeStatus(change), false);
  assert.equal(store.auditTrail(id).length, 2);
});

test("audit entries use the real clock and cannot be changed", async () => {
  const start = Date.now();
  const id = addQuote();
  await post(id, "approve", "S01", "ok");
  const { body: [routed, approved] } = await call("GET", `/quotes/${id}/audit`, "U01");
  assert.deepEqual([routed.user_id, routed.action, routed.status_before, routed.status_after],
    ["system", "route", null, "pending_specialist"]);
  assert.deepEqual([approved.user_id, approved.action, approved.note, approved.status_before, approved.status_after],
    ["S01", "approve", "ok", "pending_specialist", "pending_approver"]);
  assert(Date.parse(routed.at) >= start && Date.parse(approved.at) <= Date.now());

  const db = new DatabaseSync(join(dir, "test.db"));
  for (const sql of ["UPDATE audit_log SET note = 'x'", "DELETE FROM audit_log",
    "INSERT OR REPLACE INTO audit_log SELECT * FROM audit_log"]) {
    assert.throws(() => db.exec(sql), /append-only/);
  }
  db.close();
});

test("a failed audit entry rolls back the status change", () => {
  const id = addQuote();
  const db = new DatabaseSync(join(dir, "test.db"));
  db.exec("CREATE TRIGGER fail_audit BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT, 'boom'); END");
  assert.throws(() => store.changeStatus(
    { draftId: id, userId: "S01", action: "approve", note: null, from: "pending_specialist", to: "pending_approver" }), /boom/);
  db.exec("DROP TRIGGER fail_audit");
  db.close();
  assert.equal(store.get(id)?.status, "pending_specialist");
});

test("lists with filters, 404 for unknown quotes, 501 for edits", async () => {
  const id = addQuote({ approver_id: "U03" });
  const { body } = await call("GET", "/quotes?status=pending_specialist&approver_id=U03", "S01");
  assert.deepEqual(body.map((q: { draft_id: string }) => q.draft_id), [id]);
  assert.equal((await call("GET", "/quotes?status=nope", "S01")).status, 400);
  assert.equal((await call("GET", "/quotes/nope", "S01")).status, 404);
  assert.equal((await call("GET", "/quotes/nope/audit", "S01")).status, 404);
  assert.equal((await call("PATCH", `/quotes/${id}`, "S01")).status, 501);
});
