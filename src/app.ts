import express, { type ErrorRequestHandler, type Express, type Request, type Response } from "express";
import type { Approver } from "./reporting.ts";
import { HttpError, nextStatus, type Action } from "./review.ts";
import type { QuoteStore } from "./store.ts";
import { QUOTE_STATUSES, type Quote } from "./types.ts";

type QuoteRequest = Request<{ id: string }>;

export function createApp(store: QuoteStore, users: Map<string, Approver>): Express {
  const app = express();

  app.use((req, res, next) => {
    const user = users.get(req.get("X-User-Id") ?? "");
    if (!user) throw new HttpError(401, "unknown or missing X-User-Id");
    res.locals.user = user;
    next();
  });
  app.use(express.json());

  app.get("/quotes", (req, res) => {
    const status = queryText(req, "status");
    if (status !== undefined && !(QUOTE_STATUSES as readonly string[]).includes(status)) {
      throw new HttpError(400, `status must be one of: ${QUOTE_STATUSES.join(", ")}`);
    }
    res.json(store.list({ status, approverId: queryText(req, "approver_id") }));
  });
  app.get("/quotes/:id", (req, res) => {
    res.json(findQuote(store, req.params.id));
  });
  app.get("/quotes/:id/audit", (req, res) => {
    findQuote(store, req.params.id);
    res.json(store.auditTrail(req.params.id));
  });

  const act = (action: Action) => (req: QuoteRequest, res: Response) => {
    const quote = findQuote(store, req.params.id);
    const user: Approver = res.locals.user;
    const note = readNote(req.body);
    const from = quote.status;
    const to = nextStatus(quote, user, action, note);
    const changed = store.changeStatus({ draftId: quote.draft_id, userId: user.approver_id, action, note, from, to });
    if (!changed) throw new HttpError(409, "quote status changed meanwhile");
    res.json({ draft_id: quote.draft_id, status_before: from, status_after: to });
  };
  app.post("/quotes/:id/approve", act("approve"));
  app.post("/quotes/:id/reject", act("reject"));
  // Stub: marks the quote as released, nothing is sent to the customer yet.
  app.post("/quotes/:id/release", act("release"));

  app.patch("/quotes/:id", () => {
    throw new HttpError(501, "editing quotes is not implemented");
  });

  app.use(() => {
    throw new HttpError(404, "route not found");
  });
  app.use(handleError);
  return app;
}

function findQuote(store: QuoteStore, id: string): Quote {
  const quote = store.get(id);
  if (!quote) throw new HttpError(404, `quote ${id} not found`);
  return quote;
}

function queryText(req: Request, name: string): string | undefined {
  const value = req.query[name];
  if (value !== undefined && typeof value !== "string") throw new HttpError(400, `${name} must be given once`);
  return value;
}

function readNote(body: { note?: unknown } | undefined): string | null {
  const note = body?.note ?? "";
  if (typeof note !== "string") throw new HttpError(400, "note must be text");
  return note.trim() || null;
}

const handleError: ErrorRequestHandler = (error, _req, res, _next) => {
  const status = error.status ?? 500; // body parser errors carry their own status
  if (status >= 500 && !(error instanceof HttpError)) console.error(error);
  res.status(status).json({ error: status === 500 ? "internal error" : error.message });
};
