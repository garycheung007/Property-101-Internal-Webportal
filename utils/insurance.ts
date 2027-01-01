// The yearly insurance renewal steps. The Dashboard, the alerts and the Insurance tab all use these,
// so they always agree on what is done and what comes next.
import { BodyCorporate, InsuranceSettings, InsuranceStepStatus, WorkflowStepConfig } from '../types';
import { DEFAULT_WORKFLOW } from '../constants/defaults';
import { addDays, daysBetween, parseDate, toLocalISO } from './dates';

export const INSURANCE_ALERT_DAYS = 90;
export const INSURANCE_URGENT_DAYS = 14;
// A tick made this long before the expiry date belongs to last year's renewal. Longer if a step is set earlier than that.
const OLD_TICK_DAYS = 180;
const OLD_TICK_MARGIN = 30;
// Expired this long with nothing ticked: almost always renewed, with only the date left to update.
const LIKELY_RENEWED_DAYS = 60;

type Ticks = Record<string, InsuranceStepStatus>;

const stepsFor = (bc: BodyCorporate, settings?: InsuranceSettings): WorkflowStepConfig[] =>
  (settings?.workflowSteps || DEFAULT_WORKFLOW).filter(s => s.id && (!s.isBcOnly || bc.type === 'Body Corporate'));

/** The day the steps for the current expiry date open. Before it, there is nothing to tick yet. */
export const getStepsOpenDate = (bc: BodyCorporate, settings?: InsuranceSettings): Date | null => {
  const expiry = parseDate(bc.insuranceExpiry);
  if (!expiry) return null;
  const earliest = Math.max(0, ...stepsFor(bc, settings).filter(s => s.type === 'prior').map(s => Number(s.offsetDays) || 0));
  return addDays(expiry, -Math.max(OLD_TICK_DAYS, earliest + OLD_TICK_MARGIN));
};

/** Ticks for the current renewal. Ones left over from last year do not count. */
export const getInsuranceTicks = (bc: BodyCorporate, settings?: InsuranceSettings): Ticks => {
  const ticks = bc.insuranceWorkflowProgress || {};
  const from = getStepsOpenDate(bc, settings);
  if (!from) return ticks;
  return Object.fromEntries(Object.entries(ticks).filter(([, t]) => !t?.date || !(new Date(t.date) < from)));
};

/** True when the valuation on record is recent enough, so the valuation step needs no tick. */
export const isValuationCurrent = (bc: BodyCorporate, settings?: InsuranceSettings): boolean => {
  const expiry = parseDate(bc.insuranceExpiry), valued = parseDate(bc.lastInsuranceValuationDate);
  return !!expiry && !!valued && daysBetween(valued, expiry) / 365.25 < (settings?.valuationValidityYears ?? 2);
};

const isDone = (bc: BodyCorporate, step: WorkflowStepConfig, ticks: Ticks, settings?: InsuranceSettings) =>
  !!ticks[step.id]?.completed || (!!step.isValuationCheck && isValuationCurrent(bc, settings));

export interface InsuranceJob {
  expiry: Date;
  daysLeft: number;
  done: number;
  total: number;
  allDone: boolean;
  likelyRenewed: boolean;
  /** The first step, in the configured order, that is due and not done. */
  next?: { step: WorkflowStepConfig; dueDate: Date };
  /** The soonest step that is not due yet. */
  later?: { step: WorkflowStepConfig; dueDate: Date };
}

export const getInsuranceJob = (bc: BodyCorporate, settings?: InsuranceSettings, now = new Date()): InsuranceJob | null => {
  const expiry = parseDate(bc.insuranceExpiry);
  if (!expiry) return null;
  const ticks = getInsuranceTicks(bc, settings);
  const steps = stepsFor(bc, settings);
  const open = steps.filter(s => !isDone(bc, s, ticks, settings))
    .map(step => ({ step, dueDate: addDays(expiry, step.type === 'prior' ? -step.offsetDays : step.offsetDays) }));
  const isDue = (d: Date) => daysBetween(now, d) <= 0;
  return {
    expiry,
    daysLeft: daysBetween(now, expiry),
    done: steps.length - open.length,
    total: steps.length,
    allDone: steps.length > 0 && open.length === 0,
    likelyRenewed: daysBetween(expiry, now) > LIKELY_RENEWED_DAYS && !Object.values(ticks).some(t => t?.completed),
    next: open.find(o => isDue(o.dueDate)),
    later: open.filter(o => !isDue(o.dueDate)).sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime())[0],
  };
};

/** What to save when a step is ticked or unticked, and whether that was the last one. */
export const setInsuranceStep = (bc: BodyCorporate, settings: InsuranceSettings | undefined, stepId: string, completed: boolean, user: { id: string; name: string }) => {
  const insuranceWorkflowProgress: Ticks = {
    ...getInsuranceTicks(bc, settings),
    [stepId]: { completed, date: completed ? new Date().toISOString() : undefined, userId: user.id, userName: user.name },
  };
  const allDone = completed && stepsFor(bc, settings).every(s => isDone(bc, s, insuranceWorkflowProgress, settings));
  return { allDone, changes: { insuranceWorkflowProgress, insuranceCycleComplete: allDone ? true : completed ? bc.insuranceCycleComplete : false } };
};

/** The same day in the next year that has not passed, as a suggestion for the renewed policy. */
export const suggestNextExpiry = (bc: BodyCorporate, now = new Date()): string => {
  const expiry = parseDate(bc.insuranceExpiry);
  if (!expiry) return '';
  const inYear = (y: number) => new Date(y, expiry.getMonth(), expiry.getDate());
  let year = Math.max(expiry.getFullYear() + 1, now.getFullYear());
  if (daysBetween(now, inYear(year)) <= 0) year++;
  return toLocalISO(inYear(year));
};

/** Why a new expiry date can't be used, or '' when it is fine. */
export const newExpiryProblem = (bc: BodyCorporate, newExpiry: string, now = new Date()): string => {
  const date = parseDate(newExpiry), old = parseDate(bc.insuranceExpiry);
  if (!date) return 'Enter the expiry date on the new policy.';
  if (daysBetween(now, date) <= 0) return 'This date has already passed. Enter the expiry date on the new policy.';
  if (old && daysBetween(old, date) <= 0) return 'This must be later than the current expiry date.';
  return '';
};

/** Starts the next insurance year: new expiry date and a clear checklist. */
export const finishInsuranceCycle = (bc: BodyCorporate, newExpiry: string) => ({
  changes: { insuranceExpiry: newExpiry, insuranceWorkflowProgress: {}, insuranceCycleComplete: false },
  log: `Insurance Renewal Completed. Portfolio advanced from ${bc.insuranceExpiry} to ${newExpiry}. Workflow checklist reset for next cycle.`,
});
