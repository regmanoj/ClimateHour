/** Carbon-clock arithmetic. Rule 4 (brief): recalculate the countdown from
 * the newest budget + emissions rate each load; stamp "budget as of". */

export type Likelihood = "50" | "67" | "83";

const SECONDS_PER_YEAR = 365.25 * 24 * 3600;

export function tonnesPerSecond(rateGtPerYear: number): number {
  return (rateGtPerYear * 1e9) / SECONDS_PER_YEAR;
}

/** GtCO2 remaining at `now`: budget at its as-of date minus emissions since. */
export function remainingGt(
  budgetGt: number,
  budgetAsOfISO: string,
  rateGtPerYear: number,
  now: Date = new Date()
): number {
  const asOf = new Date(budgetAsOfISO + "T00:00:00Z").getTime();
  const elapsedYears = (now.getTime() - asOf) / 1000 / SECONDS_PER_YEAR;
  return budgetGt - rateGtPerYear * Math.max(0, elapsedYears);
}

export function yearsLeft(remainingGtValue: number, rateGtPerYear: number): number {
  if (rateGtPerYear <= 0) return Infinity;
  return remainingGtValue / rateGtPerYear;
}

export function formatGt(t: number): string {
  return new Intl.NumberFormat("en-GB", { maximumFractionDigits: 3, minimumFractionDigits: 3 }).format(t);
}

export function formatTonnes(t: number): string {
  return new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 }).format(t);
}
