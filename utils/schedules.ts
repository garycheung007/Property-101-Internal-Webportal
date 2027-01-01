// The rules for when AGMs, levies, BWOFs and maintenance plans fall due. Every page uses these,
// so the Dashboard, the FYE Schedule and the complex window always agree.
import { BodyCorporate } from '../types';
import { addDays, daysBetween, parseDate, parseFyeDate, startOfDay, toLocalISO } from './dates';

const AGM_ALERT_DAYS = 30;
// An AGM dated later than this is taken as a typing mistake, not as the AGM for that year.
const AGM_MAX_MONTHS_AFTER_YEAR_END = 18;
export const RENEWAL_ALERT_DAYS = 60;
const LTMP_REVIEW_YEARS = 3;

export interface AgmCycle {
  /** The year end whose AGM is being worked on. */
  yearEnd: Date;
  daysUntilYearEnd: number;
  /** An AGM dated on or after `yearEnd`, if there is one. */
  agmDate?: string;
  /** What to alert: the year has ended with no AGM, or it ends within 30 days with no AGM. */
  alert?: { kind: 'overdue' | 'upcoming'; yearEnd: Date };
  /** Year ends that still need an AGM: the last one, or the next one. */
  needsAgm?: Date;
}

/** Why an AGM held on this date can't settle that financial year, or '' when it can. */
export const agmHeldProblem = (yearEnd: Date, date: string, now = new Date()): string => {
  const held = parseDate(date);
  if (!held) return 'Enter the date the AGM was held.';
  if (held >= startOfDay(now)) return 'This date has not passed yet. Use "Start AGM" for an AGM still to come.';
  if (held < yearEnd) return `This is before the year ended (${yearEnd.toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' })}), so it was the AGM for an earlier year.`;
  return '';
};

export const getAgmCycle = (bc: BodyCorporate, now = new Date()): AgmCycle | null => {
  const today = startOfDay(now);
  const thisYear = parseFyeDate(bc.financialYearEnd, today.getFullYear());
  if (!thisYear) return null;
  const ended = thisYear < today;
  const last = ended ? thisYear : parseFyeDate(bc.financialYearEnd, today.getFullYear() - 1)!;
  const next = ended ? parseFyeDate(bc.financialYearEnd, today.getFullYear() + 1)! : thisYear;

  const agms = (bc.meetings || [])
    .filter(m => m.type === 'AGM')
    .map(m => parseDate(m.date))
    .filter((d): d is Date => !!d)
    .sort((a, b) => a.getTime() - b.getTime());
  const agmFor = (yearEnd: Date) => {
    const latest = new Date(yearEnd.getFullYear(), yearEnd.getMonth() + AGM_MAX_MONTHS_AFTER_YEAR_END, yearEnd.getDate());
    return agms.find(d => d >= yearEnd && d <= latest);
  };

  const daysUntilNext = daysBetween(today, next);
  const needsAgm = !agmFor(last) ? last : !agmFor(next) ? next : undefined;
  const alert = needsAgm === last ? { kind: 'overdue' as const, yearEnd: last }
    : needsAgm === next && daysUntilNext <= AGM_ALERT_DAYS ? { kind: 'upcoming' as const, yearEnd: next }
    : undefined;

  // Work moves on to the next year end once the AGM has been held, or is booked for after it.
  const upcomingAgm = agms.find(d => d >= today);
  const heldForLast = agms.some(d => d >= last && d < today);
  const bookedForNext = !!upcomingAgm && (upcomingAgm >= next || bc.agmCycleYear === next.getFullYear());
  const yearEnd = heldForLast || bookedForNext ? next : last;
  const agm = agmFor(yearEnd) || (bookedForNext ? upcomingAgm : undefined);
  return { yearEnd, daysUntilYearEnd: daysBetween(today, yearEnd), agmDate: agm && toLocalISO(agm), alert, needsAgm };
};

export interface LevyInstalment {
  entry: NonNullable<BodyCorporate['levyDueDateSchedule']>[number];
  index: number;
  dueDate: Date;
  dueDateStr: string;
  status?: NonNullable<BodyCorporate['levyInstalmentStatuses']>[number];
}

/** Levy due dates. Without a year, it is the last one that has passed, so it stays after New Year. */
export const getLevyInstalments = (bc: BodyCorporate, now = new Date()): LevyInstalment[] => {
  const today = startOfDay(now);
  const pad = (n: number) => String(n).padStart(2, '0');
  const dateIn = (year: number, month: number, day: number) =>
    new Date(year, month - 1, Math.min(day, new Date(year, month, 0).getDate()));
  return (bc.levyDueDateSchedule || []).map((entry, index) => {
    let year = entry.year;
    if (!year) year = dateIn(today.getFullYear(), entry.month, entry.day) <= today ? today.getFullYear() : today.getFullYear() - 1;
    const dueDate = dateIn(year, entry.month, entry.day);
    const dueDateStr = toLocalISO(dueDate);
    // Older records may hold an impossible date as typed, such as 2026-04-31.
    const asTyped = `${year}-${pad(entry.month)}-${pad(entry.day)}`;
    const status = (bc.levyInstalmentStatuses || []).find(s => s.dueDate === dueDateStr || s.dueDate === asTyped);
    return { entry, index, dueDate, dueDateStr, status };
  });
};

