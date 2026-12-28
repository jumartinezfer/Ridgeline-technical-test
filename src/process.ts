import { DB_PATH, RESULTS_PATH } from "./paths.ts";
import { run } from "./run.ts";

await run({
  stockUrl: process.env.STOCK_API_URL ?? "http://127.0.0.1:8080",
  dbPath: DB_PATH,
  resultsPath: RESULTS_PATH,
});
