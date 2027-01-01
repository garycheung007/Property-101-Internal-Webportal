// What each complex still needs, and how typed answers are checked and saved. The Missing Details
// page and the disclosure reminder share these rules, so they always agree on what is missing.
import { BodyCorporate, Contractor, Permission } from '../types';
import { addDays, daysBetween, localToday, parseDate, parseFyeDate, startOfDay, toLocalISO } from './dates';
import { finishInsuranceCycle, newExpiryProblem } from './insurance';
import { getAgmCycle, getFinancialYearLevies, getLevyInstalments, isLevyOutstanding } from './schedules';
import { getWaterArrangement } from './waterCharges';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// A policy normally runs a year; further away than this is almost always a wrong year.
const LONGEST_POLICY_DAYS = 550;
// Accounts are prepared yearly, and can take some months after the year end.
const OLD_BALANCE_MONTHS = 15;

export type DetailId = 'insurance' | 'agm' | 'yearEnd' | 'water' | 'levies' | 'balances' | 'ltmp' | 'broker' | 'underwriter' | 'bank' | 'budget';

export const DETAILS: { id: DetailId; label: string; permission: Permission }[] = [
  { id: 'insurance', label: 'Insurance expiry', permission: 'edit_complex_insurance' },
  { id: 'agm', label: 'Last AGM', permission: 'create_edit_meetings' },
  { id: 'yearEnd', label: 'Financial year end', permission: 'edit_complex_admin_fields' },
  { id: 'water', label: 'Water', permission: 'edit_complex_disclosure' },
  { id: 'levies', label: 'Levy due dates', permission: 'edit_complex_levy' },
  { id: 'balances', label: 'Fund balances', permission: 'edit_complex_disclosure' },
  { id: 'ltmp', label: 'Maintenance plan (LTMP)', permission: 'edit_complex_disclosure' },
  { id: 'broker', label: 'Insurance broker', permission: 'edit_complex_insurance' },
  { id: 'underwriter', label: 'Insurance underwriter', permission: 'edit_complex_insurance' },
  { id: 'bank', label: 'Bank account', permission: 'edit_complex_admin_fields' },
  { id: 'budget', label: 'Annual budget', permission: 'edit_complex_admin_fields' },
];
export const detailLabel = (id: DetailId): string => DETAILS.find(d => d.id === id)!.label;

// ── Reading saved values ────────────────────────────────────────────────────

/** A dollar amount, or null for blanks and words such as "TBC". A fund can be overdrawn, so minus is fine. */
export const readMoney = (value?: string | number | null): number | null => {
  const v = String(value ?? '').replace(/[$,\s]/g, '');
  return /^-?\d+(\.\d{1,2})?$/.test(v) ? parseFloat(v) : null;
};
const isFilled = (value?: string): boolean => !!value?.trim() && !/^(n\/?a|tb[ac]|nil|none|unknown|-+)$/i.test(value.trim());

/** The day and month in "31-Mar" or "31 March". The month counts from 0. */
export const readDayMonth = (value?: string): { day: number; month: number } | null => {
  const m = (value || '').trim().match(/^(\d{1,2})[\s\-/]([a-z]+)$/i);
  const d = m && parseFyeDate(value, 2024);
  return d ? { day: +m![1], month: d.getMonth() } : null;
};

/** True when both dates can be read and the year ends the day before it starts again. */
export const isFullFinancialYear = (start?: string, end?: string): boolean => {
  const s = readDayMonth(start), e = readDayMonth(end);
  if (!s || !e) return false;
  const dayBefore = new Date(2025, s.month, s.day - 1);
  return dayBefore.getMonth() === e.month && (dayBefore.getDate() === e.day || (e.month === 1 && e.day === 29));
};

export const findBroker = (bc: BodyCorporate, contractors: Contractor[]) => contractors.find(c => c.name === bc.insuranceBroker);
const hasWaterAgent = (bc: BodyCorporate, contractors: Contractor[]) => contractors.some(c => c.id === bc.waterRateContractorId);

