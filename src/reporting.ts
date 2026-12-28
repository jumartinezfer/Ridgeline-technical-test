import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "csv-parse/sync";
import { toCents } from "./decimal.ts";

export interface ContractPrice {
  priceCents: bigint;
  validFrom: string;
  validTo: string;
}

export interface Approver {
  approver_id: string;
  role: string;
  region: string;
  backup_approver_id: string;
  out_of_office_from: string;
  out_of_office_to: string;
}

export interface ReportingData {
  exportedAt: string;
  listPriceCents: Map<string, bigint>;
  customerRegion: Map<string, string>;
  contracts: Map<string, ContractPrice[]>;
  approvers: Map<string, Approver>;
}

export const contractKey = (customerId: string, partNumber: string) => `${customerId}|${partNumber}`;

/** Reads the nightly export. The files are never written to. */
export function loadReporting(dir: string): ReportingData {
  const rows = (file: string): Record<string, string>[] =>
    parse(readFileSync(join(dir, file)), { columns: true, bom: true, skip_empty_lines: true, trim: true });

  const contracts = new Map<string, ContractPrice[]>();
  for (const row of rows("contract_prices.csv")) {
    const key = contractKey(row.customer_id!, row.part_number!);
    const contract = { priceCents: price(row.contract_price!), validFrom: row.valid_from!, validTo: row.valid_to! };
    contracts.set(key, [...(contracts.get(key) ?? []), contract]);
  }

  return {
    exportedAt: JSON.parse(readFileSync(join(dir, "export_metadata.json"), "utf8")).exported_at,
    listPriceCents: new Map(rows("products.csv").map((r) => [r.part_number!, price(r.list_price!)])),
    customerRegion: new Map(rows("customers.csv").map((r) => [r.customer_id!, r.region!])),
    contracts,
    approvers: new Map(rows("approvers.csv").map((r) => [r.approver_id!, r as unknown as Approver])),
  };
}

function price(text: string): bigint {
  const cents = toCents(Number(text));
  if (cents <= 0n) throw new Error(`Invalid price in reporting export: "${text}"`);
  return cents;
}
