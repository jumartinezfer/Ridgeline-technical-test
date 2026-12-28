import assert from "node:assert/strict";
import { before, describe, test } from "node:test";
import { processAll, SAMPLE_TIME, useFixtureStock } from "./helpers.ts";

const WEST = "C1002"; // West, Central and East customers without contract prices
const CENTRAL = "C1004";
const EAST = "C1006";
const WEST_WITH_CONTRACTS = "C1003";

type Item = [partNumber: string, quantity: number];
const MOTOR: Item[] = [["RL109071", 1]]; // list price 1174.00

async function decide(customerId: string, discountPct: number, items = MOTOR, at = SAMPLE_TIME) {
  const [result] = await processAll([{
    draft_id: "T-1", rfq_id: "T-1", customer_id: customerId, created_at: at, proposed_discount_pct: discountPct,
    lines: items.map(([part_number, quantity], i) =>
      ({ line: i + 1, part_number, quantity, unit: "EA", extraction_confidence: 0.97 })),
  }], at);
  const { status, approver_id, net_total, effective_discount_pct } = result!;
  return { status, approver_id, net_total, effective_discount_pct };
}

before(useFixtureStock);

describe("Tier: specialist only", () => {
  test("exactly 15% discount stays with the specialist", async () => {
    assert.deepEqual(await decide(WEST, 15),
      { status: "specialist_only", approver_id: null, net_total: 997.9, effective_discount_pct: 15 });
  });

  test("net total of $24,999.99 stays with the specialist", async () => {
    // 19 x 1174.00 list + 299 x 9.01 contract (list 10.60)
    const items: Item[] = [["RL109071", 19], ["RL144597", 299]];
    assert.deepEqual(await decide(WEST_WITH_CONTRACTS, 0, items),
      { status: "specialist_only", approver_id: null, net_total: 24999.99, effective_discount_pct: 1.87 });
  });
});

describe("Tier: regional manager", () => {
  for (const [region, customer, manager] of [["West", WEST, "U01"], ["East", EAST, "U03"]] as const) {
    test(`just over 15% in ${region} goes to ${manager}`, async () => {
      assert.deepEqual(await decide(customer, 15.01),
        { status: "approver_required", approver_id: manager, net_total: 997.78, effective_discount_pct: 15.01 });
    });

    test(`exactly 25% in ${region} goes to ${manager}`, async () => {
      assert.deepEqual(await decide(customer, 25),
        { status: "approver_required", approver_id: manager, net_total: 880.5, effective_discount_pct: 25 });
    });
  }

  test("exactly $25,000 with a low discount goes to the regional manager", async () => {
    // 20 x 1174.00 + 379.00 + 10 x 24.00 list + 100 x 9.01 contract (list 10.60)
    const items: Item[] = [["RL109071", 20], ["RL131385", 1], ["RL186951", 10], ["RL144597", 100]];
    assert.deepEqual(await decide(WEST_WITH_CONTRACTS, 0, items),
      { status: "approver_required", approver_id: "U01", net_total: 25000, effective_discount_pct: 0.63 });
  });
});

describe("Tier: VP of Sales", () => {
  test("just over 25% goes to U05", async () => {
    assert.deepEqual(await decide(WEST, 25.01),
      { status: "approver_required", approver_id: "U05", net_total: 880.38, effective_discount_pct: 25.01 });
  });
});

describe("Backup approver: Central manager U02 is out October 12 to 16, 2026", () => {
  // The last two are the same UTC date, so they also prove the day is taken in Chicago time.
  for (const [day, at, approver] of [
    ["October 12", SAMPLE_TIME, "U04"],
    ["October 16, late evening", "2026-10-16T23:30:00-05:00", "U04"],
    ["October 17, just after midnight", "2026-10-17T00:30:00-05:00", "U02"],
  ] as const) {
    test(`${day}: Central goes to ${approver}`, async () => {
      assert.equal((await decide(CENTRAL, 20, MOTOR, at)).approver_id, approver);
    });
  }
});
