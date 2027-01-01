// The yearly insurance renewal steps. The Dashboard, the alerts and the Insurance tab all use these,
// so they always agree on what is done and what comes next.
import { BodyCorporate, InsuranceSettings, InsuranceStepStatus, WorkflowStepConfig } from '../types';
import { DEFAULT_WORKFLOW } from '../constants/defaults';
import { addDays, daysBetween, parseDate, toLocalISO } from './dates';

export const INSURANCE_ALERT_DAYS = 90;
// A tick made this long before the expiry date belongs to last year's renewal.
const OLD_TICK_DAYS = 180;
// Expired this long with nothing ticked: almost always renewed, with only the date left to update.
const LIKELY_RENEWED_DAYS = 60;

type Ticks = Record<string, InsuranceStepStatus>;

const stepsFor = (bc: BodyCorporate, settings?: InsuranceSettings): WorkflowStepConfig[] =>
  (settings?.workflowSteps || DEFAULT_WORKFLOW).filter(s => s.id && (!s.isBcOnly || bc.type === 'Body Corporate'));

/** Ticks for the current renewal. Ones left over from last year do not count. */
export const getInsuranceTicks = (bc: BodyCorporate): Ticks => {
  const expiry = parseDate(bc.insuranceExpiry);
  const ticks = bc.insuranceWorkflowProgress || {};
  if (!expiry) return ticks;
  const from = addDays(expiry, -OLD_TICK_DAYS);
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
  const ticks = getInsuranceTicks(bc);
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
    ...getInsuranceTicks(bc),
    [stepId]: { completed, date: completed ? new Date().toISOString() : undefined, userId: user.id, userName: user.name },
  };
  const allDone = completed && stepsFor(bc, settings).every(s => isDone(bc, s, insuranceWorkflowProgress, settings));
  return { allDone, changes: { insuranceWorkflowProgress, insuranceCycleComplete: allDone ? true : completed ? bc.insuranceCycleComplete : false } };
};

/** The same day next year, as a suggestion for the renewed policy. */
export const suggestNextExpiry = (bc: BodyCorporate): string => {
  const expiry = parseDate(bc.insuranceExpiry);
  return expiry ? toLocalISO(new Date(expiry.getFullYear() + 1, expiry.getMonth(), expiry.getDate())) : '';
};

/** Starts the next insurance year: new expiry date and a clear checklist. */
export const finishInsuranceCycle = (bc: BodyCorporate, newExpiry: string) => ({
  changes: { insuranceExpiry: newExpiry, insuranceWorkflowProgress: {}, insuranceCycleComplete: false },
  log: `Insurance Renewal Completed. Portfolio advanced from ${bc.insuranceExpiry} to ${newExpiry}. Workflow checklist reset for next cycle.`,
});
