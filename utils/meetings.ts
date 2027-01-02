// The rules for meeting checklists: which list a meeting uses, when each task is due and whether it
// is done. The complex window, the Dashboard and the alerts all use these, so they always agree.
import { BodyCorporate, Meeting, MeetingChecklistItem, MeetingDateSettings, SystemSettings } from '../types';
import { DEFAULT_MEETING_CHECKLIST, DEFAULT_MEETING_DATE_SETTINGS } from '../constants/defaults';
import { addDays, daysBetween, localToday, parseDate, parseFyeDate, startOfDay, toLocalISO } from './dates';
import { getNoiResponseDue } from './meetingDefaults';
import { getAgmCycle } from './schedules';

/** Meetings before this date keep the older rules, so finished ones are not reopened. */
export const NEW_RULES_FROM = '2027-01-02';

export const STAGES = ['NOI', 'NOM', 'PRIOR_TO_MEETING', 'AFTER_MEETING'] as const;
export type Stage = typeof STAGES[number];
export type Checklist = Record<Stage, MeetingChecklistItem[]>;
type AnyMeeting = Partial<Meeting>;

const followsNewRules = (m: AnyMeeting) => !m.date || m.date >= NEW_RULES_FROM;
const isSociety = (bc: BodyCorporate) => bc.type === 'Incorporated Society';

/** An AGM always needs an NOI, a committee meeting never does, and staff answer for an EGM or SGM. */
export const asksAboutNoi = (m: AnyMeeting): boolean => m.type === 'EGM' || m.type === 'SGM';
export const needsNoi = (m: AnyMeeting): boolean => m.type !== 'Committee' && !(asksAboutNoi(m) && m.noiNotApplicable);
export const needsNom = (m: AnyMeeting): boolean => m.type !== 'Committee';

export const getMeetingDateSettings = (bc: BodyCorporate, settings?: SystemSettings): MeetingDateSettings => {
  const key = isSociety(bc) ? 'rs' : 'bc';
  return { ...DEFAULT_MEETING_DATE_SETTINGS[key], ...settings?.meetingDateSettings?.[key], ...bc.meetingDateSettings };
};

/** "Met", "Issued 5 days late", or that the date was never recorded. */
export const noticeTiming = (issuedDate: string | undefined, deadline: string): { text: string; late: boolean } => {
  const sent = parseDate(issuedDate), due = parseDate(deadline);
  if (!sent || !due) return { text: 'Issued, date not recorded', late: false };
  const days = daysBetween(due, sent);
  return days > 0 ? { text: `Issued ${days} day${days !== 1 ? 's' : ''} late`, late: true } : { text: 'Met', late: false };
};

export interface AccountsRequest { year: number; yearEnd: Date; requested: boolean; started: boolean }

/**
 * Whether accounts have been asked for the financial statements for this AGM. Worked out from the
 * request on the FYE Schedule. Null when there is nothing to ask: not the next AGM, or no year end.
 */
export const getAccountsRequest = (bc: BodyCorporate, meeting: AnyMeeting, now = new Date()): AccountsRequest | null => {
  const today = toLocalISO(startOfDay(now));
  if (meeting.type !== 'AGM' || !meeting.id || !meeting.date || meeting.date < today) return null;
  const next = (bc.meetings || []).filter(m => m.type === 'AGM' && m.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0];
  const cycle = next?.id === meeting.id ? getAgmCycle(bc, now) : null;
  if (!cycle) return null;
  const year = cycle.yearEnd.getFullYear();
  const current = bc.agmCycleYear === year;
  const started = current && (bc.agmCycleFinancialsStatus === 'in_progress' || bc.agmCycleFinancialsStatus === 'done');
  return { year, yearEnd: cycle.yearEnd, started, requested: started || (current && !!bc.agmCycleFinancialsNeededBy) };
};

