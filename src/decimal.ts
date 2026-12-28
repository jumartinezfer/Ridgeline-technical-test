/** 100% expressed as an integer: percentages carry four decimals. */
export const FULL_PCT = 1_000_000n;

/** Converts a decimal to a scaled integer, refusing values with more precision than allowed. */
export function toScaled(value: number, decimals: number): bigint {
  const factor = 10 ** decimals;
  const scaled = Math.round(value * factor);
  if (!Number.isSafeInteger(scaled) || Math.abs(value - scaled / factor) > 1e-9) {
    throw new Error(`${value} is not a number with at most ${decimals} decimals`);
  }
  return BigInt(scaled);
}

export const toCents = (amount: number) => toScaled(amount, 2);
export const toPct = (pct: number) => toScaled(pct, 4);

/** Integer division rounded half away from zero (denominator must be positive). */
export function roundDiv(numerator: bigint, denominator: bigint): bigint {
  const half = numerator < 0n ? -denominator : denominator;
  return (2n * numerator + half) / (2n * denominator);
}
