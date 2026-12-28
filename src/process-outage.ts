import { OUTAGE_DB_PATH, OUTAGE_RESULTS_PATH } from "./paths.ts";
import { run } from "./run.ts";

await run({
  stockUrl: "http://127.0.0.1:2", // nothing listens here: every connection is refused
  dbPath: OUTAGE_DB_PATH,
  resultsPath: OUTAGE_RESULTS_PATH,
});