export const MISSING = {
  water: (bc: BodyCorporate) => !bc.waterRateDescription?.trim(),
  waterAgent: (bc: BodyCorporate, contractors: Contractor[]) => getWaterArrangement(bc.waterRateDescription) === 'agent' && !hasWaterAgent(bc, contractors),
  operating: (bc: BodyCorporate) => readMoney(bc.operatingFundBalance) === null,
  reserve: (bc: BodyCorporate) => readMoney(bc.reserveFundBalance) === null,
  ltmp: (bc: BodyCorporate) => !parseDate(bc.ltmpLastRenewalDate),
  instalments: (bc: BodyCorporate) => !(parseInt(bc.levyInstalments || '') > 0),
  bankName: (bc: BodyCorporate) => !isFilled(bc.bcAccountName),
  bankNumber: (bc: BodyCorporate) => !isFilled(bc.bcAccountNumber),
  underwriter: (bc: BodyCorporate) => !isFilled(bc.insuranceUnderwriter),
};

/** Why the fund balances may be out of date, for the disclosure reminder. '' when they are recent. */
export const balanceAgeWarning = (bc: BodyCorporate, now = new Date()): string => {
  if (MISSING.operating(bc) && MISSING.reserve(bc)) return '';
  const asAt = parseDate(bc.fundBalancesAsAt);
  if (!asAt) return 'Date of the fund balances (not recorded, so check they are recent)';
  const oldest = new Date(now.getFullYear(), now.getMonth() - OLD_BALANCE_MONTHS, now.getDate());
  return asAt < oldest ? `Newer fund balances (these are as at ${longDate(asAt)})` : '';
};
export const longDate = (d: Date): string => `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;

/** What this complex still needs. Societies only need insurance, year end and AGM details. */
export const getMissingDetails = (bc: BodyCorporate, contractors: Contractor[], meetingsLoaded: boolean, now = new Date()): DetailId[] => {
  const isBc = bc.type !== 'Incorporated Society';
  const expiry = parseDate(bc.insuranceExpiry);
  const levies = getFinancialYearLevies(bc, now);
  const checks: [DetailId, boolean][] = [
    ['insurance', !expiry || daysBetween(now, expiry) < 0],
    ['agm', meetingsLoaded && getAgmCycle(bc, now)?.alert?.kind === 'overdue'],
    ['yearEnd', !parseFyeDate(bc.financialYearEnd, now.getFullYear()) || (isBc && !isFullFinancialYear(bc.financialYearStart, bc.financialYearEnd))],
    ['water', isBc && (MISSING.water(bc) || MISSING.waterAgent(bc, contractors))],
    ['levies', isBc && (MISSING.instalments(bc) || !levies.levies.length || levies.fromOtherYear)],
    ['balances', isBc && (MISSING.operating(bc) || MISSING.reserve(bc))],
    ['ltmp', isBc && MISSING.ltmp(bc)],
    ['broker', isBc && !findBroker(bc, contractors)],
    ['underwriter', isBc && MISSING.underwriter(bc)],
    ['bank', isBc && (MISSING.bankName(bc) || MISSING.bankNumber(bc))],
    ['budget', isBc && !(Number(readMoney(bc.approvedBudget)) > 0)],
  ];
  return checks.filter(([, missing]) => missing).map(([id]) => id);
};

// ── Typed answers ───────────────────────────────────────────────────────────

export interface Draft {
  insurance: string;
  yearDay: string; yearMonth: string;
  water: string; waterAgent: string;
  levyCount: string; levyDates: string[]; levyPast: '' | 'done' | 'chase';
  operating: string; reserve: string; asAt: string;
  ltmp: string; broker: string; underwriter: string;
  bankName: string; bankNumber: string; budget: string;
}

const FIELDS: Record<DetailId, (keyof Draft)[]> = {
  insurance: ['insurance'], agm: [], yearEnd: ['yearDay', 'yearMonth'], water: ['water', 'waterAgent'],
  levies: ['levyCount', 'levyDates', 'levyPast'], balances: ['operating', 'reserve', 'asAt'], ltmp: ['ltmp'],
  broker: ['broker'], underwriter: ['underwriter'], bank: ['bankName', 'bankNumber'], budget: ['budget'],
};

/** The boxes as they first appear: blank, or holding the part that is already known. */
export const startDraft = (bc: BodyCorporate): Draft => {
  const savedEnd = (bc.financialYearEnd || '').trim().toLowerCase(); // some records hold only a month, such as "Aug"
  const month = savedEnd.length >= 3 ? MONTHS.findIndex(m => m.toLowerCase().startsWith(savedEnd)) : -1;
  const count = MISSING.instalments(bc) ? 0 : parseInt(bc.levyInstalments!);
  // Dates already saved for this year are shown, so they are never replaced unseen.
  const year = getFinancialYearLevies(bc);
  const savedLevies = year.fromOtherYear || !isFullFinancialYear(bc.financialYearStart, bc.financialYearEnd) ? [] : year.levies.map(l => toLocalISO(l.dueDate));
  return {
    insurance: '',
    yearDay: '', yearMonth: month >= 0 ? String(month) : '',
    water: bc.waterRateDescription || '', waterAgent: '',
    levyCount: count ? String(count) : '', levyDates: savedLevies.length ? savedLevies : Array(count).fill(''), levyPast: '',
    operating: MISSING.operating(bc) ? '' : bc.operatingFundBalance!, reserve: MISSING.reserve(bc) ? '' : bc.reserveFundBalance!, asAt: bc.fundBalancesAsAt || '',
    ltmp: '', broker: '', underwriter: '',
    bankName: MISSING.bankName(bc) ? '' : bc.bcAccountName!, bankNumber: MISSING.bankNumber(bc) ? '' : bc.bcAccountNumber!, budget: '',
  };
};

export const isTouched = (bc: BodyCorporate, id: DetailId, draft: Draft): boolean => {
  const start = startDraft(bc);
  return FIELDS[id].some(k => JSON.stringify(start[k]) !== JSON.stringify(draft[k]));
};

/** The complex with the year end typed beside it, because levy dates depend on the year. */
export const withTypedYear = (bc: BodyCorporate, draft: Draft): BodyCorporate =>
  !isTouched(bc, 'yearEnd', draft) || draftProblem(bc, 'yearEnd', draft) ? bc : { ...bc, ...draftChanges(bc, 'yearEnd', draft, '').changes };
export const levyYearKnown = (bc: BodyCorporate): boolean => isFullFinancialYear(bc.financialYearStart, bc.financialYearEnd);

const financialYear = (bc: BodyCorporate, now: Date): { start: Date; end: Date } => {
  const startIn = (y: number) => parseFyeDate(bc.financialYearStart, y) || new Date(y, 3, 1);
  const year = startIn(now.getFullYear()) <= startOfDay(now) ? now.getFullYear() : now.getFullYear() - 1;
  return { start: startIn(year), end: addDays(startIn(year + 1), -1) };
};
export const hasPastLevyDates = (draft: Draft, now = new Date()): boolean =>
  draft.levyDates.some(d => { const date = parseDate(d); return !!date && date < startOfDay(now); });

/** Why this answer can't be saved yet, or '' when it can. */
export const draftProblem = (bc: BodyCorporate, id: DetailId, draft: Draft, now = new Date()): string => {
  switch (id) {
    case 'insurance': {
      const date = parseDate(draft.insurance);
      if (date && daysBetween(now, date) > LONGEST_POLICY_DAYS) return 'This is more than 18 months away. Check the year.';
      return newExpiryProblem(bc, draft.insurance, now);
    }
    case 'yearEnd': {
      const day = parseInt(draft.yearDay);
      if (!day || draft.yearMonth === '') return 'Choose the day and the month.';
      return day > new Date(2024, +draft.yearMonth + 1, 0).getDate() ? `${MONTHS[+draft.yearMonth]} has no day ${day}.` : '';
    }
    case 'water':
      if (!draft.water) return 'Choose how water is charged.';
      return getWaterArrangement(draft.water) === 'agent' && !draft.waterAgent ? 'Choose the utility agent.' : '';
    case 'levies': {
      const typed = withTypedYear(bc, draft);
      if (!levyYearKnown(typed)) return 'The financial year end is needed first.';
      if (!draft.levyCount) return 'Choose how many instalments there are each year.';
      const dates = draft.levyDates.map(d => parseDate(d));
      if (dates.some(d => !d)) return 'Enter every due date.';
      if (new Set(draft.levyDates).size !== dates.length) return 'Two of the due dates are the same.';
      const { start, end } = financialYear(typed, now);
      if (dates.some(d => d! < start || d! > end)) return `Enter the dates for this financial year, ${longDate(start)} to ${longDate(end)}.`;
      return hasPastLevyDates(draft, now) && !draft.levyPast ? 'Say whether the levies already due need following up.' : '';
    }
    case 'balances': {
      if (readMoney(draft.operating) === null) return 'Enter the operating fund balance, for example 12500.00.';
      if (readMoney(draft.reserve) === null) return 'Enter the reserve fund balance. Enter 0 if there is none.';
      const asAt = parseDate(draft.asAt);
      if (!asAt || asAt.getFullYear() < 2000) return 'Enter the date of these balances.';
      return asAt > now ? 'The date of the balances is in the future.' : '';
    }
    case 'ltmp': {
      const date = parseDate(draft.ltmp);
      if (!date || date.getFullYear() < 2000) return 'Enter the date of the last plan.';
      return date > now ? 'This date has not passed yet.' : '';
    }
    case 'broker': return draft.broker ? '' : 'Choose the broker.';
    case 'underwriter': return draft.underwriter ? '' : 'Choose the underwriter.';
    case 'bank':
      if (!isFilled(draft.bankName)) return 'Enter the account name.';
      return /^\d{2}-\d{4}-\d{7}-\d{2,3}$/.test(draft.bankNumber.trim()) ? '' : 'Enter the account number like 02-0108-0123456-000.';
    case 'budget': return Number(readMoney(draft.budget)) > 0 ? '' : 'Enter the annual budget, for example 85000.00.';
    default: return '';
  }
};

/** Exactly the fields to save for one answer, and a line for the complex's History. */
export const draftChanges = (bc: BodyCorporate, id: DetailId, draft: Draft, userName: string, now = new Date()): { changes: Partial<BodyCorporate>; log: string } => {
  const money = (v: string) => readMoney(v)!.toFixed(2);
  const shown = (v: string) => longDate(parseDate(v)!);
  switch (id) {
    case 'insurance':
      // With no earlier date there is no finished year, so any steps already ticked stay.
      return parseDate(bc.insuranceExpiry) ? finishInsuranceCycle(bc, draft.insurance)
        : { changes: { insuranceExpiry: draft.insurance }, log: `Insurance expiry set to ${shown(draft.insurance)}.` };
    case 'yearEnd': {
      // 29 February is kept as the year end; the next year then starts on 1 March.
      const end = new Date(2024, +draft.yearMonth, +draft.yearDay);
      const text = (d: Date) => `${d.getDate()}-${MONTHS[d.getMonth()].slice(0, 3)}`;
      const isFebEnd = end.getMonth() === 1 && end.getDate() >= 28;
      const start = isFebEnd ? new Date(2024, 2, 1) : addDays(end, 1);
      return { changes: { financialYearEnd: text(end), financialYearStart: text(start) }, log: `Financial year set to ${text(start)} to ${text(end)}.` };
    }
    case 'water': {
      const agent = getWaterArrangement(draft.water) === 'agent' ? draft.waterAgent : '';
      return { changes: { waterRateDescription: draft.water, waterRateContractorId: agent }, log: `Water option set to "${draft.water}".` };
    }
    case 'levies': {
      const dates = draft.levyDates.map(d => parseDate(d)!).sort((a, b) => a.getTime() - b.getTime());
      const added = dates.map(d => ({ month: d.getMonth() + 1, day: d.getDate(), year: d.getFullYear() }));
      const today = localToday();
      const hasPast = hasPastLevyDates(draft, now), nothingToChase = hasPast && draft.levyPast === 'done';
      // Only this year's dates are replaced. Dates saved for other years stay.
      const { start, end } = financialYear(withTypedYear(bc, draft), now);
      const kept = (bc.levyDueDateSchedule || []).filter(e => {
        const due = e.year ? new Date(e.year, e.month - 1, Math.min(e.day, new Date(e.year, e.month, 0).getDate())) : null;
        return !!due && (due < start || due > end);
      });
      const statuses = [...(bc.levyInstalmentStatuses || [])];
      const mark = (dueDate: string, status: 'resolved' | 'new', note: string) => {
        // The answer just given wins, except that follow up already under way (such as a letter sent) is kept.
        const at = statuses.findIndex(s => s.dueDate === dueDate);
        if (at >= 0 && (statuses[at].status === status || (status === 'new' && statuses[at].status !== 'resolved'))) return;
        statuses.splice(at >= 0 ? at : statuses.length, at >= 0 ? 1 : 0, { dueDate, status, lastUpdated: today, updatedBy: userName, note });
      };
      if (hasPast) {
        // Older levies settled by one date would count as unpaid once any levy has its own status.
        if (!statuses.length) getLevyInstalments(bc, now).filter(l => l.dueDate < startOfDay(now) && !draft.levyDates.includes(l.dueDateStr) && !isLevyOutstanding(bc, l)).forEach(l => mark(l.dueDateStr, 'resolved', 'Dealt with earlier'));
        dates.filter(d => d < startOfDay(now)).forEach(d => nothingToChase
          ? mark(toLocalISO(d), 'resolved', 'Nothing to follow up when the dates were entered')
          : mark(toLocalISO(d), 'new', 'To follow up'));
      }
      return {
        changes: {
          levyInstalments: String(dates.length),
          levyDueDateSchedule: [...kept, ...added],
          levyDueDates: dates.map(d => `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`).join(', '),
          ...(hasPast ? { levyInstalmentStatuses: statuses } : {}),
        },
        log: `Levy due dates set to ${dates.map(longDate).join(', ')}.${nothingToChase ? ' Levies already due need no follow up.' : ''}`,
      };
    }
    case 'balances':
      return {
        changes: { operatingFundBalance: money(draft.operating), reserveFundBalance: money(draft.reserve), fundBalancesAsAt: draft.asAt },
        log: `Fund balances as at ${shown(draft.asAt)}: operating $${money(draft.operating)}, reserve $${money(draft.reserve)}.`,
      };
    case 'ltmp': return { changes: { ltmpLastRenewalDate: draft.ltmp }, log: `Last maintenance plan (LTMP) date set to ${shown(draft.ltmp)}.` };
    case 'broker': return { changes: { insuranceBroker: draft.broker }, log: `Insurance broker set to ${draft.broker}.` };
    case 'underwriter': return { changes: { insuranceUnderwriter: draft.underwriter }, log: `Insurance underwriter set to ${draft.underwriter}.` };
    case 'bank': return { changes: { bcAccountName: draft.bankName.trim(), bcAccountNumber: draft.bankNumber.trim() }, log: 'Bank account details entered.' };
    case 'budget': return { changes: { approvedBudget: money(draft.budget) }, log: `Annual budget set to $${money(draft.budget)}.` };
    default: return { changes: {}, log: '' };
  }
};
