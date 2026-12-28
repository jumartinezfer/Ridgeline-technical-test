import type { Rules } from "./config.ts";
import { reviewFlags } from "./flags.ts";
import { effectiveDiscountPct, netTotal, priceDraft } from "./pricing.ts";
import type { ReportingData } from "./reporting.ts";
import { route } from "./routing.ts";
import { fetchStock } from "./stock.ts";
import type { QuoteStore } from "./store.ts";
import { localDate } from "./time.ts";
import type { Draft, RoutingResult } from "./types.ts";

export interface Context {
  rules: Rules;
  data: ReportingData;
  store: QuoteStore;
  stockUrl: string;
  now: Date;
}

export async function processDraft(draft: Draft, ctx: Context): Promise<RoutingResult> {
  const original = ctx.store.findOriginal(draft, ctx.rules.duplicate_window_hours);
  const result = original ? duplicateResult(draft, original) : await evaluate(draft, ctx);
  ctx.store.save(draft, result);
  return result;
}

function duplicateResult(draft: Draft, original: string): RoutingResult {
  return {
    draft_id: draft.draft_id,
    status: "duplicate",
    net_total: null,
    effective_discount_pct: null,
    approver_id: null,
    specialist_review_flags: [],
    duplicate_of: original,
  };
}

async function evaluate(draft: Draft, { rules, data, stockUrl, now }: Context): Promise<RoutingResult> {
  const today = localDate(now, rules.timezone);
  const { totals, flags: priceFlags } = priceDraft(draft, data, today);
  const stock = await fetchStock(stockUrl, draft.lines.map((l) => l.part_number));
  const flags = [...priceFlags, ...reviewFlags(draft, stock, data.exportedAt, rules, now)];

  // An unknown price needs a person to decide, but we cannot tell which tier it belongs to.
  const { status, approverId } = totals
    ? route(totals, data.customerRegion.get(draft.customer_id)!, rules, data, today)
    : { status: "approver_required" as const, approverId: null };
  if (totals && status === "approver_required" && !approverId) {
    flags.push({ line: null, reason: "no approver available today" });
  }

  return {
    draft_id: draft.draft_id,
    status,
    net_total: totals && netTotal(totals),
    effective_discount_pct: totals && effectiveDiscountPct(totals),
    approver_id: approverId,
    specialist_review_flags: flags.sort((a, b) => (a.line ?? 0) - (b.line ?? 0)),
    duplicate_of: null,
  };
}
