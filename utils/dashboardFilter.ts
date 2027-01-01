// Whose complexes the Dashboard shows, shared with the menu badge so both count the same things.
import { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useData } from '../contexts/DataContext';
import { Reminder, ReminderType, SnoozedAlert } from '../types';
import { isSnoozeActive } from './dates';

const CHANGED = 'dashboard-filter-changed';
const sameName = (a?: string, b?: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/** The chosen manager ('all' or a name). Staff start on their own, or the manager they support. */
export const useDashboardManager = (): [string, (manager: string) => void] => {
  const { user } = useAuth();
  const { complexes, managers } = useData();
  const key = user ? `dashboard_filter_${user.id}` : '';
  const read = () => { try { return key ? localStorage.getItem(key) : null; } catch { return null; } };
  const [chosen, setChosen] = useState<string | null>(read);

  useEffect(() => {
    setChosen(read());
    const onChange = (e: Event) => setChosen((e as CustomEvent<string>).detail);
    window.addEventListener(CHANGED, onChange);
    return () => window.removeEventListener(CHANGED, onChange);
  }, [key]);

  const choose = (manager: string) => {
    if (key) try { localStorage.setItem(key, manager); } catch {}
    window.dispatchEvent(new CustomEvent(CHANGED, { detail: manager }));
  };

  if (chosen) return [chosen, choose];
  const own = user?.supportedManagerName || (managers.some(m => m.id === user?.id) ? user?.name : undefined);
  const hasComplexes = complexes.some(c => !c.isArchived && sameName(c.managerName, own));
  return [own && hasComplexes ? own : 'all', choose];
};

export const isCriticalAlert = (r: Reminder) =>
  r.type !== ReminderType.UPCOMING_ACTION && r.type !== ReminderType.LEVY && r.type !== ReminderType.FINANCIALS_READY;

/** Answers whether an alert is snoozed now, including snoozes saved under its older id. */
export const snoozeChecker = (snoozed: SnoozedAlert[]) => {
  const ids = new Set(snoozed.filter(isSnoozeActive).map(s => s.reminderId));
  return (r: Reminder) => ids.has(r.id) || (!!r.legacyId && ids.has(r.legacyId));
};
