// Which job comes first, what it is called, and where it opens. Shared by the Dashboard and the complex window.
import { Reminder, ReminderType } from '../types';
import { daysBetween, parseDate } from './dates';

export type ComplexTab = 'details' | 'levy' | 'units' | 'insurance' | 'meetings' | 'compliance' | 'disclosure' | 'logs';
export type JobTiming = 'now' | 'week' | 'later';
export interface JobOrder { rank: number; dueDate: string; doBy?: string }

export const CHECKLIST_RANK = 5;

export const jobTiming = (job: { dueDate: string; doBy?: string }, now = new Date()): JobTiming => {
  const due = parseDate(job.doBy || job.dueDate);
  const days = due ? daysBetween(now, due) : 0;
  return days <= 0 ? 'now' : days <= 7 ? 'week' : 'later';
};

/** Lower comes first: expired cover and certificates, minutes, other overdue work, levies, coming work, checklists. */
export const jobRank = (r: Reminder): number => {
  if (r.id.startsWith('ins-exp-') || r.type === ReminderType.BWOF) return 0;
  if (r.id.startsWith('min-')) return 1;
  if (r.type === ReminderType.LEVY) return 3;
  if (r.id.startsWith('chk-')) return CHECKLIST_RANK;
  return r.type === ReminderType.UPCOMING_ACTION || r.type === ReminderType.FINANCIALS_READY ? 4 : 2;
};

const TIMING: Record<JobTiming, number> = { now: 0, week: 1, later: 2 };
export const compareJobs = (a: JobOrder, b: JobOrder): number =>
  TIMING[jobTiming(a)] - TIMING[jobTiming(b)] || a.rank - b.rank || (a.doBy || a.dueDate).localeCompare(b.doBy || b.dueDate);

/** The alert without its leading label, because the page already shows the type and the timing. */
export const jobText = (r: Reminder): string =>
  r.message.replace(/^(INSURANCE|OVERDUE|ACTION|DEBT COLLECTION|CHECKLIST): /, '');

export const jobTab = (r: Reminder): ComplexTab => {
  if (/^(ins|wf)-/.test(r.id)) return 'insurance';
  if (r.id.startsWith('bwof-')) return 'compliance';
  if (r.id.startsWith('ltmp-')) return 'disclosure';
  if (r.id.startsWith('levy-')) return 'levy';
  if (r.id.startsWith('fye-missing-')) return 'details';
  return 'meetings';
};

export const jobLink = (r: Reminder): string =>
  `/complexes?id=${r.bcId}&tab=${jobTab(r)}${r.meetingId ? `&meeting=${r.meetingId}` : ''}&from=dashboard`;
