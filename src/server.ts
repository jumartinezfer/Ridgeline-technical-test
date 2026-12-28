import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createApp } from "./app.ts";
import { DB_PATH, REPORTING_DIR } from "./paths.ts";
import { loadReporting } from "./reporting.ts";
import { QuoteStore } from "./store.ts";

const PORT = 3000;

mkdirSync(dirname(DB_PATH), { recursive: true });
const app = createApp(new QuoteStore(DB_PATH), loadReporting(REPORTING_DIR).approvers);
app.listen(PORT, (error) => {
  if (error) throw error;
  console.log(`Review API on http://localhost:${PORT}`);
});
