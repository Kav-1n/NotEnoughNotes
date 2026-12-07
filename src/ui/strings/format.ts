/**
 * Locale-aware Intl formatters for numbers, dates, relative time and byte sizes (ARCH §6.9).
 */

const DEFAULT_LOCALE = 'en-US';

export function formatNumber(
  value: number,
  options?: Intl.NumberFormatOptions,
  locale: string = DEFAULT_LOCALE,
): string {
  return new Intl.NumberFormat(locale, options).format(value);
}

export function formatDate(
  value: Date | number,
  options: Intl.DateTimeFormatOptions = {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  },
  locale: string = DEFAULT_LOCALE,
): string {
  const date = typeof value === 'number' ? new Date(value) : value;
  return new Intl.DateTimeFormat(locale, options).format(date);
}

export function formatRelativeTime(
  value: number,
  unit: Intl.RelativeTimeFormatUnit,
  options?: Intl.RelativeTimeFormatOptions,
  locale: string = DEFAULT_LOCALE,
): string {
  return new Intl.RelativeTimeFormat(locale, {
    numeric: 'auto',
    ...options,
  }).format(value, unit);
}

const BYTE_UNITS: readonly {
  readonly unit: 'byte' | 'kilobyte' | 'megabyte' | 'gigabyte';
  readonly threshold: number;
  readonly divisor: number;
}[] = [
  { unit: 'gigabyte', threshold: 1_000_000_000, divisor: 1_000_000_000 },
  { unit: 'megabyte', threshold: 1_000_000, divisor: 1_000_000 },
  { unit: 'kilobyte', threshold: 1_000, divisor: 1_000 },
  { unit: 'byte', threshold: 0, divisor: 1 },
];

export function formatBytes(bytes: number, locale: string = DEFAULT_LOCALE): string {
  const safe = Number.isFinite(bytes) ? Math.max(0, bytes) : 0;
  const entry = BYTE_UNITS.find((u) => safe >= u.threshold) ?? BYTE_UNITS[BYTE_UNITS.length - 1];
  if (!entry) {
    return formatNumber(0, undefined, locale);
  }
  const scaled = safe / entry.divisor;
  const maxFraction = entry.unit === 'byte' ? 0 : scaled >= 100 ? 0 : 1;
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: entry.unit,
    unitDisplay: 'short',
    maximumFractionDigits: maxFraction,
  }).format(scaled);
}
