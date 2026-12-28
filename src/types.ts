export interface DraftLine {
  line: number;
  part_number: string;
  quantity: number;
  unit: string;
  extraction_confidence: number;
}

export interface Draft {
  draft_id: string;
  rfq_id: string;
  customer_id: string;
  created_at: string;
  proposed_discount_pct: number;
  lines: DraftLine[];
}

/** line is null when the flag applies to the whole quote. */
export interface Flag {
  line: number | null;
  reason: string;
}

export interface RoutingResult {
  draft_id: string;
  status: "specialist_only" | "approver_required" | "duplicate";
  net_total: number | null;
  effective_discount_pct: number | null;
  approver_id: string | null;
  specialist_review_flags: Flag[];
  duplicate_of: string | null;
}

export const QUOTE_STATUSES = [
  "pending_specialist", "pending_approver", "approved", "rejected", "released", "duplicate",
] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

/** A stored quote: status is where it is in the review, routing_status is what the rules decided. */
export interface Quote extends Omit<RoutingResult, "status"> {
  status: QuoteStatus;
  routing_status: RoutingResult["status"];
  rfq_id: string;
  customer_id: string;
  created_at: string;
  proposed_discount_pct: number;
  lines: DraftLine[];
}

export interface AuditEntry {
  id: number;
  draft_id: string;
  user_id: string;
  action: string;
  at: string;
  note: string | null;
  status_before: QuoteStatus | null;
  status_after: QuoteStatus;
}
