// One place for calendar dates. Never use toISOString() for a date: it gives the UTC day,
// which is still "yesterday" during a New Zealand morning.

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const pad = (n: number) => String(n).padStart(2, '0');
const monthIndex = (name: string): number =>
  name.length < 3 ? -1 : MONTHS.findIndex(m => m.startsWith(name.toLowerCase()) || (name.toLowerCase() === 'sept' && m === 'september'));

/** A real calendar day at local midnight, or null (e.g. for 31 April). */
const makeDate = (year: number, month: number, day: number): Date | null => {
  const d = new Date(year, month, day);
  return d.getMonth() === month && d.getDate() === day ? d : null;
};
const fullYear = (y: string) => parseInt(y.length === 2 ? '20' + y : y);

/** Reads 2027-03-31, 31/03/2027, 31-03-27, 31 March 2027 and 31-Mar-27. Day comes before month. */
export const parseDate = (value?: string | null): Date | null => {
  if (!value || typeof value !== 'string') return null;
  const v = value.trim();
  const iso = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) return makeDate(+iso[1], +iso[2] - 1, +iso[3]);
  const nz = v.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2}|\d{4})$/);
  if (nz && +nz[2] <= 12) return makeDate(fullYear(nz[3]), +nz[2] - 1, +nz[1]);
  const named = v.match(/^(\d{1,2})[\s\-/]+([a-z]+)[\s\-/,]+(\d{2}|\d{4})$/i);
  if (named && monthIndex(named[2]) >= 0) return makeDate(fullYear(named[3]), monthIndex(named[2]), +named[1]);
  // Only values with a year: "Mar" or "31 Mar" would otherwise be read as the year 2001.
  if (!/\d{4}/.test(v)) return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
};

export const startOfDay = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export const toLocalISO = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const localToday = (): string => toLocalISO(new Date());

/** Counts calendar days, so a daylight saving change never shifts the date. */
export const addDays = (d: Date, n: number): Date => {
  const out = new Date(d);
  out.setDate(out.getDate() + n);
  return out;
};

/** Whole calendar days from one date to another; negative when `to` is earlier. */
export const daysBetween = (from: Date, to: Date): number =>
  Math.round((startOfDay(to).getTime() - startOfDay(from).getTime()) / 86400000);

/** The financial year end in a given year, from "31-Mar", "31 March" or any full date. */
export const parseFyeDate = (value: string | undefined, year: number): Date | null => {
  const short = (value || '').trim().match(/^(\d{1,2})[\s\-/]+([a-z]+)$/i);
  const full = short ? null : parseDate(value);
  const month = short ? monthIndex(short[2]) : full ? full.getMonth() : -1;
  const day = short ? +short[1] : full ? full.getDate() : 0;
  if (month < 0 || day < 1 || day > 31) return null;
  // 29 February (or a wrong day such as 31 April) becomes the last day of that month.
  return new Date(year, month, Math.min(day, new Date(year, month + 1, 0).getDate()));
};

/** A snoozed alert comes back on the morning of its return date. */
export const isSnoozeActive = (s: { snoozedUntil: string }): boolean => s.snoozedUntil > localToday();
