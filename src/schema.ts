export const DROP_SCHEMA = `
DROP TABLE IF EXISTS audit_log;
DROP TABLE IF EXISTS quotes;
`;

/** The insert trigger closes the INSERT OR REPLACE path, which skips delete triggers. */
export const CREATE_SCHEMA = `
CREATE TABLE IF NOT EXISTS quotes (
  draft_id TEXT PRIMARY KEY,
  rfq_id TEXT NOT NULL,
  lines_key TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL,
  duplicate_of TEXT,
  approver_id TEXT,
  status TEXT NOT NULL,
  draft_json TEXT NOT NULL,
  result_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS quotes_rfq ON quotes (rfq_id, lines_key);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  draft_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  action TEXT NOT NULL,
  at TEXT NOT NULL,
  note TEXT,
  status_before TEXT,
  status_after TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_replace BEFORE INSERT ON audit_log
WHEN EXISTS (SELECT 1 FROM audit_log WHERE id = NEW.id)
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
`;
