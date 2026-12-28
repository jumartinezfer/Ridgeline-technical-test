import assert from "node:assert/strict";
import { before, test } from "node:test";
import { loadDrafts } from "../src/drafts.ts";
import { DRAFTS_PATH } from "../src/paths.ts";
import { processAll, useFixtureStock } from "./helpers.ts";

const drafts = loadDrafts(DRAFTS_PATH);

before(useFixtureStock);

test("Duplicate: DQ-24110 is a duplicate of DQ-24102", async () => {
  const pair = drafts.filter((d) => ["DQ-24102", "DQ-24110"].includes(d.draft_id));
  const [original, duplicate] = await processAll(pair);
  assert.equal(original!.duplicate_of, null);
  assert.deepEqual(duplicate, {
    draft_id: "DQ-24110", status: "duplicate", net_total: null, effective_discount_pct: null,
    approver_id: null, specialist_review_flags: [], duplicate_of: "DQ-24102",
  });
});

test("All 10 sample drafts get the expected status, approver and duplicate_of", async () => {
  const results = await processAll(drafts);
  assert.deepEqual(results.map((r) => [r.draft_id, r.status, r.approver_id, r.duplicate_of]), [
    ["DQ-24101", "specialist_only", null, null],
    ["DQ-24102", "approver_required", "U01", null],
    ["DQ-24103", "approver_required", "U05", null],
    ["DQ-24104", "approver_required", "U05", null],
    ["DQ-24105", "specialist_only", null, null],
    ["DQ-24106", "approver_required", "U04", null],
    ["DQ-24107", "approver_required", "U01", null],
    ["DQ-24108", "specialist_only", null, null],
    ["DQ-24109", "approver_required", "U04", null],
    ["DQ-24110", "duplicate", null, "DQ-24102"],
  ]);
});
