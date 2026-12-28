import { setTimeout as sleep } from "node:timers/promises";

export interface StockItem {
  part_number: string;
  warehouses: Record<string, number>;
  as_of: string;
}

export type StockResult =
  | { ok: true; items: Map<string, StockItem> } // parts missing from items were not found
  | { ok: false; reason: string };

const TIMEOUT_MS = 2_000;
const MAX_ATTEMPTS = 4;
const BASE_DELAY_MS = 250;
const MAX_BATCH = 50;

class StockError extends Error {
  constructor(message: string, readonly retryable: boolean, readonly retryAfterMs = 0) {
    super(message);
  }
}

export async function fetchStock(baseUrl: string, partNumbers: string[]): Promise<StockResult> {
  const parts = [...new Set(partNumbers)];
  const items = new Map<string, StockItem>();
  try {
    for (let i = 0; i < parts.length; i += MAX_BATCH) {
      const query = parts.slice(i, i + MAX_BATCH).map(encodeURIComponent).join(",");
      for (const item of await getWithRetry(`${baseUrl}/v1/stock?part_numbers=${query}`)) {
        items.set(item.part_number, item);
      }
    }
    return { ok: true, items };
  } catch (error) {
    if (!(error instanceof StockError)) throw error;
    const reason = error.retryable ? "stock unavailable after retries" : `stock unavailable: ${error.message}`;
    return { ok: false, reason };
  }
}

async function getWithRetry(url: string): Promise<StockItem[]> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await getOnce(url);
    } catch (error) {
      if (!(error instanceof StockError)) throw error;
      const label = `[stock] attempt ${attempt}/${MAX_ATTEMPTS} failed: ${error.message}`;
      if (!error.retryable || attempt === MAX_ATTEMPTS) {
        console.warn(`${label}, giving up`);
        throw error;
      }
      const backoff = BASE_DELAY_MS * 2 ** (attempt - 1);
      const wait = Math.round(Math.max(backoff, error.retryAfterMs) + Math.random() * backoff);
      console.warn(`${label}, retrying in ${wait} ms`);
      await sleep(wait);
    }
  }
}

async function getOnce(url: string): Promise<StockItem[]> {
  let status: number;
  let text: string;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    status = response.status;
    text = await response.text();
  } catch (error) {
    const { name, message, cause } = error as Error & { cause?: { code?: string } };
    throw new StockError(name === "TimeoutError" ? `timeout after ${TIMEOUT_MS} ms` : `network error (${cause?.code ?? message})`, true);
  }

  const body = parseJson(text);
  if (status !== 200) {
    const seconds = Number(body?.retry_after_seconds);
    throw new StockError(`HTTP ${status}`, status >= 500 || status === 429, seconds > 0 ? seconds * 1000 : 0);
  }
  if (!Array.isArray(body?.items)) throw new StockError("invalid response body", false);
  return body.items;
}

function parseJson(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
