import type { Approver } from "./reporting.ts";
import type { Quote, QuoteStatus } from "./types.ts";

export type Action = "approve" | "reject" | "release";

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** Returns the status the quote moves to, or throws the HTTP error that explains why it cannot. */
export function nextStatus(quote: Quote, user: Approver, action: Action, note: string | null): QuoteStatus {
  const isSpecialist = user.role === "quote_specialist";

  if (action === "release") {
    if (!isSpecialist) throw new HttpError(403, "only a quote specialist can release a quote");
    if (quote.status !== "approved") throw new HttpError(409, `quote is ${quote.status}, not approved`);
    return "released";
  }

  if (quote.status === "pending_specialist") {
    if (!isSpecialist) throw new HttpError(403, "a quote specialist must review this quote first");
  } else if (quote.status === "pending_approver") {
    if (user.approver_id !== quote.approver_id) {
      throw new HttpError(403, "only the routed approver can decide this quote");
    }
  } else {
    throw new HttpError(409, `quote is already ${quote.status}`);
  }

  if (action === "reject") {
    if (!note) throw new HttpError(400, "a rejection needs a note");
    return "rejected";
  }

  const needsApprover = quote.routing_status === "approver_required";
  if (quote.net_total === null) throw new HttpError(409, "quote has no complete price and cannot be approved");
  if (needsApprover && !quote.approver_id) {
    throw new HttpError(409, "quote has no available approver and cannot be approved");
  }
  if (quote.specialist_review_flags.length > 0 && !note) {
    throw new HttpError(400, "a quote with flags needs a note to be approved");
  }
  return needsApprover && quote.status === "pending_specialist" ? "pending_approver" : "approved";
}
