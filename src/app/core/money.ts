// Money is integer paise, quantities are integer thousandths. Nothing here uses floating-point
// multiplication: products go through BigInt and are rounded half-up to the nearest paisa.

export const MAX_AMOUNT_PAISE = 1_000_000_000_000;
export const MAX_RATE_PAISE = 1_000_000_000;
export const MAX_QUANTITY_MILLI = 1_000_000_000;

export class MoneyError extends Error {}

const PAISE_PER_RUPEE = 100;
const MILLI_PER_UNIT = 1000;

function decimalText(value: unknown, label: string): string {
  const text = typeof value === 'number'
    ? (Number.isFinite(value) ? String(value) : '')
    : typeof value === 'string' ? value.trim() : '';
  if (!/^\d+(\.\d+)?$/.test(text)) {
    throw new MoneyError(`${label} must be a non-negative number.`);
  }
  return text;
}

function scaled(value: unknown, decimals: number, max: number, label: string): number {
  const [whole, fraction = ''] = decimalText(value, label).split('.');
  if (fraction.length > decimals) {
    throw new MoneyError(`${label} can have at most ${decimals} decimal places.`);
  }
  const result = Number(whole) * 10 ** decimals + Number(fraction.padEnd(decimals, '0') || '0');
  if (!Number.isSafeInteger(result) || result > max) {
    throw new MoneyError(`${label} is too large.`);
  }
  return result;
}

/** Rupees typed by a user (at most 2 decimals) to paise, for an amount. */
export function amountToPaise(value: unknown, label = 'Amount'): number {
  return scaled(value, 2, MAX_AMOUNT_PAISE, label);
}

/** Rupees typed by a user (at most 2 decimals) to paise, for a per-unit rate. */
export function rateToPaise(value: unknown, label = 'Rate'): number {
  return scaled(value, 2, MAX_RATE_PAISE, label);
}

/** A quantity typed by a user (at most 3 decimals) to thousandths. */
export function quantityToMilli(value: unknown, label = 'Quantity'): number {
  return scaled(value, 3, MAX_QUANTITY_MILLI, label);
}

/** rate (paise) x quantity (thousandths), rounded half-up to a whole paisa. */
export function multiply(ratePaise: number, quantityMilli: number): number {
  assertInteger(ratePaise, 'Rate', MAX_RATE_PAISE);
  assertInteger(quantityMilli, 'Quantity', MAX_QUANTITY_MILLI);
  const product = (BigInt(ratePaise) * BigInt(quantityMilli) + BigInt(MILLI_PER_UNIT / 2)) / BigInt(MILLI_PER_UNIT);
  return checkedAmount(product);
}

/** Exact integer addition of paise (or thousandths); results may be negative (balances). */
export function add(...amounts: number[]): number {
  let total = 0;
  for (const amount of amounts) {
    if (!Number.isSafeInteger(amount)) throw new MoneyError('Amount is not a whole number of paise.');
    total += amount;
    if (!Number.isSafeInteger(total)) throw new MoneyError('Total is too large.');
  }
  return total;
}

export function subtract(minuend: number, subtrahend: number): number {
  return add(minuend, -subtrahend);
}

export function sum<T>(items: readonly T[], pick: (item: T) => number | null | undefined): number {
  return add(...items.map((item) => pick(item) ?? 0));
}

export function checkedAmount(value: number | bigint, label = 'Total'): number {
  const amount = typeof value === 'bigint' ? value : BigInt(value);
  if (amount < 0n || amount > BigInt(MAX_AMOUNT_PAISE)) {
    throw new MoneyError(`${label} is out of range.`);
  }
  return Number(amount);
}

function assertInteger(value: number, label: string, max: number): void {
  if (!Number.isSafeInteger(value) || value < 0 || value > max) {
    throw new MoneyError(`${label} is out of range.`);
  }
}

/** Paise to a rupee decimal string, e.g. 123456 -> "1234.56" (exact, no floating point). */
export function paiseToRupeeText(paise: number): string {
  const negative = paise < 0;
  const absolute = Math.abs(Math.trunc(paise));
  const whole = Math.floor(absolute / PAISE_PER_RUPEE);
  const fraction = String(absolute % PAISE_PER_RUPEE).padStart(2, '0');
  return `${negative ? '-' : ''}${whole}.${fraction}`;
}

/** Display value for form inputs: the exact rupee decimal as a number (at most 2 decimals). */
export function paiseToRupees(paise: number): number {
  return Number(paiseToRupeeText(paise));
}

export function milliToQuantity(milli: number): number {
  return Number(`${Math.floor(milli / MILLI_PER_UNIT)}.${String(milli % MILLI_PER_UNIT).padStart(3, '0')}`);
}

/**
 * Formats paise for display with thousands separators. `minFraction`/`maxFraction` follow the
 * DecimalPipe convention; rounding to fewer decimals than stored is half-up on the magnitude.
 */
export function formatPaise(paise: number | null | undefined, minFraction = 0, maxFraction = 2): string {
  if (paise === null || paise === undefined || !Number.isFinite(paise)) return '';
  const negative = paise < 0;
  let remaining = BigInt(Math.abs(Math.trunc(paise)));
  const digits = Math.min(Math.max(maxFraction, 0), 2);
  if (digits < 2) {
    const divisor = 10n ** BigInt(2 - digits);
    remaining = (remaining + divisor / 2n) / divisor;
  }
  const unit = 10n ** BigInt(digits);
  const whole = remaining / unit;
  let fraction = digits === 0 ? '' : String(remaining % unit).padStart(digits, '0');
  while (fraction.length > Math.min(minFraction, digits) && fraction.endsWith('0')) {
    fraction = fraction.slice(0, -1);
  }
  const grouped = new Intl.NumberFormat('en-US').format(whole);
  const text = fraction ? `${grouped}.${fraction}` : grouped;
  return negative && (whole > 0n || fraction.replaceAll('0', '') !== '') ? `-${text}` : text;
}
