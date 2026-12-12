export const UNITS_OF_MEASURE = [
  'unit',
  'kg',
  'g',
  'litre',
  'ml',
  'bag',
  'carton',
  'pallet',
  'tonne',
  'pack',
] as const;

export type UnitOfMeasure = (typeof UNITS_OF_MEASURE)[number];

/**
 * Quantities are stored in integer milli-units (1.000 = 1000) to avoid IEEE-754 float drift.
 */
export function toMilli(quantity: number | string): number {
  const str = typeof quantity === 'number' ? quantity.toFixed(3) : quantity.trim();
  if (!/^-?\d+(\.\d{1,3})?$/.test(str)) {
    throw new Error(`Invalid quantity "${quantity}": max 3 decimal places allowed.`);
  }
  const negative = str.startsWith('-');
  const clean = negative ? str.slice(1) : str;
  const [whole, frac = ''] = clean.split('.');
  const milli = Number(whole) * 1000 + Number(frac.padEnd(3, '0'));
  const signed = negative ? -milli : milli;
  if (!Number.isSafeInteger(signed)) {
    throw new Error(`Quantity exceeds safe integer bounds: ${quantity}`);
  }
  return signed;
}

export function fromMilli(qtyMilli: number): number {
  if (!Number.isSafeInteger(qtyMilli)) {
    throw new Error(`Invalid milli-quantity: ${qtyMilli}`);
  }
  return qtyMilli / 1000;
}

export function addQty(aMilli: number, bMilli: number): number {
  if (!Number.isSafeInteger(aMilli) || !Number.isSafeInteger(bMilli)) {
    throw new Error('Quantities must be safe integers in milli-units');
  }
  return aMilli + bMilli;
}

export function subtractQty(aMilli: number, bMilli: number): number {
  if (!Number.isSafeInteger(aMilli) || !Number.isSafeInteger(bMilli)) {
    throw new Error('Quantities must be safe integers in milli-units');
  }
  return aMilli - bMilli;
}

export function formatQty(qtyMilli: number, unit: UnitOfMeasure): string {
  const val = qtyMilli / 1000;
  const formatted = Number.isInteger(val)
    ? val.toLocaleString('en-KE')
    : val.toLocaleString('en-KE', { minimumFractionDigits: 1, maximumFractionDigits: 3 });
  return `${formatted} ${unit}${val === 1 ? '' : unit === 'unit' || unit === 'bag' || unit === 'carton' || unit === 'pallet' || unit === 'pack' || unit === 'tonne' || unit === 'litre' ? 's' : ''}`;
}
