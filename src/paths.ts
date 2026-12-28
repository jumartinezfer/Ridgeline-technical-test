import { join } from "node:path";

const root = join(import.meta.dirname, "..");

export const RULES_PATH = join(root, "config/approval_rules.json");
export const REPORTING_DIR = join(root, "data-pack/reporting_db");
export const DRAFTS_PATH = join(root, "data-pack/draft_quotes.json");
export const STOCK_FIXTURE_PATH = join(root, "data-pack/stock_fixture.json");
export const DB_PATH = join(root, "data/demo.db");
export const RESULTS_PATH = join(root, "outputs/routing_results.json");

export const OUTAGE_DB_PATH = join(root, "var/demo.db");
export const OUTAGE_RESULTS_PATH = join(root, "var/routing_results.json");
