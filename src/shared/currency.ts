export const SUPPORTED_CURRENCIES = ['USD', 'EUR', 'GBP', 'KES'] as const;
export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

export interface CurrencyConfig {
  code: SupportedCurrency;
  symbol: string;
  name: string;
  minorDecimals: number;
  locale: string;
}

export const CURRENCY_CONFIG: Record<SupportedCurrency, CurrencyConfig> = {
  USD: { code: 'USD', symbol: '$', name: 'US Dollar', minorDecimals: 2, locale: 'en-US' },
  EUR: { code: 'EUR', symbol: '€', name: 'Euro', minorDecimals: 2, locale: 'en-IE' },
  GBP: { code: 'GBP', symbol: '£', name: 'British Pound', minorDecimals: 2, locale: 'en-GB' },
  KES: { code: 'KES', symbol: 'KES', name: 'Kenyan Shilling', minorDecimals: 2, locale: 'en-KE' },
};

export function isSupportedCurrency(value: string): value is SupportedCurrency {
  return (SUPPORTED_CURRENCIES as readonly string[]).includes(value);
}

/**
 * Formats an integer minor-unit amount (e.g. 125050 cents -> "$1,250.50")
 * without floating-point drift.
 */
export function formatMinorUnits(
  amountMinor: number,
  currency: SupportedCurrency = 'USD',
  options?: { showSign?: boolean; masked?: boolean }
): string {
  const cfg = CURRENCY_CONFIG[currency] ?? CURRENCY_CONFIG.USD;
  if (options?.masked) {
    return `${cfg.symbol} ••••••`;
  }
  const safeMinor = Math.trunc(amountMinor);
  const isNegative = safeMinor < 0;
  const absMinor = Math.abs(safeMinor);
  const divisor = 10 ** cfg.minorDecimals;
  const major = Math.floor(absMinor / divisor);
  const remainder = absMinor % divisor;

  const majorFormatted = new Intl.NumberFormat(cfg.locale, {
    maximumFractionDigits: 0,
  }).format(major);

  const minorFormatted = remainder.toString().padStart(cfg.minorDecimals, '0');
  const sign = isNegative ? '-' : options?.showSign && safeMinor > 0 ? '+' : '';
  const prefix = cfg.code === 'KES' ? 'KES ' : cfg.symbol;
  return `${sign}${prefix}${majorFormatted}.${minorFormatted}`;
}

/**
 * Converts a user decimal string (e.g. "125.50") into integer minor units (12550)
 * using string splitting so IEEE-754 float errors (like 19.99 * 100 = 1998.9999...) cannot occur.
 */
export function parseMajorToMinor(rawInput: string | number, currency: SupportedCurrency = 'USD'): number {
  const cfg = CURRENCY_CONFIG[currency] ?? CURRENCY_CONFIG.USD;
  const str = typeof rawInput === 'number' ? rawInput.toString() : rawInput.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(str)) {
    throw new Error('Amount must be a positive number with up to 2 decimal places.');
  }
  const [wholePart, fracPart = ''] = str.split('.');
  const paddedFrac = fracPart.padEnd(cfg.minorDecimals, '0').slice(0, cfg.minorDecimals);
  const minor = Number(wholePart) * 10 ** cfg.minorDecimals + Number(paddedFrac);
  if (!Number.isSafeInteger(minor) || minor <= 0) {
    throw new Error('Amount must be greater than zero.');
  }
  return minor;
}
