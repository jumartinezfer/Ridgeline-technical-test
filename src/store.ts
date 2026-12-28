import { DatabaseSync } from "node:sqlite";
import { CREATE_SCHEMA, DROP_SCHEMA } from "./schema.ts";
import type { AuditEntry, Draft, Quote, QuoteStatus, RoutingResult } from "./types.ts";

export interface Change {
  draftId: string;
  userId: string;
  action: string;
  note: string | null;
  from: QuoteStatus;
  to: QuoteStatus;
}

export class QuoteStore {
  private readonly db: DatabaseSync;

  constructor(path: string, options: { reset?: boolean } = {}) {
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA busy_timeout = 5000");
    this.transaction(() => {
      if (options.reset) this.db.exec(DROP_SCHEMA);
      this.db.exec(CREATE_SCHEMA);
    });
  }

  /** Id of the original quote when this draft repeats one received within the window. */
  findOriginal(draft: Draft, windowHours: number): string | null {
    const row = this.db.prepare(`
      SELECT coalesce(duplicate_of, draft_id) AS original FROM quotes
      WHERE rfq_id = ? AND lines_key = ? AND abs(created_at_ms - ?) <= ?
      ORDER BY created_at_ms LIMIT 1`)
      .get(draft.rfq_id, linesKey(draft), Date.parse(draft.created_at), windowHours * 3_600_000);
    return row ? String(row.original) : null;
  }

  /** Saves a processed draft and its system audit entry. An existing quote is never overwritten. */
  save(draft: Draft, result: RoutingResult): void {
    const isDuplicate = result.status === "duplicate";
    const status: QuoteStatus = isDuplicate ? "duplicate" : "pending_specialist";
    this.transaction(() => {
      this.db.prepare("INSERT INTO quotes VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
        draft.draft_id, draft.rfq_id, linesKey(draft), Date.parse(draft.created_at),
        result.duplicate_of, result.approver_id, status, JSON.stringify(draft), JSON.stringify(result));
      this.audit(draft.draft_id, "system", isDuplicate ? "mark_duplicate" : "route", null, null, status);
    });
  }

  list(filter: { status?: string; approverId?: string }): Quote[] {
    const status = filter.status ?? null;
    const approver = filter.approverId ?? null;
    return this.db.prepare(`
      SELECT status, draft_json, result_json FROM quotes
      WHERE (? IS NULL OR status = ?) AND (? IS NULL OR approver_id = ?) ORDER BY rowid`)
      .all(status, status, approver, approver).map(toQuote);
  }

  get(draftId: string): Quote | null {
    const row = this.db.prepare("SELECT status, draft_json, result_json FROM quotes WHERE draft_id = ?").get(draftId);
    return row ? toQuote(row) : null;
  }

  auditTrail(draftId: string): AuditEntry[] {
    return this.db.prepare("SELECT * FROM audit_log WHERE draft_id = ? ORDER BY id")
      .all(draftId) as unknown as AuditEntry[];
  }

  /** Changes the status and writes the audit entry together. Returns false if the status already moved on. */
  changeStatus({ draftId, userId, action, note, from, to }: Change): boolean {
    return this.transaction(() => {
      const { changes } = this.db.prepare("UPDATE quotes SET status = ? WHERE draft_id = ? AND status = ?")
        .run(to, draftId, from);
      if (changes === 0) return false;
      this.audit(draftId, userId, action, note, from, to);
      return true;
    });
  }

  close(): void {
    this.db.close();
  }

  /** Always stamped with the real clock, never the business time used for the rules. */
  private audit(draftId: string, userId: string, action: string, note: string | null,
    before: QuoteStatus | null, after: QuoteStatus): void {
    this.db.prepare(`
      INSERT INTO audit_log (draft_id, user_id, action, at, note, status_before, status_after)
      VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(draftId, userId, action, new Date().toISOString(), note, before, after);
  }

  private transaction<T>(work: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const value = work();
      this.db.exec("COMMIT");
      return value;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
}

function toQuote(row: Record<string, unknown>): Quote {
  const draft = JSON.parse(String(row.draft_json)) as Draft;
  const { status: routing_status, ...result } = JSON.parse(String(row.result_json)) as RoutingResult;
  return {
    ...result,
    status: row.status as QuoteStatus,
    routing_status,
    rfq_id: draft.rfq_id,
    customer_id: draft.customer_id,
    created_at: draft.created_at,
    proposed_discount_pct: draft.proposed_discount_pct,
    lines: draft.lines,
  };
}

/** Same parts, quantities and units, whatever the line order. */
function linesKey(draft: Draft): string {
  return JSON.stringify(draft.lines.map((l) => JSON.stringify([l.part_number, l.quantity, l.unit])).sort());
}
