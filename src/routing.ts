import type { Rules } from "./config.ts";
import { toCents } from "./decimal.ts";
import { discountIsOver, type Totals } from "./pricing.ts";
import type { Approver, ReportingData } from "./reporting.ts";

export interface Route {
  status: "specialist_only" | "approver_required";
  approverId: string | null;
}

export function route(totals: Totals, region: string, rules: Rules, data: ReportingData, today: string): Route {
  const tier = rules.tiers.find((t) =>
    (t.discount_over_pct !== null && discountIsOver(totals, t.discount_over_pct)) ||
    (t.net_total_from !== null && totals.netCents >= toCents(t.net_total_from)));
  if (!tier) return { status: "specialist_only", approverId: null };

  const approver = [...data.approvers.values()].find((a) =>
    a.role === tier.approver_role && (!tier.match_customer_region || a.region === region));
  return { status: "approver_required", approverId: firstAvailable(approver, data.approvers, today) };
}

/** Follows the backup chain. Returns null when it ends or loops with nobody in the office. */
function firstAvailable(start: Approver | undefined, approvers: Map<string, Approver>, today: string): string | null {
  const seen = new Set<string>();
  let current = start;
  while (current && !seen.has(current.approver_id)) {
    if (!isOut(current, today)) return current.approver_id;
    seen.add(current.approver_id);
    current = approvers.get(current.backup_approver_id);
  }
  return null;
}

function isOut({ out_of_office_from: from, out_of_office_to: to }: Approver, today: string): boolean {
  return from !== "" && from <= today && (to === "" || today <= to);
}
