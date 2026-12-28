import { readFileSync } from "node:fs";
import { toPct } from "./decimal.ts";
import type { Draft } from "./types.ts";

export function loadDrafts(path: string): Draft[] {
  const { drafts } = JSON.parse(readFileSync(path, "utf8")) as { drafts: Draft[] };
  for (const draft of drafts) {
    const pct = draft.proposed_discount_pct;
    const ok =
      draft.draft_id && draft.rfq_id && draft.customer_id &&
      !Number.isNaN(Date.parse(draft.created_at)) &&
      typeof pct === "number" && pct >= 0 && pct <= 100 &&
      draft.lines.length > 0 &&
      draft.lines.every((l) => l.part_number && Number.isSafeInteger(l.quantity) && l.quantity > 0);
    if (!ok) throw new Error(`Invalid draft ${draft.draft_id ?? "(no id)"} in ${path}`);
    toPct(pct);
  }
  return drafts;
}