/**
 * The instalments of the financial year we are in, for disclosures. A date saved without a year gets
 * the year that puts it in this financial year. A schedule copied for next year is left out.
 */
export const getFinancialYearLevies = (bc: BodyCorporate, now = new Date()): { levies: Array<Pick<LevyInstalment, 'entry' | 'dueDate'>>; fromOtherYear: boolean } => {
  const today = startOfDay(now);
  const startIn = (year: number) => parseFyeDate(bc.financialYearStart, year) || new Date(year, 3, 1);
  const startYear = startIn(today.getFullYear()) <= today ? today.getFullYear() : today.getFullYear() - 1;
  const [start, next] = [startIn(startYear), startIn(startYear + 1)];
  const dateIn = (year: number, month: number, day: number) =>
    new Date(year, month - 1, Math.min(day, new Date(year, month, 0).getDate()));
  const inThisYear = (e: LevyInstalment['entry']) => {
    const d = dateIn(startYear, e.month, e.day);
    return d >= start ? d : dateIn(startYear + 1, e.month, e.day);
  };
  const schedule = bc.levyDueDateSchedule || [];
  const dated = schedule.map(entry => ({ entry, dueDate: entry.year ? dateIn(entry.year, entry.month, entry.day) : inThisYear(entry) }));
  let levies = dated.filter(l => l.dueDate >= start && l.dueDate < next);
  // Nothing saved for this year: use the same days and months, and let the page say so.
  const fromOtherYear = !levies.length && schedule.length > 0;
  if (fromOtherYear) levies = schedule.map(entry => ({ entry, dueDate: inThisYear(entry) }));
  const seen = new Set<number>();
  levies = levies
    .filter(l => !seen.has(l.dueDate.getTime()) && !!seen.add(l.dueDate.getTime()))
    .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());
  return { levies, fromOtherYear };
};

/** True when nobody has dealt with an instalment that fell due while we managed the complex. */
export const isLevyOutstanding = (bc: BodyCorporate, l: LevyInstalment): boolean => {
  if (l.status?.status === 'resolved') return false;
  const started = parseDate(bc.managementStartDate);
  if (started && l.dueDate < started) return false;
  // Before each instalment had its own status, one date covered everything up to it.
  if (!bc.levyInstalmentStatuses?.length) {
    const lastDone = parseDate(bc.lastDebtCollectionDate);
    if (lastDone && lastDone >= l.dueDate) return false;
  }
  return true;
};

/** Past levies settled only by the old "done up to" date, which stops counting once any levy has its own record. */
export const getLeviesSettledByDate = (bc: BodyCorporate, now = new Date()): LevyInstalment[] => {
  const lastDone = parseDate(bc.lastDebtCollectionDate);
  if (!lastDone || bc.levyInstalmentStatuses?.length) return [];
  return getLevyInstalments(bc, now).filter(l => l.dueDate < startOfDay(now) && l.dueDate <= lastDone);
};

/**
 * The levy records with one status set on the given instalments. Older levies settled by one
 * "done up to" date are recorded as dealt with first, so they do not come back as overdue.
 */
export const setLevyStatus = (
  bc: BodyCorporate, dueDates: string[], entry: Omit<NonNullable<BodyCorporate['levyInstalmentStatuses']>[number], 'dueDate'>, now = new Date(),
): NonNullable<BodyCorporate['levyInstalmentStatuses']> => {
  // A record saved under an impossible date, such as 31 April, belongs to the same instalment.
  const replaced = new Set(dueDates);
  getLevyInstalments(bc, now).forEach(l => { if (l.status && replaced.has(l.dueDateStr)) replaced.add(l.status.dueDate); });
  const settled = getLeviesSettledByDate(bc, now).map(l => ({ ...entry, dueDate: l.dueDateStr, status: 'resolved' as const, note: 'Dealt with earlier' }));
  return [...[...(bc.levyInstalmentStatuses || []), ...settled].filter(s => !replaced.has(s.dueDate)), ...dueDates.map(dueDate => ({ ...entry, dueDate }))];
};

export const getLtmpDue = (bc: BodyCorporate): Date | null => {
  const last = parseDate(bc.ltmpLastRenewalDate);
  return last && new Date(last.getFullYear() + LTMP_REVIEW_YEARS, last.getMonth(), last.getDate());
};

export type RenewalState = 'none' | 'ok' | 'due' | 'expired';
export const getRenewalState = (due: Date | null, now = new Date()): RenewalState => {
  if (!due) return 'none';
  const days = daysBetween(now, due);
  return days < 0 ? 'expired' : days <= RENEWAL_ALERT_DAYS ? 'due' : 'ok';
};
export const levyReminderDate = (bc: BodyCorporate, l: LevyInstalment): Date => addDays(l.dueDate, bc.debtCollectionReminderDays ?? 7);
