export interface MarketConfig {
  code: string;
  countryName: string;
  currency: string;
  currencySymbol: string;
  locale: string;
  timezone: string;
  phoneCountryCode: string;
  defaultTaxRateBps: number; // e.g., 1600 = 16.00%
}

export const MARKETS: Record<string, MarketConfig> = {
  KE: {
    code: 'KE',
    countryName: 'Kenya',
    currency: 'KES',
    currencySymbol: 'KSh',
    locale: 'en-KE',
    timezone: 'Africa/Nairobi',
    phoneCountryCode: '+254',
    defaultTaxRateBps: 1600,
  },
  UG: {
    code: 'UG',
    countryName: 'Uganda',
    currency: 'UGX',
    currencySymbol: 'USh',
    locale: 'en-UG',
    timezone: 'Africa/Kampala',
    phoneCountryCode: '+256',
    defaultTaxRateBps: 1800,
  },
  TZ: {
    code: 'TZ',
    countryName: 'Tanzania',
    currency: 'TZS',
    currencySymbol: 'TSh',
    locale: 'en-TZ',
    timezone: 'Africa/Dar_es_Salaam',
    phoneCountryCode: '+255',
    defaultTaxRateBps: 1800,
  },
  RW: {
    code: 'RW',
    countryName: 'Rwanda',
    currency: 'RWF',
    currencySymbol: 'RF',
    locale: 'en-RW',
    timezone: 'Africa/Kigali',
    phoneCountryCode: '+250',
    defaultTaxRateBps: 1800,
  },
};

export const DEFAULT_MARKET = MARKETS.KE;

export interface Money {
  amountMinor: number; // Integer minor units (e.g. 100 cents = 1 KES)
  currency: string;    // ISO 4217 code
}

export function assertValidMinorUnits(amountMinor: number): void {
  if (!Number.isSafeInteger(amountMinor)) {
    throw new Error(`Invalid minor unit amount: ${amountMinor}. Must be a safe integer.`);
  }
}

export function assertSameCurrency(a: Money, b: Money): void {
  if (a.currency !== b.currency) {
    throw new Error(`Currency mismatch: cannot combine ${a.currency} and ${b.currency}.`);
  }
}

export function money(amountMinor: number, currency = 'KES'): Money {
  assertValidMinorUnits(amountMinor);
  return { amountMinor, currency: currency.toUpperCase() };
}

export function majorToMinor(majorAmount: string | number, currency = 'KES'): Money {
  const str = typeof majorAmount === 'number' ? majorAmount.toFixed(2) : majorAmount.trim();
  if (!/^-?\d+(\.\d{1,2})?$/.test(str)) {
    throw new Error(`Invalid currency amount format: "${majorAmount}"`);
  }
  const negative = str.startsWith('-');
  const clean = negative ? str.slice(1) : str;
  const [whole, frac = ''] = clean.split('.');
  const minor = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  const signed = negative ? -minor : minor;
  return money(signed, currency);
}

export function addMoney(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return money(a.amountMinor + b.amountMinor, a.currency);
}

export function subtractMoney(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return money(a.amountMinor - b.amountMinor, a.currency);
}

/**
 * Multiply money by an integer or milli-quantity (e.g., qtyMilli = 1500 means 1.500 units).
 * Uses half-up integer rounding.
 */
export function multiplyMoneyByMilli(unitPrice: Money, qtyMilli: number): Money {
  assertValidMinorUnits(unitPrice.amountMinor);
  if (!Number.isSafeInteger(qtyMilli)) {
    throw new Error(`Invalid milli-quantity: ${qtyMilli}`);
  }
  const numerator = BigInt(unitPrice.amountMinor) * BigInt(qtyMilli);
  const divisor = 1000n;
  const sign = numerator < 0n ? -1n : 1n;
  const absNum = numerator < 0n ? -numerator : numerator;
  const rounded = (absNum + 500n) / divisor;
  return money(Number(sign * rounded), unitPrice.currency);
}

/**
 * Percentage with basis points (e.g., 1600 bps = 16.00%) using half-up rounding.
 */
export function percentageMoney(base: Money, bps: number): Money {
  assertValidMinorUnits(base.amountMinor);
  if (!Number.isSafeInteger(bps) || bps < 0) {
    throw new Error(`Invalid basis points: ${bps}`);
  }
  const numerator = BigInt(base.amountMinor) * BigInt(bps);
  const sign = numerator < 0n ? -1n : 1n;
  const absNum = numerator < 0n ? -numerator : numerator;
  const rounded = (absNum + 5000n) / 10000n;
  return money(Number(sign * rounded), base.currency);
}

/**
 * Exact proportional allocation distributing remainder pennies sequentially so sum(parts) === total.
 */
export function allocateMoney(total: Money, weights: number[]): Money[] {
  assertValidMinorUnits(total.amountMinor);
  if (weights.length === 0) {
    throw new Error('Cannot allocate money across zero weights');
  }
  const totalWeight = weights.reduce((sum, w) => {
    if (!Number.isSafeInteger(w) || w < 0) {
      throw new Error(`Invalid allocation weight: ${w}`);
    }
    return sum + w;
  }, 0);
  if (totalWeight === 0) {
    throw new Error('Total allocation weight must be greater than zero');
  }

  let remainder = total.amountMinor;
  const results = weights.map((weight) => {
    const share = Math.trunc((total.amountMinor * weight) / totalWeight);
    remainder -= share;
    return share;
  });

  const step = total.amountMinor >= 0 ? 1 : -1;
  let i = 0;
  while (remainder !== 0) {
    if (weights[i] > 0) {
      results[i] += step;
      remainder -= step;
    }
    i = (i + 1) % results.length;
  }

  return results.map((amountMinor) => money(amountMinor, total.currency));
}

export function formatMoney(amountMinor: number, currency = 'KES', locale = 'en-KE'): string {
  const major = amountMinor / 100;
  const prefix = currency === 'KES' ? 'KSh' : currency;
  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(major);
  return `${prefix} ${formatted}`;
}