/** Another year's statements that asking for `year` would replace: still being prepared, or done for an AGM not held yet. */
export const getReplacedYear = (bc: BodyCorporate, year: number, now = new Date()): number | null => {
  const other = bc.agmCycleYear;
  if (!other || other === year) return null;
  if (bc.agmCycleFinancialsStatus === 'in_progress') return other;
  const yearEnd = parseFyeDate(bc.financialYearEnd, other), today = startOfDay(now);
  const held = (bc.meetings || []).some(m => { const d = m.type === 'AGM' ? parseDate(m.date) : null; return !!d && !!yearEnd && d >= yearEnd && d < today; });
  return bc.agmCycleFinancialsStatus === 'done' && !held ? other : null;
};

/** What to save when accounts are asked. Work they have already started is never reset. */
export const accountsRequestChanges = (bc: BodyCorporate, year: number, neededBy: string, notes: string): Partial<BodyCorporate> => {
  const sameYear = bc.agmCycleYear === year;
  if (sameYear && (bc.agmCycleFinancialsStatus === 'in_progress' || bc.agmCycleFinancialsStatus === 'done')) return {};
  const sameDate = sameYear && bc.agmCycleFinancialsNeededBy === neededBy;
  return {
    agmCycleYear: year,
    agmCycleFinancialsNeededBy: neededBy,
    agmCycleFinancialsNotes: notes || undefined,
    agmCycleFinancialsStatus: 'not_started',
    // A new date has to be confirmed again.
    agmCycleFinancialsConfirmedByAccounts: sameDate ? !!bc.agmCycleFinancialsConfirmedByAccounts : false,
    agmCycleFinancialsAltDate: sameDate ? bc.agmCycleFinancialsAltDate : undefined,
  };
};

const EMPTY: Checklist = { NOI: [], NOM: [], PRIOR_TO_MEETING: [], AFTER_MEETING: [] };

/** The stages this meeting goes through. */
export const getStages = (m: AnyMeeting): Stage[] => {
  if (m.type === 'Committee') return followsNewRules(m) ? ['PRIOR_TO_MEETING', 'AFTER_MEETING'] : [...STAGES];
  return needsNoi(m) ? [...STAGES] : ['NOM', 'PRIOR_TO_MEETING', 'AFTER_MEETING'];
};

export const getMeetingChecklist = (settings: SystemSettings | undefined, bc: BodyCorporate, meeting: AnyMeeting, now = new Date()): Checklist => {
  const committee = meeting.type === 'Committee' && followsNewRules(meeting);
  const key = committee ? 'committee' : isSociety(bc) ? 'rs' : 'bc';
  const template = { ...EMPTY, ...(settings?.meetingChecklistTemplates?.[key] || DEFAULT_MEETING_CHECKLIST[key]) };
  const applies = (item: MeetingChecklistItem) => {
    // A task added later does not reopen meetings held before it was added.
    if (item.since && meeting.date && meeting.date < item.since) return false;
    if (item.action === 'accounts') return !!getAccountsRequest(bc, meeting, now);
    if (item.action === 'results') return meeting.type === 'AGM';
    if (item.action === 'nominations') return needsNoi(meeting) || !followsNewRules(meeting);
    return true;
  };
  const stages = getStages(meeting);
  return Object.fromEntries(STAGES.map(s => [s, stages.includes(s) ? template[s].filter(applies) : []])) as Checklist;
};

/** A linked task is also done when its job was done elsewhere, such as "Mark as issued". */
export const isItemDone = (item: MeetingChecklistItem, meeting: AnyMeeting, bc: BodyCorporate, now = new Date()): boolean => {
  if (item.action === 'accounts') return !!getAccountsRequest(bc, meeting, now)?.requested;
  const ticked = !!meeting.checklistProgress?.[item.id];
  // Notices and minutes are done only once marked as issued, so the task and its alert always agree.
  // Older meetings could be ticked without that, and stay as they were.
  const tickCounts = ticked && !followsNewRules(meeting);
  switch (item.action) {
    case 'noi_issued': return !!meeting.noiIssued || tickCounts;
    case 'nom_issued': return !!meeting.nomIssued || tickCounts;
    case 'minutes_issued': return !!meeting.minutesIssued || tickCounts;
    case 'nominations': return !!meeting.nominationsChecked || ticked;
    case 'results': return !!meeting.postMeetingUpdateSaved || ticked;
    default: return ticked;
  }
};

