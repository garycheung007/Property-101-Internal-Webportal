// Fills in a new AGM from the last one, so staff check details instead of typing them.
import { BodyCorporate, Meeting, SystemSettings } from '../types';
import { DEFAULT_MEETING_DATE_SETTINGS } from '../constants/defaults';
import { addDays, localToday, parseDate, toLocalISO } from './dates';

const isReal = (v?: string) => !!v && !!v.trim() && !/^(tbc|tba)$/i.test(v.trim());

/** When nominations are due back for a meeting on this date. */
export const getNoiResponseDue = (bc: BodyCorporate, settings: SystemSettings, date: string): string => {
  const key = bc.type === 'Incorporated Society' ? 'rs' : 'bc';
  const days = bc.meetingDateSettings?.noiDeadlineDays ?? settings.meetingDateSettings?.[key]?.noiDeadlineDays ?? DEFAULT_MEETING_DATE_SETTINGS[key].noiDeadlineDays;
  const d = parseDate(date);
  return d ? toLocalISO(addDays(d, -days)) : '';
};

/** Time and venue of the last AGM, with its date. Empty when there is nothing to copy. */
export const getLastAgmDetails = (bc: BodyCorporate): Pick<Meeting, 'prefilledFrom'> & { time?: string; venue?: string } => {
  const last = (bc.meetings || [])
    .filter(m => m.type === 'AGM' && m.date && m.date < localToday() && isReal(m.venue))
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  return last ? { time: last.time || undefined, venue: last.venue, prefilledFrom: last.date } : {};
};
