import { readFileSync } from "node:fs";
import { toCents, toPct } from "./decimal.ts";

export interface Tier {
  name: string;
  approver_role: string;
  match_customer_region: boolean;
  discount_over_pct: number | null;
  net_total_from: number | null;
}

export interface Rules {
  timezone: string;
  min_extraction_confidence: number;
  max_stock_age_hours: number;
  max_export_age_hours: number;
  duplicate_window_hours: number;
  /** Strictest first. A quote that matches no tier stays with the specialist. */
  tiers: Tier[];
}

export function loadRules(path: string): Rules {
  try {
    const rules = JSON.parse(readFileSync(path, "utf8"));
    validate(rules);
    return rules;
  } catch (error) {
    throw new Error(`Invalid approval rules in ${path}: ${(error as Error).message}`);
  }
}

function check(ok: boolean, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isPositive = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v > 0;
const isText = (v: unknown) => typeof v === "string" && v.trim() !== "";

function validate(rules: unknown): asserts rules is Rules {
  check(isObject(rules), "expected an object");
  check(isText(rules.timezone), "timezone is required");
  new Intl.DateTimeFormat("en-CA", { timeZone: rules.timezone as string }); // throws if unknown
  check(isPositive(rules.min_extraction_confidence) && (rules.min_extraction_confidence as number) <= 1,
    "min_extraction_confidence must be above 0 and at most 1");
  for (const key of ["max_stock_age_hours", "max_export_age_hours", "duplicate_window_hours"]) {
    check(isPositive(rules[key]), `${key} must be a positive number`);
  }
  check(Array.isArray(rules.tiers) && rules.tiers.length > 0, "tiers must be a non-empty array");
  rules.tiers.forEach(validateTier);
  checkStrictestFirst(rules.tiers, "discount_over_pct");
  checkStrictestFirst(rules.tiers, "net_total_from");
}

function validateTier(tier: unknown, index: number): void {
  const at = `tiers[${index}]`;
  check(isObject(tier), `${at} must be an object`);
  check(isText(tier.name), `${at}.name is required`);
  check(isText(tier.approver_role), `${at}.approver_role is required`);
  check(typeof tier.match_customer_region === "boolean", `${at}.match_customer_region must be true or false`);
  const { discount_over_pct: discount, net_total_from: total } = tier;
  check(discount === null || (isPositive(discount) && (discount as number) < 100),
    `${at}.discount_over_pct must be null or between 0 and 100`);
  check(total === null || isPositive(total), `${at}.net_total_from must be null or a positive number`);
  check(discount !== null || total !== null, `${at} needs at least one threshold`);
  if (discount !== null) toPct(discount as number);
  if (total !== null) toCents(total as number);
}

function checkStrictestFirst(tiers: Tier[], key: "discount_over_pct" | "net_total_from"): void {
  const values = tiers.map((tier) => tier[key]).filter((value) => value !== null);
  check(values.every((value, i) => i === 0 || value < values[i - 1]!), `tiers must go from strictest to loosest ${key}`);
}
