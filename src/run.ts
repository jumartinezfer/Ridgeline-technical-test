import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { loadRules } from "./config.ts";
import { loadDrafts } from "./drafts.ts";
import { DRAFTS_PATH, REPORTING_DIR, RULES_PATH } from "./paths.ts";
import { loadReporting } from "./reporting.ts";
import { processDraft } from "./service.ts";
import { QuoteStore } from "./store.ts";
import type { RoutingResult } from "./types.ts";

export interface RunOptions {
  stockUrl: string;
  dbPath: string;
  resultsPath: string;
}

/** Processes the sample drafts at the fixed sample time, starting from an empty database. */
export async function run({ stockUrl, dbPath, resultsPath }: RunOptions): Promise<void> {
  const now = new Date("2026-10-12T09:30:00-05:00");
  const rules = loadRules(RULES_PATH);
  const data = loadReporting(REPORTING_DIR);
  const drafts = loadDrafts(DRAFTS_PATH);

  mkdirSync(dirname(dbPath), { recursive: true });
  mkdirSync(dirname(resultsPath), { recursive: true });
  const store = new QuoteStore(dbPath, { reset: true });

  const results: RoutingResult[] = [];
  for (const draft of drafts) results.push(await processDraft(draft, { rules, data, store, stockUrl, now }));
  store.close();

  writeFileSync(resultsPath, JSON.stringify(results, null, 2) + "\n");
  printTable(results);
}

function printTable(results: RoutingResult[]): void {
  console.table(results.map((r) => ({
    draft: r.draft_id,
    status: r.status,
    net_total: r.net_total?.toFixed(2) ?? "-",
    discount_pct: r.effective_discount_pct?.toFixed(2) ?? "-",
    approver: r.approver_id ?? "-",
    duplicate_of: r.duplicate_of ?? "-",
    flags: r.specialist_review_flags.map((f) => `${f.line === null ? "quote" : `L${f.line}`}: ${f.reason}`).join("; "),
  })));
}
