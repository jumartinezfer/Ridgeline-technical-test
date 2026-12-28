import type { Rules } from "./config.ts";
import type { StockResult } from "./stock.ts";
import { isOlderThan } from "./time.ts";
import type { Draft, Flag } from "./types.ts";

export function reviewFlags(draft: Draft, stock: StockResult, exportedAt: string, rules: Rules, now: Date): Flag[] {
  const flags: Flag[] = [];
  if (isOlderThan(exportedAt, rules.max_export_age_hours, now)) {
    flags.push({ line: null, reason: `reporting export older than ${rules.max_export_age_hours} h` });
  }
  if (!stock.ok) flags.push({ line: null, reason: stock.reason });

  for (const { line, part_number, extraction_confidence: confidence } of draft.lines) {
    if (!(confidence >= rules.min_extraction_confidence)) {
      flags.push({ line, reason: `extraction confidence ${confidence} below ${rules.min_extraction_confidence}` });
    }
    if (!stock.ok) continue;
    const item = stock.items.get(part_number);
    if (!item) {
      flags.push({ line, reason: "not found in stock API" });
      continue;
    }
    if (!Object.values(item.warehouses).some((quantity) => quantity > 0)) {
      flags.push({ line, reason: "out of stock in all warehouses" });
    }
    if (isOlderThan(item.as_of, rules.max_stock_age_hours, now)) {
      flags.push({ line, reason: `stock reading older than ${rules.max_stock_age_hours} h` });
    }
  }
  return flags;
}