export const itemDoneDate = (item: MeetingChecklistItem, meeting: AnyMeeting): string | undefined => {
  const linked = { noi_issued: meeting.noiIssuedDate, nom_issued: meeting.nomIssuedDate, minutes_issued: meeting.minutesIssuedDate, nominations: meeting.nominationsCheckedDate } as Record<string, string | undefined>;
  return (item.action && linked[item.action]) || meeting.checklistDates?.[item.id];
};

/** What changes on the meeting when a task is ticked or unticked, including the job it is linked to. */
export const setItemDone = (item: MeetingChecklistItem, meeting: AnyMeeting, done: boolean): AnyMeeting => {
  const { [item.id]: oldTick, ...otherDates } = meeting.checklistDates || {};
  // Ticked earlier without being marked as issued: the day it was ticked is the day it went out.
  const today = (meeting.checklistProgress?.[item.id] && oldTick) || localToday();
  const changes: AnyMeeting = {
    checklistProgress: { ...meeting.checklistProgress, [item.id]: done },
    checklistDates: done ? { ...otherDates, [item.id]: today } : otherDates,
  };
  const date = (old?: string) => (done ? old || today : undefined);
  if (item.action === 'noi_issued') return { ...changes, noiIssued: done, noiIssuedDate: date(meeting.noiIssuedDate) };
  if (item.action === 'nom_issued') return { ...changes, nomIssued: done, nomIssuedDate: date(meeting.nomIssuedDate) };
  if (item.action === 'minutes_issued') return { ...changes, minutesIssued: done, minutesIssuedDate: date(meeting.minutesIssuedDate) };
  if (item.action === 'nominations') return { ...changes, nominationsChecked: done, nominationsCheckedDate: date(meeting.nominationsCheckedDate) };
  if (item.action === 'results' && !done) return { ...changes, postMeetingUpdateSaved: false };
  return changes;
};

const ISSUED_ACTION = { NOI: 'noi_issued', NOM: 'nom_issued', AFTER_MEETING: 'minutes_issued', NOMINATIONS: 'nominations' } as const;
export type IssuedStage = keyof typeof ISSUED_ACTION;
/** The notice, minutes or nominations check a task is linked to, if any. */
export const getLinkedStage = (item: MeetingChecklistItem): IssuedStage | undefined =>
  (Object.keys(ISSUED_ACTION) as IssuedStage[]).find(s => ISSUED_ACTION[s] === item.action);

/** What still has to be marked as issued before a fully ticked meeting can be closed off. */
export const getUnmarked = (meeting: AnyMeeting): string[] => {
  if (!followsNewRules(meeting) && meeting.minutesIssued) return [];
  const upcoming = !!meeting.date && meeting.date >= localToday();
  return [
    ...(upcoming && needsNoi(meeting) && !meeting.noiIssued ? ['NOI'] : []),
    ...(upcoming && needsNom(meeting) && !meeting.nomIssued ? ['NOM'] : []),
    ...(meeting.minutesIssued ? [] : ['minutes']),
  ];
};

/** "Mark as issued", "Undo" and correcting the date. Undo also unticks the linked task. */
export const setIssued = (stage: IssuedStage, checklist: Checklist, meeting: AnyMeeting, date: string | null): AnyMeeting => {
  const flag = date === null ? undefined : date;
  const changes: AnyMeeting = stage === 'NOI' ? { noiIssued: date !== null, noiIssuedDate: flag }
    : stage === 'NOM' ? { nomIssued: date !== null, nomIssuedDate: flag }
    : stage === 'NOMINATIONS' ? { nominationsChecked: date !== null, nominationsCheckedDate: flag }
    : { minutesIssued: date !== null, minutesIssuedDate: flag };
  if (date !== null) return changes;
  const linked = STAGES.flatMap(s => checklist[s]).filter(i => i.action === ISSUED_ACTION[stage]).map(i => i.id);
  return linked.length ? { ...changes, checklistProgress: { ...meeting.checklistProgress, ...Object.fromEntries(linked.map(id => [id, false])) } } : changes;
};

