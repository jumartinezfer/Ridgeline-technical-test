import { readFileSync } from "node:fs";
import { loadRules } from "../src/config.ts";
import { REPORTING_DIR, RULES_PATH, STOCK_FIXTURE_PATH } from "../src/paths.ts";
import { loadReporting } from "../src/reporting.ts";
import { processDraft } from "../src/service.ts";
import type { StockItem } from "../src/stock.ts";
import { QuoteStore } from "../src/store.ts";
import type { Draft, RoutingResult } from "../src/types.ts";

const fixture: Record<string, StockItem> = JSON.parse(readFileSync(STOCK_FIXTURE_PATH, "utf8"));
const rules = loadRules(RULES_PATH);
const data = loadReporting(REPORTING_DIR);

export const SAMPLE_TIME = "2026-10-12T09:30:00-05:00";

/** Replaces fetch with the batch endpoint answered from stock_fixture.json. */
export function useFixtureStock(): void {
  globalThis.fetch = async (input) => {
    const parts = new URL(String(input)).searchParams.get("part_numbers")!.split(",");
    return Response.json({
      items: parts.filter((p) => fixture[p]).map((p) => fixture[p]),
      not_found: parts.filter((p) => !fixture[p]),
    });
  };
}

/** Runs drafts in order through the whole service, with the real rules and reporting files. */
export async function processAll(drafts: Draft[], at = SAMPLE_TIME): Promise<RoutingResult[]> {
  const store = new QuoteStore(":memory:");
  try {
    const results: RoutingResult[] = [];
    for (const draft of drafts) {
      results.push(await processDraft(draft, { rules, data, store, stockUrl: "http://stock.test", now: new Date(at) }));
    }
    return results;
  } finally {
    store.close();
  }
}
