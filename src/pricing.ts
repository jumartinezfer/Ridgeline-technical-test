import { FULL_PCT, roundDiv, toPct } from "./decimal.ts";
import { contractKey, type ReportingData } from "./reporting.ts";
import type { Draft, Flag } from "./types.ts";

/** Exact integer amounts, so thresholds are never decided by float noise. */
export interface Totals {
  netCents: bigint;
  /** List total and discount amount, both in cents x FULL_PCT, before rounding. */
  listScaled: bigint;
  discountScaled: bigint;
}

export interface Pricing {
  totals: Totals | null; // null when any price is unknown
  flags: Flag[];
}

export function priceDraft(draft: Draft, data: ReportingData, today: string): Pricing {
  const flags: Flag[] = [];
  let known = true;
  let listCents = 0n;
  let grossCents = 0n;

  if (!data.customerRegion.has(draft.customer_id)) {
    known = false;
    flags.push({ line: null, reason: "customer not in reporting database, price unknown" });
  }

  for (const { line, part_number, quantity } of draft.lines) {
    const list = data.listPriceCents.get(part_number);
    if (list === undefined) {
      known = false;
      flags.push({ line, reason: "part not in reporting database, price unknown" });
      continue;
    }
    const contracts = data.contracts.get(contractKey(draft.customer_id, part_number)) ?? [];
    const valid = contracts.find((c) => c.validFrom <= today && today <= c.validTo);
    if (!valid && contracts.some((c) => c.validTo < today)) {
      flags.push({ line, reason: "contract price expired, list price used" });
    }
    listCents += list * BigInt(quantity);
    grossCents += (valid?.priceCents ?? list) * BigInt(quantity);
  }
  if (!known) return { totals: null, flags };

  const netScaled = grossCents * (FULL_PCT - toPct(draft.proposed_discount_pct));
  const listScaled = listCents * FULL_PCT;
  return {
    totals: { netCents: roundDiv(netScaled, FULL_PCT), listScaled, discountScaled: listScaled - netScaled },
    flags,
  };
}

export const netTotal = (t: Totals) => Number(t.netCents) / 100;
export const effectiveDiscountPct = (t: Totals) =>
  Number(roundDiv(t.discountScaled * 10_000n, t.listScaled)) / 100;
export const discountIsOver = (t: Totals, pct: number) =>
  t.discountScaled * FULL_PCT > t.listScaled * toPct(pct);