const subtractWorkingDays = (date: Date, n: number): Date => {
  let out = new Date(date);
  for (let left = n; left > 0;) {
    out = addDays(out, -1);
    if (out.getDay() !== 0 && out.getDay() !== 6) left--;
  }
  return out;
};

/** When nominations close, and when to check them so a reminder can still go out. */
export const getNominations = (bc: BodyCorporate, meeting: AnyMeeting, settings?: SystemSettings): { closes: Date; check: Date; dateSet: boolean } | null => {
  if (!needsNoi(meeting) || !meeting.date) return null;
  const closes = parseDate(meeting.noiResponseDueDate || getNoiResponseDue(bc, settings || {} as SystemSettings, meeting.date));
  return closes && { closes, check: subtractWorkingDays(closes, meeting.noiResponseReminderDays ?? 2), dateSet: !!meeting.noiResponseDueDate };
};

/** When a task is due, or null when it has no date. Zero means the day of the meeting. */
export const getItemDue = (item: MeetingChecklistItem, stage: Stage, bc: BodyCorporate, meeting: AnyMeeting, settings?: SystemSettings): Date | null => {
  if (item.action === 'nominations') return getNominations(bc, meeting, settings)?.check || null;
  const held = parseDate(meeting.date);
  if (!held || item.dueDaysBeforeMeeting == null) return null;
  // Zero used to mean "no date", so older meetings do not suddenly get an overdue task.
  if (item.dueDaysBeforeMeeting === 0 && !followsNewRules(meeting)) return null;
  return addDays(held, stage === 'AFTER_MEETING' ? item.dueDaysBeforeMeeting : -item.dueDaysBeforeMeeting);
};

export const TASK_GROUPS = ['Minutes', 'Updates', 'Filing and follow-up'] as const;

/**
 * The stages shown open when a meeting is opened: the one being worked on, and any earlier or later
 * one with an overdue task. Once the meeting has been held, only the work after it matters.
 */
export const getOpenStages = (checklist: Checklist, bc: BodyCorporate, meeting: AnyMeeting, settings?: SystemSettings, now = new Date()): Stage[] => {
  const stages = getStages(meeting), today = startOfDay(now), held = parseDate(meeting.date);
  if (held && held < today) return ['AFTER_MEETING'];
  const undone = (s: Stage) => checklist[s].filter(i => !isItemDone(i, meeting, bc, now));
  const notIssued = (s: Stage) => (s === 'NOI' && !meeting.noiIssued) || (s === 'NOM' && !meeting.nomIssued);
  const current = stages.find(s => undone(s).length > 0 || notIssued(s));
  return stages.filter(s => s === current || undone(s).some(i => { const due = getItemDue(i, s, bc, meeting, settings); return !!due && due < today; }));
};

/** Jobs that already have their own alert, so their checklist task does not raise a second one. */
export const hasOwnAlert = (item: MeetingChecklistItem): boolean =>
  ['noi_issued', 'nom_issued', 'minutes_issued', 'nominations'].includes(item.action || '');

/** The stages whose unfinished tasks are still chased. Sending the minutes ends only the earlier ones. */
export const getChasedStages = (meeting: AnyMeeting): Stage[] => {
  if (meeting.recordedAfterwards) return [];
  if (!meeting.minutesIssued) return getStages(meeting);
  return followsNewRules(meeting) ? ['AFTER_MEETING'] : [];
};

/** A sensible "needed by" date: after the year end, but in time to go out with the notice of meeting. */
export const suggestFinancialsDate = (bc: BodyCorporate, yearEnd: Date, settings: SystemSettings, agmDate?: string, now = new Date()): string => {
  const today = startOfDay(now);
  const lead = (settings.financialStatementLeadTimeWeeks ?? 3) * 7;
  const afterYearEnd = addDays(yearEnd, lead);
  // Long after the year end, count from today instead of suggesting a date in the past.
  let date = afterYearEnd < today ? addDays(today, lead) : afterYearEnd;
  const agm = parseDate(agmDate);
  if (agm) {
    const notice = addDays(agm, -getMeetingDateSettings(bc, settings).nomDeadlineDays);
    if (notice < date) date = notice;
  }
  return toLocalISO(date < today ? today : date);
};
