/**
 * Global Currency & Numeric Formatting Utilities
 *
 * Enforces consistent floating-point (2 decimal places) display across all
 * summary cards, tables, modals, and statements in NSFoundationWebApp.
 */

export function formatMoney(amount: unknown): string {
  const num = Number(amount ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  const isNegative = safe < 0;
  const abs = Math.abs(safe);
  const formatted = abs.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return isNegative ? `-৳ ${formatted}` : `৳ ${formatted}`;
}

export const money = formatMoney;

export function formatNumber(value: unknown, decimals = 0): string {
  const num = Number(value ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  return safe.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}
