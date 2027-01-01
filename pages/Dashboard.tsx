import React, { useState, useRef, useEffect } from 'react';
import { useData } from '../contexts/DataContext';
import { useAuth } from '../contexts/AuthContext';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ShieldCheck, Calendar, FileCheck, DollarSign, Clock, MessageCircle, Send, Trash2, X, Filter, CheckCircle2, ClipboardList, ExternalLink, ChevronRight, BellOff, Play, FileText, Mail, Phone, MessageSquare, Ban } from 'lucide-react';
import { Meeting, Reminder, ReminderType } from '../types';
import { DEFAULT_MEETING_CHECKLIST, DEFAULT_MEETING_DATE_SETTINGS } from '../constants/defaults';
import StartAgmProcessModal from '../components/StartAgmProcessModal';
import AgmHeldModal from '../components/AgmHeldModal';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '../firebase';
import { toLocalISO, localToday, daysBetween, isSnoozeActive } from '../utils/dates';
import { getAgmCycle } from '../utils/schedules';
import { isCriticalAlert, snoozeChecker, useDashboardManager } from '../utils/dashboardFilter';
import { useDialog } from '../contexts/DialogContext';
import { useToast } from '../contexts/ToastContext';
import FinishInsuranceCycle from '../components/FinishInsuranceCycle';
import { finishInsuranceCycle, getInsuranceJob, setInsuranceStep } from '../utils/insurance';
import { CHECKLIST_RANK, compareJobs, jobLink, jobRank, jobText, jobTiming } from '../utils/jobs';
import { getLastAgmDetails, getNoiResponseDue } from '../utils/meetingDefaults';

type DashboardCat = 'MEETING' | 'COMPLIANCE' | 'INSURANCE' | 'DEBT' | 'OTHER';
const ALL_CATS: DashboardCat[] = ['MEETING', 'COMPLIANCE', 'INSURANCE', 'DEBT', 'OTHER'];

type PropertyItem =
  | { kind: 'alert';     id: string; rem: Reminder; cat: DashboardCat; dueDate: string }
  | { kind: 'action';    id: string; rem: Reminder; cat: DashboardCat; dueDate: string }
  | { kind: 'levy';      id: string; rem: Reminder; cat: DashboardCat; dueDate: string }
  | { kind: 'checklist'; id: string; ci: any;       cat: DashboardCat; dueDate: string };

type PropertyCard = {
  bcId: string; bcName: string; bcNumber: string; bcType?: string;
  urgencyTier: 'overdue' | 'week' | 'future' | 'clear';
  items: PropertyItem[]; cats: DashboardCat[];
  overdueCount: number; weekCount: number;
};

// Rows shown in each to-do group before "Show all".
const TODO_ROWS = 8;

const subtractWorkingDays = (date: Date, days: number): Date => {
  const result = new Date(date);
  let remaining = days;
  while (remaining > 0) {
    result.setDate(result.getDate() - 1);
    const dow = result.getDay();
    if (dow !== 0 && dow !== 6) remaining--;
  }
  return result;
};

const Dashboard: React.FC = () => {
  const { complexes, reminders, actionComments, addActionComment, removeActionComment, snoozedAlerts, snoozeAlert, unsnoozeAlert, managers, patchComplex, patchMeeting, systemSettings, loadMeetings, loading } = useData();
  const { user, hasPermission } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const upcomingActionsRef = useRef<HTMLDivElement>(null);
  const criticalAlertsRef = useRef<HTMLDivElement>(null);

  const { confirm } = useDialog();
  const [selectedManager, setSelectedManager] = useDashboardManager();
  const [selectedReminder, setSelectedReminder] = useState<Reminder | null>(null);
  const [snoozeTarget, setSnoozeTarget] = useState<Reminder | null>(null);
  const [snoozeGroupItems, setSnoozeGroupItems] = useState<Reminder[]>([]);
  const [agmModalReminder, setAgmModalReminder] = useState<Reminder | null>(null);
  const [agmHeldReminder, setAgmHeldReminder] = useState<Reminder | null>(null);
  const [showAgmRemainingModal, setShowAgmRemainingModal] = useState(false);
  const [dashUrgencyTab, setDashUrgencyTab] = useState<'todo' | 'all' | 'snoozed'>('todo');
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  const [finishBcId, setFinishBcId] = useState<string | null>(null);
  const tickBusy = useRef(new Set<string>());
  const [dashCatFilter, setDashCatFilter] = useState<'all' | DashboardCat>('all');
  const [selectedBcId, setSelectedBcId] = useState<string | null>(null);
  const [levyLogTarget, setLevyLogTarget] = useState<{ bcId: string; dueDate: string; instalmentLabel: string; bcName: string } | null>(null);
  const [levyLogAction, setLevyLogAction] = useState('');
  const [levyLogNote, setLevyLogNote] = useState('');

  useEffect(() => { loadMeetings(); }, [loadMeetings]);

  const activeComplexes = complexes.filter(c => !c.isArchived);

  const filteredComplexes = selectedManager === 'all'
    ? activeComplexes
    : activeComplexes.filter(c => c.managerName?.trim().toLowerCase() === selectedManager.trim().toLowerCase());

  const filteredReminders = reminders.filter(r => {
      const complex = complexes.find(c => c.id === r.bcId);
      if (selectedManager === 'all') return true;
      return complex?.managerName?.trim().toLowerCase() === selectedManager.trim().toLowerCase();
  });

  const today = new Date(); today.setHours(0, 0, 0, 0);
  const isSnoozed = snoozeChecker(snoozedAlerts);
  const criticalAlerts = filteredReminders.filter(r => isCriticalAlert(r) && !isSnoozed(r));
  const financialsReadyAlerts = filteredReminders.filter(r => r.type === ReminderType.FINANCIALS_READY && !isSnoozed(r));
  const snoozedCriticalAlerts = filteredReminders.filter(r => isCriticalAlert(r) && isSnoozed(r));
  const upcomingActions = filteredReminders.filter(r => r.type === ReminderType.UPCOMING_ACTION && !isSnoozed(r));
  const snoozedUpcomingActions = filteredReminders.filter(r => r.type === ReminderType.UPCOMING_ACTION && isSnoozed(r));
  const levyReminders = filteredReminders.filter(r => r.type === ReminderType.LEVY && !isSnoozed(r));
  const snoozedLevyReminders = filteredReminders.filter(r => r.type === ReminderType.LEVY && isSnoozed(r));

  const upcomingMeetings = filteredComplexes
    .flatMap(c => {
        const todayMs = new Date(new Date().setHours(0,0,0,0));
        const typeKey = c.type === 'Incorporated Society' ? 'rs' : 'bc';
        const sysDefault = systemSettings.meetingDateSettings?.[typeKey] || DEFAULT_MEETING_DATE_SETTINGS[typeKey];
        const mds = { ...sysDefault, ...c.meetingDateSettings };
        const results: any[] = [];

        const nextMtg = (c.meetings || [])
            .filter(m => m.type !== 'Committee' && new Date(m.date) >= todayMs)
            .sort((a,b) => new Date(a.date).getTime() - new Date(b.date).getTime())[0];

        if (nextMtg) {
            results.push({
                id: nextMtg.id,
                type: nextMtg.type,
                date: nextMtg.date,
                time: nextMtg.time || 'TBC',
                bcNumber: c.bcNumber,
                bcName: c.name,
                bcId: c.id,
                noiIssued: nextMtg.noiIssued,
                nomIssued: nextMtg.nomIssued,
                noiDueDate: nextMtg.noiDueDate,
                noiResponseDueDate: nextMtg.noiResponseDueDate,
                noiResponseDueTime: nextMtg.noiResponseDueTime,
                complexType: c.type,
                
                noiNotApplicable: nextMtg.noiNotApplicable,
                minutesIssued: nextMtg.minutesIssued,
                noiIssuedDate: nextMtg.noiIssuedDate,
                nomIssuedDate: nextMtg.nomIssuedDate,
                minutesIssuedDate: nextMtg.minutesIssuedDate,
                minutesPrefDays: mds.minutesPreferDays,
                minutesDeadDays: mds.minutesDeadlineDays,
                noiPrefDays: mds.noiPreferDays,
                noiDeadDays: mds.noiDeadlineDays,
                nomPrefDays: mds.nomPreferDays,
                nomDeadDays: c.isocNomDaysPrior ?? mds.nomDeadlineDays,
                isPastMeeting: false,
            });
        }

        (c.meetings || [])
            .filter(m => m.type !== 'Committee' && new Date(m.date) < todayMs && !m.minutesIssued)
            .forEach(m => {
                results.push({
                    id: m.id,
                    type: m.type,
                    date: m.date,
                    time: m.time || 'TBC',
                    bcNumber: c.bcNumber,
                    bcName: c.name,
                    bcId: c.id,
                    complexType: c.type,
                    minutesIssued: m.minutesIssued,
                    noiIssuedDate: m.noiIssuedDate,
                    nomIssuedDate: m.nomIssuedDate,
                    minutesIssuedDate: m.minutesIssuedDate,
                    minutesPrefDays: mds.minutesPreferDays,
                    minutesDeadDays: mds.minutesDeadlineDays,
                    noiPrefDays: mds.noiPreferDays,
                    noiDeadDays: mds.noiDeadlineDays,
                    nomPrefDays: mds.nomPreferDays,
                    nomDeadDays: mds.nomDeadlineDays,
                    isPastMeeting: true,
                });
            });

        return results;
    })
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
    .slice(0, 15);

  const totalUnits = filteredComplexes.reduce((sum, c) => sum + c.units, 0);
  const currentYear = today.getFullYear();

  // AGMs Remaining — two groups:
  // Group A: future AGMs already scheduled this calendar year (not yet happened)
  // Group B: complexes whose last financial year, or the one ending this calendar year, has no AGM
  type AgmRemainingEntry = { id: string; name: string; kind: 'scheduled' | 'unscheduled'; sortDate: Date; nomDeadDays?: number; noiDeadDays?: number; agmDate?: string; fyeDate?: Date; fye?: string; noiIssued?: boolean; nomIssued?: boolean; noiNotApplicable?: boolean; noiIssuedDate?: string; nomIssuedDate?: string; nomDueDate?: string; complexType?: string; };
  const agmScheduledIds = new Set<string>();
  const groupA: AgmRemainingEntry[] = filteredComplexes.flatMap(c =>
    (c.meetings || [])
      .filter(m => m.type === 'AGM' && new Date(m.date) >= today && new Date(m.date).getFullYear() === currentYear)
      .map(m => {
        agmScheduledIds.add(c.id);
        const typeKey = c.type === 'Incorporated Society' ? 'rs' : 'bc';
        const mds = { ...DEFAULT_MEETING_DATE_SETTINGS[typeKey], ...systemSettings.meetingDateSettings?.[typeKey], ...c.meetingDateSettings };
        return { nomDeadDays: c.isocNomDaysPrior ?? mds.nomDeadlineDays, noiDeadDays: mds.noiDeadlineDays, id: c.id, name: c.name, kind: 'scheduled' as const, sortDate: new Date(m.date + 'T00:00:00'), agmDate: m.date, noiIssued: m.noiIssued, nomIssued: m.nomIssued, noiNotApplicable: m.noiNotApplicable, noiIssuedDate: m.noiIssuedDate, nomIssuedDate: m.nomIssuedDate, nomDueDate: m.nomDueDate, complexType: c.type };
      })
  );
  const groupB: AgmRemainingEntry[] = filteredComplexes.flatMap(c => {
    if (agmScheduledIds.has(c.id)) return []; // already in group A
    const yearEnd = getAgmCycle(c, today)?.needsAgm;
    if (!yearEnd || yearEnd.getFullYear() > currentYear) return [];
    return [{ id: c.id, name: c.name, kind: 'unscheduled' as const, sortDate: yearEnd, fyeDate: yearEnd, fye: c.financialYearEnd }];
  });
  const agmRemainingList: AgmRemainingEntry[] = [
    ...groupA.sort((a, b) => a.sortDate.getTime() - b.sortDate.getTime()),
    ...groupB.sort((a, b) => a.sortDate.getTime() - b.sortDate.getTime()),
  ];
  const agmsRemainingThisYear = agmRemainingList.length;

  const meetingChecklistItems = filteredComplexes.flatMap(c => {
    const tplKey = c.type === 'Incorporated Society' ? 'rs' : 'bc';
    const meetingChecklistTemplates = systemSettings.meetingChecklistTemplates?.[tplKey] || DEFAULT_MEETING_CHECKLIST[tplKey];
    return (c.meetings || []).flatMap(meeting => {
      const mtgDate = new Date(meeting.date);
      if (isNaN(mtgDate.getTime())) return [];
      const isFuture = mtgDate >= today;
      const noiDone = meeting.noiIssued || meeting.noiNotApplicable;
      const progress = meeting.checklistProgress || {};
      const items: any[] = [];

      if (isFuture && noiDone && meeting.nomIssued && !meeting.minutesIssued) {
        const priorDue = subtractWorkingDays(mtgDate, 2);
        (meetingChecklistTemplates.PRIOR_TO_MEETING || [])
          .filter(item => !progress[item.id] && !item.dueDaysBeforeMeeting)
          .forEach(item => items.push({
            key: `ptm-${meeting.id}-${item.id}`,
            bcId: c.id, bcName: c.name,
            meetingId: meeting.id, meetingDate: meeting.date, meetingType: meeting.type,
            stage: 'PRIOR_TO_MEETING',
            item,
            dueDate: toLocalISO(priorDue)
          }));
      }

      if (!isFuture && !meeting.minutesIssued && !meeting.recordedAfterwards) {
        (meetingChecklistTemplates.AFTER_MEETING || [])
          .filter(item => !progress[item.id] && !item.dueDaysBeforeMeeting)
          .forEach(item => items.push({
            key: `am-${meeting.id}-${item.id}`,
            bcId: c.id, bcName: c.name,
            meetingId: meeting.id, meetingDate: meeting.date, meetingType: meeting.type,
            stage: 'AFTER_MEETING',
            item,
            dueDate: meeting.date
          }));
      }

      return items;
    });
  }
  );

  const getCatForAlert = (type: ReminderType, message: string): DashboardCat => {
    if (type === ReminderType.INSURANCE || type === ReminderType.INSURANCE_VALUATION) return 'INSURANCE';
    if (type === ReminderType.BWOF || type === ReminderType.LTMP || type === ReminderType.COMPLIANCE) return 'COMPLIANCE';
    if (type === ReminderType.AGM || type === ReminderType.AGM_DUE || message.includes('NOI') || message.includes('NOM') || message.toLowerCase().includes('notice') || message.toLowerCase().includes('minutes')) return 'MEETING';
    return 'OTHER';
  };

  const getCatForAction = (message: string): DashboardCat => {
    const prefix = message.match(/^([A-Z][A-Z\s&]+):/);
    if (prefix) {
      const p = prefix[1].trim();
      if (p === 'INSURANCE' || p.includes('VALUATION')) return 'INSURANCE';
      if (p === 'MEETING' || p.includes('NOI') || p.includes('NOM') || p === 'AGM DUE') return 'MEETING';
      if (p === 'COMPLIANCE' || p.includes('BWOF') || p.includes('LTMP')) return 'COMPLIANCE';
      if (p.includes('DEBT') || p.includes('LEVY')) return 'DEBT';
    }
    if (message.toLowerCase().includes('insurance') || message.toLowerCase().includes('valuation')) return 'INSURANCE';
    if (message.includes('NOI') || message.includes('NOM') || message.toLowerCase().includes('notice') || message.toLowerCase().includes('minutes') || message.includes('AGM DUE')) return 'MEETING';
    if (message.toLowerCase().includes('bwof') || message.toLowerCase().includes('compliance')) return 'COMPLIANCE';
    return 'OTHER';
  };

  const getDueChip = (dueDate: string) => {
    const due = new Date(dueDate + 'T00:00:00');
    const todayMs = new Date(); todayMs.setHours(0, 0, 0, 0);
    const diffDays = Math.round((due.getTime() - todayMs.getTime()) / 86400000);
    if (diffDays < 0) return { label: `● ${Math.abs(diffDays)}d overdue`, cls: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/20 dark:text-red-400 dark:border-red-900/50' };
    if (diffDays === 0) return { label: '● Due today', cls: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/20 dark:text-red-400 dark:border-red-900/50' };
    if (diffDays <= 7) return { label: `▲ ${diffDays}d`, cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/20 dark:text-amber-400 dark:border-amber-900/50' };
    return { label: new Date(dueDate + 'T00:00:00').toLocaleDateString('en-NZ', { day: 'numeric', month: 'short' }), cls: 'bg-slate-50 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700' };
  };

  // Build per-complex property cards for the new grid view
  const nextWeek = new Date(today); nextWeek.setDate(nextWeek.getDate() + 7);
  const cardMap: Record<string, PropertyCard> = {};
  const ensureCard = (bcId: string, bcName: string) => {
    if (!cardMap[bcId]) {
      const cx = filteredComplexes.find(c => c.id === bcId);
      cardMap[bcId] = { bcId, bcName, bcNumber: cx?.bcNumber || '', bcType: cx?.type, urgencyTier: 'clear', items: [], cats: [], overdueCount: 0, weekCount: 0 };
    }
    return cardMap[bcId];
  };
  criticalAlerts.forEach(rem => {
    const card = ensureCard(rem.bcId, rem.bcName);
    const cat = getCatForAlert(rem.type, rem.message);
    card.items.push({ kind: 'alert', id: rem.id, rem, cat, dueDate: rem.dueDate });
    if (!card.cats.includes(cat)) card.cats.push(cat);
  });
  levyReminders.forEach(rem => {
    const card = ensureCard(rem.bcId, rem.bcName);
    card.items.push({ kind: 'levy', id: rem.id, rem, cat: 'DEBT', dueDate: rem.dueDate });
    if (!card.cats.includes('DEBT')) card.cats.push('DEBT');
  });
  upcomingActions.forEach(rem => {
    const card = ensureCard(rem.bcId, rem.bcName);
    const cat = getCatForAction(rem.message);
    card.items.push({ kind: 'action', id: rem.id, rem, cat, dueDate: rem.dueDate });
    if (!card.cats.includes(cat)) card.cats.push(cat);
  });
  meetingChecklistItems.forEach(ci => {
    const card = ensureCard(ci.bcId, ci.bcName);
    card.items.push({ kind: 'checklist', id: ci.key, ci, cat: 'MEETING', dueDate: ci.dueDate });
    if (!card.cats.includes('MEETING')) card.cats.push('MEETING');
  });
  filteredComplexes.forEach(c => ensureCard(c.id, c.name));
  Object.values(cardMap).forEach(card => {
    let hasOverdue = false, hasWeek = false, hasFuture = false;
    card.items.forEach(item => {
      const d = new Date(item.dueDate + 'T00:00:00');
      if (d <= today) { hasOverdue = true; card.overdueCount++; }
      else if (d <= nextWeek) { hasWeek = true; card.weekCount++; }
      else hasFuture = true;
    });
    card.urgencyTier = hasOverdue ? 'overdue' : hasWeek ? 'week' : hasFuture ? 'future' : 'clear';
  });
  const propertyCards = Object.values(cardMap).sort((a, b) => {
    const order: Record<string, number> = { overdue: 0, week: 1, future: 2, clear: 3 };
    return (order[a.urgencyTier] - order[b.urgencyTier]) || a.bcName.localeCompare(b.bcName);
  });
  const snoozedAll = [...snoozedCriticalAlerts, ...snoozedUpcomingActions, ...snoozedLevyReminders];

  const actionCatCounts: Record<DashboardCat, number> = {
    MEETING:    meetingChecklistItems.length + upcomingActions.filter(r => getCatForAction(r.message) === 'MEETING').length,
    COMPLIANCE: upcomingActions.filter(r => getCatForAction(r.message) === 'COMPLIANCE').length,
    INSURANCE:  upcomingActions.filter(r => getCatForAction(r.message) === 'INSURANCE').length,
    DEBT:       levyReminders.length,
    OTHER:      upcomingActions.filter(r => getCatForAction(r.message) === 'OTHER').length,
  };
  const alertCatCounts: Record<DashboardCat, number> = {
    MEETING:    criticalAlerts.filter(r => getCatForAlert(r.type, r.message) === 'MEETING').length,
    COMPLIANCE: criticalAlerts.filter(r => getCatForAlert(r.type, r.message) === 'COMPLIANCE').length,
    INSURANCE:  criticalAlerts.filter(r => getCatForAlert(r.type, r.message) === 'INSURANCE').length,
    DEBT:       0,
    OTHER:      criticalAlerts.filter(r => getCatForAlert(r.type, r.message) === 'OTHER').length,
  };

  // Job types are told apart by icon and word. Colour is kept for fine, due soon and overdue.
  const CAT_CONFIG: Record<DashboardCat, { label: string; icon: React.ReactNode }> = {
    MEETING:    { label: 'Meetings',        icon: <Calendar size={12} /> },
    COMPLIANCE: { label: 'Compliance',      icon: <FileCheck size={12} /> },
    INSURANCE:  { label: 'Insurance',       icon: <ShieldCheck size={12} /> },
    DEBT:       { label: 'Debt Collection', icon: <DollarSign size={12} /> },
    OTHER:      { label: 'Other',           icon: <ClipboardList size={12} /> },
  };

  const getNextDocumentStatus = (meeting: any) => {
      const mDate = new Date(meeting.date);
      const today = new Date(); today.setHours(0,0,0,0);

      if (meeting.isPastMeeting) {
          const minPref = new Date(mDate); minPref.setDate(minPref.getDate() + (meeting.minutesPrefDays || 7));
          const minDead = new Date(mDate); minDead.setDate(minDead.getDate() + (meeting.minutesDeadDays || 14));
          const isUrgent = today > minDead;
          const isWarning = today >= minPref;
          return {
              label: 'After Meeting',
              pref: toLocalISO(minPref),
              deadline: toLocalISO(minDead),
              status: isUrgent ? 'urgent' : (isWarning ? 'warning' : 'good'),
              issuedItems: [] as { label: string; date: string }[],
          };
      }

      const daysBefore = (days: number) => { const d = new Date(mDate); d.setDate(d.getDate() - days); return d; };
      const noiPref = daysBefore(meeting.noiPrefDays);
      const noiDead = daysBefore(meeting.noiDeadDays);
      const nomPref = daysBefore(meeting.nomPrefDays);
      const nomDead = daysBefore(meeting.nomDeadDays);

      const processStatus = (pref: Date, dead: Date) => {
          const isUrgent = today > pref;
          const upcomingTrigger = new Date(pref);
          upcomingTrigger.setDate(upcomingTrigger.getDate() - 7);
          const isWarning = today >= upcomingTrigger;
          return { isUrgent, isWarning, prefStr: toLocalISO(pref), deadStr: toLocalISO(dead) };
      };

      if (!meeting.noiIssued && !meeting.noiNotApplicable) {
          const s = processStatus(noiPref, noiDead);
          return {
            label: 'NOI Required',
            pref: s.prefStr,
            deadline: s.deadStr,
            status: s.isUrgent ? 'urgent' : (s.isWarning ? 'warning' : 'good'),
            issuedItems: [] as { label: string; date: string }[],
          };
      }

      if (!meeting.nomIssued) {
          const s = processStatus(nomPref, nomDead);
          return {
            label: 'NOM Required',
            pref: s.prefStr,
            deadline: s.deadStr,
            status: s.isUrgent ? 'urgent' : (s.isWarning ? 'warning' : 'good'),
            issuedItems: meeting.noiIssuedDate ? [{ label: 'NOI', date: meeting.noiIssuedDate }] : [] as { label: string; date: string }[],
          };
      }

      if (!meeting.minutesIssued) {
          const priorDue = subtractWorkingDays(mDate, 2);
          const warnDate = new Date(priorDue);
          warnDate.setDate(warnDate.getDate() - 7);
          const isUrgent = today >= priorDue;
          const isWarning = today >= warnDate;
          return {
              label: 'Prior to Meeting',
              pref: toLocalISO(priorDue),
              deadline: toLocalISO(priorDue),
              status: isUrgent ? 'urgent' : (isWarning ? 'warning' : 'good'),
              issuedItems: [
                  ...(meeting.noiIssuedDate ? [{ label: 'NOI', date: meeting.noiIssuedDate }] : []),
                  ...(meeting.nomIssuedDate ? [{ label: 'NOM', date: meeting.nomIssuedDate }] : []),
              ] as { label: string; date: string }[],
          };
      }

      return {
          label: 'Notices Sent', pref: 'Complete', deadline: 'Complete', status: 'good',
          issuedItems: [
              ...(meeting.noiIssuedDate ? [{ label: 'NOI', date: meeting.noiIssuedDate }] : []),
              ...(meeting.nomIssuedDate ? [{ label: 'NOM', date: meeting.nomIssuedDate }] : []),
          ] as { label: string; date: string }[],
      };
  };

  const handleStartAgm = async (agmDate: string, financialsNeededBy: string, notes: string) => {
    if (!agmModalReminder) return;
    const bc = complexes.find(c => c.id === agmModalReminder.bcId);
    if (!bc) return;
    const alertYear = new Date(agmModalReminder.dueDate + 'T00:00:00').getFullYear();
    const responseDue = getNoiResponseDue(bc, systemSettings, agmDate);
    const meetings = [...(bc.meetings || []), {
      id: `agm-${Date.now()}`, type: 'AGM' as const, date: agmDate, time: '', venue: '',
      ...getLastAgmDetails(bc),
      // A date that has already passed would only raise an overdue alert straight away.
      ...(responseDue >= localToday() ? { noiResponseDueDate: responseDue, noiResponseDueTime: systemSettings.meetingDateSettings?.[bc.type === 'Incorporated Society' ? 'rs' : 'bc']?.noiResponseDueTime || undefined } : {}),
    }];
    // An overdue AGM may be booked for after the next year end: accounts then prepare that year.
    const cycle = getAgmCycle({ ...bc, meetings, agmCycleYear: alertYear });
    await patchComplex(bc, {
      meetings,
      agmCycleYear: cycle ? cycle.yearEnd.getFullYear() : alertYear,
      agmCycleFinancialsNeededBy: financialsNeededBy,
      agmCycleFinancialsNotes: notes || undefined,
      agmCycleFinancialsStatus: 'not_started',
      agmCycleFinancialsConfirmedByAccounts: false,
      agmCycleFinancialsAltDate: undefined,
    });
    setAgmModalReminder(null);
    navigate(`/complexes?id=${bc.id}&tab=meetings&from=dashboard`);
  };

  /** Records an AGM that was held but never entered. */
  const handleAgmHeld = async (date: string, minutesSent: boolean) => {
    const bc = complexes.find(c => c.id === agmHeldReminder?.bcId);
    if (!bc || !agmHeldReminder || !user) return;
    const shown = new Date(date + 'T00:00:00').toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' });
    try {
      // Meetings are loaded once at login, so a colleague may have entered this AGM since.
      const live = (await getDocs(collection(db, 'complexes', bc.id, 'meetings'))).docs.map(d => ({ ...d.data(), id: d.id } as Meeting));
      const alert = getAgmCycle({ ...bc, meetings: live })?.alert;
      if (alert?.kind !== 'overdue' || toLocalISO(alert.yearEnd) !== agmHeldReminder.dueDate) {
        setAgmHeldReminder(null);
        showToast(`${bc.name}: this AGM alert has changed, so nothing was saved. Press F5 and check it again.`, 'info');
        return;
      }
    } catch { showToast('Could not check for other AGMs. Check your connection and try again.', 'error'); return; }
    try {
      await patchComplex(bc, {
        meetings: [...(bc.meetings || []), { id: `agm-${Date.now()}`, type: 'AGM', date, time: '', venue: '', recordedAfterwards: true, ...(minutesSent ? { minutesIssued: true } : {}) }],
        ...(!bc.previousAgmDate || bc.previousAgmDate < date ? { previousAgmDate: date } : {}),
      });
    } catch { return; /* patchComplex has already told the person */ }
    setAgmHeldReminder(null);
    showToast(`${bc.name}: AGM of ${shown} saved.`, 'success');
    try { await addActionComment(`agm-held-${Date.now()}`, bc.id, `AGM held on ${shown} entered afterwards. Minutes ${minutesSent ? 'already sent' : 'not sent yet'}.`, user); }
    catch { showToast('The AGM was saved, but the History entry was not.', 'error'); }
  };

  const handleLevyMarkDone = async (bcId: string, ...dueDates: string[]) => {
      const bc = complexes.find(c => c.id === bcId);
      if (!bc) return;
      const existing = bc.levyInstalmentStatuses || [];
      const updated = existing.filter(s => !dueDates.includes(s.dueDate));
      dueDates.forEach(dueDate => updated.push({ dueDate, status: 'resolved' as const, lastUpdated: localToday(), updatedBy: user?.name || '' }));
      const lastDebtCollectionDate = [bc.lastDebtCollectionDate || '', ...dueDates].sort().pop();
      await patchComplex(bc, { lastDebtCollectionDate, levyInstalmentStatuses: updated });
  };

  const handleSaveLevyLog = async () => {
      if (!levyLogTarget || !levyLogAction) return;
      const bc = complexes.find(c => c.id === levyLogTarget.bcId);
      if (!bc) return;
      const existing = bc.levyInstalmentStatuses || [];
      const statusMap: Record<string, 'contacted' | 'letter_sent' | 'resolved' | 'escalated'> = { letter_sent: 'letter_sent', phone_call: 'contacted', owner_responded: 'contacted', waived: 'resolved' };
      const newStatus = statusMap[levyLogAction] ?? 'contacted';
      const updated = existing.filter(s => s.dueDate !== levyLogTarget.dueDate);
      updated.push({ dueDate: levyLogTarget.dueDate, status: newStatus, lastUpdated: localToday(), updatedBy: user?.name || '', note: levyLogNote || undefined });
      await patchComplex(bc, { levyInstalmentStatuses: updated });
      setLevyLogTarget(null); setLevyLogAction(''); setLevyLogNote('');
  };

  const getEscalationStage = (dueDateStr: string) => {
      const due = new Date(dueDateStr + 'T00:00:00');
      const now = new Date(); now.setHours(0, 0, 0, 0);
      const days = daysBetween(due, now);
      if (days <= 14) return { label: 'Initial Notice', cls: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/30 dark:text-blue-400 dark:border-blue-900/40' };
      if (days <= 30) return { label: 'Follow Up', cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/30 dark:text-amber-400 dark:border-amber-900/40' };
      if (days <= 60) return { label: 'Final Notice', cls: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/30 dark:text-orange-400 dark:border-orange-900/40' };
      return { label: 'Legal', cls: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/30 dark:text-red-400 dark:border-red-900/40' };
  };

  const getLevyStatusChip = (bcId: string, dueDate: string) => {
      const bc = complexes.find(c => c.id === bcId);
      const inst = bc?.levyInstalmentStatuses?.find(s => s.dueDate === dueDate);
      if (!inst) return null;
      const cfg: Record<string, string> = {
          new: 'bg-slate-50 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
          contacted: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/30 dark:text-amber-400 dark:border-amber-900/40',
          letter_sent: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/30 dark:text-blue-400 dark:border-blue-900/40',
          resolved: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-400 dark:border-emerald-900/40',
          escalated: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/30 dark:text-red-400 dark:border-red-900/40',
      };
      const labels: Record<string, string> = { new: 'New', contacted: 'Contacted', letter_sent: 'Letter Sent', resolved: 'Resolved', escalated: 'Escalated' };
      return { label: labels[inst.status] ?? inst.status, cls: cfg[inst.status] ?? cfg.new };
  };

  const canTickInsurance = hasPermission('edit_complex_insurance');

  const handleInsuranceTick = async (rem: Reminder) => {
    const bc = complexes.find(c => c.id === rem.bcId);
    const stepId = rem.insurance?.stepId;
    // The next step appears under the same button, so a double click must not tick that one too.
    if (!bc || !stepId || !user || tickBusy.current.has(bc.id)) return;
    tickBusy.current.add(bc.id);
    try {
      const { allDone, changes } = setInsuranceStep(bc, systemSettings.insuranceSettings, stepId, true, user);
      await patchComplex(bc, changes);
      showToast(`${bc.name}: "${rem.insurance?.stepLabel}" ticked. To undo it, open the Insurance tab.`, 'success');
      if (allDone) setFinishBcId(bc.id);
    } catch { /* patchComplex has already told the person */ }
    setTimeout(() => tickBusy.current.delete(bc.id), 1200);
  };

  const handleFinishInsurance = async (newExpiry: string) => {
    const bc = complexes.find(c => c.id === finishBcId);
    if (!bc || !user) return;
    const { changes, log } = finishInsuranceCycle(bc, newExpiry);
    try { await patchComplex(bc, changes); } catch { return; /* patchComplex has already told the person */ }
    setFinishBcId(null);
    showToast(`${bc.name}: insurance renewed.`, 'success');
    try { await addActionComment(`ren-${Date.now()}`, bc.id, log, user); }
    catch { showToast('The new date was saved, but the History entry was not.', 'error'); }
  };

  const handleChecklistTick = async (ci: any) => {
    const meeting = complexes.find(c => c.id === ci.bcId)?.meetings?.find(m => m.id === ci.meetingId);
    if (!meeting) { navigate(`/complexes?id=${ci.bcId}&tab=meetings&from=dashboard`); return; }
    await patchMeeting(ci.bcId, meeting, { checklistProgress: { ...(meeting.checklistProgress || {}), [ci.item.id]: true }, checklistDates: { ...(meeting.checklistDates || {}), [ci.item.id]: localToday() } });
  };

  const openLevyLog = (rem: Reminder) => {
    setLevyLogTarget({ bcId: rem.bcId, dueDate: rem.dueDate, instalmentLabel: jobText(rem), bcName: rem.bcName });
    setLevyLogAction(''); setLevyLogNote('');
  };

  const checklistText = (ci: any) => `${ci.stage === 'PRIOR_TO_MEETING' ? 'Before the' : 'After the'} ${ci.meetingType}: ${ci.item.label}`;
  const itemText = (item: PropertyItem) => item.kind === 'checklist' ? checklistText(item.ci) : jobText(item.rem);
  const itemOrder = (item: PropertyItem) => item.kind === 'checklist'
    ? { rank: CHECKLIST_RANK, dueDate: item.dueDate } : { rank: jobRank(item.rem), dueDate: item.dueDate, doBy: item.rem.doBy };
  const byOrder = (a: PropertyItem, b: PropertyItem) => compareJobs(itemOrder(a), itemOrder(b));

  /** The one button that moves a job along. Without the right permission it only opens the complex. */
  const getJobAction = (item: PropertyItem): { label: string; icon?: React.ReactNode; run: () => void } => {
    if (item.kind === 'checklist') return { label: 'Tick done', icon: <CheckCircle2 size={13} />, run: () => handleChecklistTick(item.ci) };
    const { rem } = item;
    const checklistPrefix = `chk-${rem.bcId}-${rem.meetingId}-`;
    if (rem.id.startsWith(checklistPrefix)) return { label: 'Tick done', icon: <CheckCircle2 size={13} />, run: () => handleChecklistTick({ bcId: rem.bcId, meetingId: rem.meetingId, item: { id: rem.id.slice(checklistPrefix.length) } }) };
    if (rem.insurance && canTickInsurance) {
      if (rem.insurance.enterExpiry) return { label: 'Enter new expiry', icon: <ShieldCheck size={13} />, run: () => setFinishBcId(rem.bcId) };
      if (rem.insurance.stepId) return { label: 'Tick done', icon: <CheckCircle2 size={13} />, run: () => handleInsuranceTick(rem) };
    }
    if (rem.id.startsWith('agm-due-')) return { label: 'Start AGM', icon: <Play size={11} />, run: () => setAgmModalReminder(rem) };
    if (rem.type === ReminderType.LEVY) return { label: 'Log action', icon: <FileText size={13} />, run: () => openLevyLog(rem) };
    if (rem.id.startsWith('noi-task-') && hasPermission('generate_documents')) return { label: 'Make NOI', icon: <FileText size={13} />, run: () => navigate(`/document-preparation?bc=${rem.bcId}&meeting=${rem.meetingId}`) };
    return { label: rem.id.startsWith('fye-missing-') ? 'Enter year end' : 'Open', icon: <ExternalLink size={12} />, run: () => navigate(jobLink(rem)) };
  };

  /** Only for a year that has ended: a coming AGM can't have been held yet. */
  const canMarkHeld = (item: PropertyItem) => item.kind !== 'checklist' && item.rem.id.startsWith('agm-due-') && item.rem.dueDate < localToday() && hasPermission('create_edit_meetings');

  // The to-do list. A complex that needs an AGM is listed there as well, so other work never hides it.
  const inCategory = (i: PropertyItem) => dashCatFilter === 'all' || i.cat === dashCatFilter;
  const isAgmItem = (i: PropertyItem) => i.kind !== 'checklist' && /^(agm-due|fye-missing)-/.test(i.rem.id);
  type TodoRow = { card: PropertyCard; next: PropertyItem; more: number };
  const todoRows = (wanted: (i: PropertyItem) => boolean): TodoRow[] => propertyCards
    .map(card => {
      const jobs = card.items.filter(i => inCategory(i) && wanted(i)).sort(byOrder);
      return { card, next: jobs[0], more: jobs.length - 1 };
    })
    .filter(r => r.next)
    .sort((a, b) => byOrder(a.next, b.next) || a.card.bcName.localeCompare(b.card.bcName));
  const workRows = todoRows(i => !isAgmItem(i) && jobTiming(itemOrder(i)) !== 'later');
  const todoGroups: { key: string; label: string; hint: string; tone: string; rows: TodoRow[] }[] = [
    { key: 'first', label: 'Do first', hint: 'overdue or due today', tone: 'bg-red-500', rows: workRows.filter(r => jobTiming(itemOrder(r.next)) === 'now') },
    { key: 'week', label: 'This week', hint: 'due in the next 7 days', tone: 'bg-amber-500', rows: workRows.filter(r => jobTiming(itemOrder(r.next)) === 'week') },
    { key: 'agm', label: 'AGMs to schedule', hint: 'no AGM booked for the financial year', tone: 'bg-blue-500', rows: todoRows(isAgmItem) },
  ];
  const todoIds = [...new Set(todoGroups.flatMap(g => g.rows.map(r => r.card.bcId)))];

  if (loading) return (
    <div className="space-y-6 animate-pulse">
      <div className="h-8 bg-slate-200 dark:bg-slate-800 rounded-lg w-56" />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[...Array(4)].map((_, i) => <div key={i} className="h-24 bg-slate-200 dark:bg-slate-800 rounded-xl" />)}
      </div>
      <div className="h-96 bg-slate-200 dark:bg-slate-800 rounded-xl" />
      <div className="h-64 bg-slate-200 dark:bg-slate-800 rounded-xl" />
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 dark:text-white transition-colors">Dashboard</h1>
          <p className="text-slate-500 dark:text-slate-400">Your to-do list, most urgent first</p>
        </div>
        
        <div className="flex items-center gap-4">
            <div className="flex items-center gap-2 bg-white dark:bg-slate-900 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 shadow-sm transition-colors">
                <Filter size={16} className="text-slate-500 dark:text-slate-400" />
                <span className="text-sm text-slate-500 dark:text-slate-400 font-medium">Filter by Manager:</span>
                <select 
                    className="text-sm bg-transparent border-none focus:ring-0 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer outline-none"
                    value={selectedManager}
                    onChange={(e) => setSelectedManager(e.target.value)}
                >
                    <option value="all">All Managers</option>
                    {managers.map(m => (
                        <option key={m.id} value={m.name}>{m.name}</option>
                    ))}
                </select>
            </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 md:gap-4">
        {[
          { label: 'Upcoming Actions', val: upcomingActions.length + meetingChecklistItems.length + levyReminders.length, icon: <ClipboardList />, color: 'pink', onClick: () => upcomingActionsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) },
          { label: 'Critical Alerts', val: criticalAlerts.length, icon: <AlertTriangle />, color: 'amber', onClick: () => criticalAlertsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) },
          { label: 'AGMs Remaining This Year', val: agmsRemainingThisYear, icon: <Calendar />, color: 'blue', onClick: () => setShowAgmRemainingModal(true) }
        ].map((stat, i) => (
          <div key={i} onClick={stat.onClick} className="cursor-pointer hover:shadow-md bg-white dark:bg-slate-900 p-3 md:px-5 md:py-4 rounded-xl shadow-sm border border-slate-100 dark:border-slate-800 transition-all text-left group">
            <div className="flex items-center gap-4">
              <div className={`hidden md:block p-2.5 rounded-lg ${
                stat.color === 'pink' ? 'bg-pink-50 text-pink-700 dark:text-pink-400 dark:bg-pink-900/20' :
                stat.color === 'emerald' ? 'bg-emerald-50 text-emerald-700 dark:text-emerald-400 dark:bg-emerald-900/20' :
                stat.color === 'blue' ? 'bg-blue-50 text-blue-700 dark:text-blue-400 dark:bg-blue-900/20' :
                'bg-amber-50 text-amber-700 dark:text-amber-400 dark:bg-amber-900/20'
              }`}>
                {stat.icon}
              </div>
              <div className="flex-1">
                <p className="text-xs md:text-sm text-slate-500 dark:text-slate-400">{stat.label}</p>
                <p className="text-2xl font-bold text-slate-800 dark:text-white">{stat.val}</p>
              </div>
              <ChevronRight size={18} className="hidden md:block text-slate-200 dark:text-slate-700 group-hover:text-pink-500 group-hover:translate-x-0.5 transition-all" />
            </div>
            {(i === 0 || i === 1) && (() => {
              const counts = i === 0 ? actionCatCounts : alertCatCounts;
              const nonZero = ALL_CATS.filter(cat => counts[cat] > 0);
              if (nonZero.length === 0) return null;
              return (
                <div className="hidden md:flex mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex-wrap gap-1.5">
                  {nonZero.map(cat => (
                    <span key={cat} className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                      {CAT_CONFIG[cat].icon}
                      {counts[cat]} {CAT_CONFIG[cat].label}
                    </span>
                  ))}
                </div>
              );
            })()}
            {i === 2 && (
              <div className="hidden md:flex mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/20 px-2.5 py-1 rounded-full">
                  <CheckCircle2 size={11} />
                  {groupA.length} scheduled
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 px-2.5 py-1 rounded-full">
                  <Clock size={11} />
                  {groupB.length} to schedule
                </span>
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="space-y-6">

        {/* Financials Ready green banner */}
        {financialsReadyAlerts.length > 0 && (
          <div className="bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/40 rounded-xl overflow-hidden shadow-sm">
            <div className="px-4 py-2 border-b border-emerald-100 dark:border-emerald-900/30 flex items-center gap-2">
              <CheckCircle2 size={13} className="text-emerald-700 dark:text-emerald-400" />
              <span className="text-[12px] font-bold text-emerald-700 dark:text-emerald-400">Financials Ready</span>
            </div>
            <div className="divide-y divide-emerald-100 dark:divide-emerald-900/20">
              {financialsReadyAlerts.map(alert => (
                <div key={alert.id} className="flex items-start gap-3 px-4 py-2.5 hover:bg-emerald-100/40 dark:hover:bg-emerald-900/20 cursor-pointer transition-colors" onClick={() => navigate(`/complexes?id=${alert.bcId}&tab=meetings&from=dashboard`)}>
                  <div className="flex-1 min-w-0">
                    <div className="text-[12px] text-emerald-700 dark:text-emerald-300 leading-snug">{alert.message}</div>
                  </div>
                  <button className="shrink-0 text-[12px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-900/30 border border-emerald-200 dark:border-emerald-900/50 px-2 py-0.5 rounded hover:bg-emerald-200 dark:hover:bg-emerald-900/60 transition-colors" onClick={e => { e.stopPropagation(); navigate(`/complexes?id=${alert.bcId}&tab=meetings&from=dashboard`); }}>
                    Go to Meetings →
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ── Cards + Meetings side by side ── */}
        <div className="flex flex-col lg:flex-row gap-4 items-start">
        <div className="flex-1 min-w-0 w-full"
          ref={(el) => {
            (upcomingActionsRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
            (criticalAlertsRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
          }}
        >
          {/* Urgency tabs */}
          <div className="flex flex-col gap-3 mb-4">
            <div className="flex items-center flex-wrap gap-2">
              <div className="flex bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-1 gap-0.5 shadow-sm">
                {([
                  { key: 'todo'    as const, label: 'To do',            count: todoIds.length,        chipCls: 'bg-red-50 text-red-700 dark:bg-red-950/20 dark:text-red-400' },
                  { key: 'all'     as const, label: 'All Complexes',   count: propertyCards.length,  chipCls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400' },
                  { key: 'snoozed' as const, label: 'Snoozed',          count: snoozedAll.length,     chipCls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400' },
                ]).map(tab => (
                  <button key={tab.key}
                    onClick={() => { setDashUrgencyTab(tab.key); setSelectedBcId(null); }}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition-colors ${
                      dashUrgencyTab === tab.key ? 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-white font-semibold' : 'text-slate-500 dark:text-slate-400 hover:text-slate-600 dark:hover:text-slate-300'
                    }`}
                  >
                    {tab.label}
                    {tab.count > 0 && <span className={`text-[12px] font-bold px-1.5 py-0.5 rounded-full ${tab.chipCls}`}>{tab.count}</span>}
                  </button>
                ))}
              </div>
            </div>
            {dashUrgencyTab !== 'snoozed' && (
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[12px] font-bold text-slate-500 dark:text-slate-400">Filter:</span>
                {([
                  ['all',        'All types'],
                  ['MEETING',    'Meetings'],
                  ['INSURANCE',  'Insurance'],
                  ['COMPLIANCE', 'Compliance'],
                  ['DEBT',       'Debt'],
                  ['OTHER',      'Other'],
                ] as [string, string][]).map(([cat, label]) => (
                  <button key={cat}
                    onClick={() => { setDashCatFilter(cat as 'all' | DashboardCat); setSelectedBcId(null); }}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[12px] font-medium transition-colors ${
                      dashCatFilter === cat
                        ? 'bg-pink-50 border-pink-200 text-pink-700 dark:bg-pink-950/20 dark:border-pink-900/40 dark:text-pink-400'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:border-pink-300'
                    }`}
                  >
                    {cat !== 'all' && CAT_CONFIG[cat as DashboardCat].icon}
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Snoozed view */}
          {dashUrgencyTab === 'snoozed' && (
            <div className="space-y-2">
              {snoozedAll.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-800 p-10 text-center flex flex-col items-center gap-2 shadow-sm">
                  <CheckCircle2 size={28} className="text-emerald-700 dark:text-emerald-400 opacity-60" />
                  <p className="text-sm text-slate-500 dark:text-slate-400">No snoozed items.</p>
                </div>
              ) : snoozedAll.map(rem => {
                const snooze = snoozedAlerts.find(s => isSnoozeActive(s) && (s.reminderId === rem.id || s.reminderId === rem.legacyId));
                return (
                  <div key={rem.id} className="flex items-center gap-3 px-4 py-2.5 bg-white dark:bg-slate-900 rounded-lg border border-slate-100 dark:border-slate-800 shadow-sm">
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-bold text-slate-600 dark:text-slate-300 truncate">{rem.bcName}</p>
                      <p className="text-[12px] text-slate-500 dark:text-slate-400 truncate mt-0.5">{rem.message}</p>
                      {snooze && <p className="text-[12px] text-amber-700 dark:text-amber-400 flex items-center gap-1 mt-0.5"><BellOff size={9} /> Resumes {new Date(snooze.snoozedUntil).toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short' })}</p>}
                    </div>
                    <button onClick={() => unsnoozeAlert(snooze?.reminderId || rem.id)} className="text-[12px] px-2 py-1 bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-slate-500 dark:text-slate-400 hover:text-red-500 hover:border-red-200 transition-colors">Unsnooze</button>
                  </div>
                );
              })}
            </div>
          )}

          {/* To-do list */}
          {dashUrgencyTab === 'todo' && (todoIds.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-800 p-10 text-center flex flex-col items-center gap-2 shadow-sm">
              <CheckCircle2 size={28} className="text-emerald-700 dark:text-emerald-400 opacity-60" />
              <p className="text-sm text-slate-500 dark:text-slate-400">Nothing due this week.</p>
            </div>
          ) : (
            <div className="space-y-5">
              {todoGroups.filter(g => g.rows.length > 0).map(group => {
                const showAll = openGroups.has(group.key) || group.rows.length <= TODO_ROWS + 2;
                return (
                  <section key={group.key} aria-label={group.label} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-800 shadow-sm overflow-hidden">
                    <div className="flex items-center gap-2 px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40">
                      <span className={`w-2 h-2 rounded-full flex-shrink-0 ${group.tone}`} />
                      <h2 className="text-sm font-bold text-slate-800 dark:text-white">{group.label}</h2>
                      <span className="text-xs text-slate-500 dark:text-slate-400">{group.rows.length} complex{group.rows.length !== 1 ? 'es' : ''}<span className="hidden sm:inline">, {group.hint}</span></span>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {(showAll ? group.rows : group.rows.slice(0, TODO_ROWS)).map(({ card, next, more }) => {
                        const chip = getDueChip(next.dueDate);
                        const action = getJobAction(next);
                        return (
                          <div key={card.bcId} onClick={() => setSelectedBcId(card.bcId)} className="flex items-center gap-3 px-4 py-2.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                            <span className="hidden sm:flex w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 items-center justify-center flex-shrink-0" title={CAT_CONFIG[next.cat].label}>{CAT_CONFIG[next.cat].icon}</span>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <button onClick={e => { e.stopPropagation(); setSelectedBcId(card.bcId); }} className="text-sm font-semibold text-slate-800 dark:text-white text-left hover:underline">{card.bcName}</button>
                                {!(next.kind !== 'checklist' && next.rem.id.startsWith('fye-missing-')) && <span className={`text-[12px] font-bold px-1.5 rounded border whitespace-nowrap ${chip.cls}`}>{chip.label}</span>}
                                {more > 0 && <span className="text-[12px] text-slate-500 dark:text-slate-400 whitespace-nowrap">+{more} more</span>}
                              </div>
                              <p className="text-[13px] leading-snug text-slate-600 dark:text-slate-300 mt-0.5">{itemText(next)}</p>
                            </div>
                            <div className="flex flex-col sm:flex-row gap-1.5 flex-shrink-0">
                            {canMarkHeld(next) && <button onClick={e => { e.stopPropagation(); setAgmHeldReminder((next as any).rem); }} aria-label={`Already held: ${card.bcName}`} className="order-2 sm:order-none text-xs font-bold px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap">Already held</button>}
                            <button onClick={e => { e.stopPropagation(); action.run(); }} aria-label={`${action.label}: ${card.bcName}`} className="flex items-center justify-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg border border-pink-200 dark:border-pink-900/50 bg-pink-50 dark:bg-pink-900/20 text-pink-700 dark:text-pink-400 hover:bg-pink-100 dark:hover:bg-pink-900/40 transition-colors whitespace-nowrap">{action.icon}{action.label}</button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    {group.rows.length > TODO_ROWS + 2 && (
                      <button onClick={() => setOpenGroups(prev => { const n = new Set(prev); if (!n.delete(group.key)) n.add(group.key); return n; })} className="w-full py-2.5 text-xs font-bold text-pink-700 dark:text-pink-400 border-t border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                        {showAll ? 'Show fewer' : `Show all ${group.rows.length}`}
                      </button>
                    )}
                  </section>
                );
              })}
            </div>
          ))}

          {/* Every complex, as cards */}
          {dashUrgencyTab === 'all' && (() => {
            const filteredCards = propertyCards.filter(card => dashCatFilter === 'all' || card.cats.includes(dashCatFilter));

            const renderSection = (tier: 'overdue' | 'week' | 'future' | 'clear', sectionLabel: string) => {
              const cards = filteredCards.filter(c => c.urgencyTier === tier);
              if (cards.length === 0) return null;
              const borderColor = tier === 'overdue' ? '#EF4444' : tier === 'week' ? '#D97706' : tier === 'future' ? '#3B82F6' : '#10B981';
              return (
                <div key={tier} className="space-y-2">
                  <div className="flex items-center gap-3">
                    <span className="text-[12px] font-bold text-slate-500 dark:text-slate-400">{sectionLabel}</span>
                    <div className="flex-1 h-px bg-slate-100 dark:bg-slate-800" />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {cards.map(card => {
                      const isSelected = selectedBcId === card.bcId;
                      return (
                        <div key={card.bcId}
                          onClick={() => setSelectedBcId(isSelected ? null : card.bcId)}
                          className={`bg-white dark:bg-slate-900 rounded-xl border shadow-sm cursor-pointer transition-all hover:shadow-md ${
                            isSelected ? 'border-pink-400 dark:border-pink-600 ring-2 ring-pink-200 dark:ring-pink-900/40' : 'border-slate-100 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-600'
                          }`}
                          style={{ borderLeft: `3px solid ${borderColor}` }}
                        >
                          <div className="p-3">
                            <div className="flex items-start justify-between gap-2 mb-2">
                              <div className="font-semibold text-slate-800 dark:text-white text-sm leading-snug">{card.bcName}</div>
                              <span className={`text-[12px] font-bold px-1.5 py-0.5 rounded border flex-shrink-0 ${
                                card.bcType === 'Incorporated Society'
                                  ? 'bg-pink-50 text-pink-700 border-pink-100 dark:bg-pink-950/20 dark:text-pink-400 dark:border-pink-900/30'
                                  : 'bg-blue-50 text-blue-700 border-blue-100 dark:bg-blue-950/20 dark:text-blue-400 dark:border-blue-900/30'
                              }`}>{card.bcType === 'Incorporated Society' ? 'IS' : 'BC'}</span>
                            </div>
                            <div className="flex items-center gap-x-2 gap-y-1 flex-wrap">
                              {tier !== 'clear' ? (<>
                                {card.overdueCount > 0 && <div className="flex items-center gap-1 text-xs"><span className="w-1.5 h-1.5 rounded-full bg-red-500 flex-shrink-0" /><span className="font-semibold text-red-600 dark:text-red-400">{card.overdueCount}</span><span className="text-slate-500 dark:text-slate-400 ml-0.5">overdue</span></div>}
                                {card.weekCount > 0  && <div className="flex items-center gap-1 text-xs"><span className="w-1.5 h-1.5 rounded-full bg-amber-400 flex-shrink-0" /><span className="font-semibold text-amber-700 dark:text-amber-400">{card.weekCount}</span><span className="text-slate-500 dark:text-slate-400 ml-0.5">this week</span></div>}
                                {card.items.length - card.overdueCount - card.weekCount > 0 && <div className="flex items-center gap-1 text-xs"><span className="w-1.5 h-1.5 rounded-full bg-slate-300 dark:bg-slate-600 flex-shrink-0" /><span className="font-semibold text-slate-500 dark:text-slate-400">{card.items.length - card.overdueCount - card.weekCount}</span><span className="text-slate-500 dark:text-slate-400 ml-0.5">upcoming</span></div>}
                              </>) : (
                                <div className="flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400"><CheckCircle2 size={11} /><span className="font-medium">All clear</span></div>
                              )}
                              {tier !== 'clear' && card.cats.length > 0 && <span className="w-px h-3 bg-slate-200 dark:bg-slate-700 flex-shrink-0" />}
                              {card.cats.map(cat => (
                                <span key={cat} className="flex items-center gap-1 text-[12px] text-slate-500 dark:text-slate-400">
                                  {CAT_CONFIG[cat].icon}
                                  {CAT_CONFIG[cat].label}
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            };

            if (filteredCards.length === 0) return (
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-800 p-10 text-center flex flex-col items-center gap-2 shadow-sm">
                <CheckCircle2 size={28} className="text-emerald-700 dark:text-emerald-400 opacity-60" />
                <p className="text-sm text-slate-500 dark:text-slate-400">No matching items.</p>
              </div>
            );

            return (
              <div className="space-y-5">
                {renderSection('overdue', '● Overdue')}
                {renderSection('week',    '▲ Due This Week')}
                {renderSection('future',  '◆ Upcoming')}
                {renderSection('clear',   '✓ All Clear')}
              </div>
            );
          })()}

        </div>

        {/* Meetings Sidebar */}
        <div className="w-full lg:w-72 xl:w-80 flex-shrink-0 bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-slate-100 dark:border-slate-800 lg:sticky top-4 flex flex-col overflow-hidden" style={{ maxHeight: 'calc(100vh - 120px)' }}>
          <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2 flex-shrink-0">
            <Clock className="text-pink-600 dark:text-pink-400 flex-shrink-0" size={16} />
            <div className="flex-1 min-w-0">
              <div className="text-sm font-bold text-slate-800 dark:text-white">Meetings</div>
              <div className="flex items-center gap-1 flex-wrap">
              <div className="text-[12px] text-slate-500 dark:text-slate-400">Upcoming & pending minutes</div>
              {upcomingMeetings.filter(m => ['urgent','warning'].includes(getNextDocumentStatus(m).status)).length > 0 && (
                <span className="text-[12px] font-bold bg-amber-50 dark:bg-amber-950/20 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-900/40 px-1.5 py-0.5 rounded-full">
                  {upcomingMeetings.filter(m => ['urgent','warning'].includes(getNextDocumentStatus(m).status)).length} need docs
                </span>
              )}
            </div>
            </div>
            <button onClick={() => navigate('/calendar')} className="text-[12px] text-pink-600 dark:text-pink-400 font-bold hover:underline flex-shrink-0">View all</button>
          </div>
          <div className="overflow-y-auto flex-1 custom-scrollbar divide-y divide-slate-100 dark:divide-slate-800">
            {upcomingMeetings.length === 0 ? (
              <div className="text-center text-slate-500 dark:text-slate-400 py-10 flex flex-col items-center gap-2">
                <Calendar size={28} className="opacity-50" />
                <span className="text-xs">No upcoming meetings or pending minutes.</span>
              </div>
            ) : (
              [...upcomingMeetings].sort((a, b) => {
                const ord: Record<string,number> = { urgent: 0, warning: 1 };
                return (ord[getNextDocumentStatus(a).status] ?? 2) - (ord[getNextDocumentStatus(b).status] ?? 2);
              }).map((m) => {
                const docStatus = getNextDocumentStatus(m);
                const isNoticeSent = docStatus.label === 'Notices Sent';
                const statusChipCls = docStatus.status === 'urgent'
                  ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/20 dark:text-red-400 dark:border-red-900/40'
                  : docStatus.status === 'warning'
                  ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/20 dark:text-amber-400 dark:border-amber-900/40'
                  : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/20 dark:text-emerald-400 dark:border-emerald-900/40';
                return (
                  <div key={`${m.bcId}-${m.id}`}
                    className="px-4 py-2.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors group"
                    onClick={() => navigate(`/complexes?id=${m.bcId}&tab=meetings&from=dashboard`)}>
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-slate-700 dark:text-slate-200 text-xs">{m.bcNumber}</span>
                        <ExternalLink size={10} className="opacity-0 group-hover:opacity-100 transition-opacity text-pink-600 dark:text-pink-400" />
                      </div>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        {m.isPastMeeting && <span className="text-[12px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 px-1.5 py-0.5 rounded font-bold">Past</span>}
                        <span className="text-[12px] bg-pink-50 dark:bg-pink-900/20 text-pink-700 dark:text-pink-400 px-1.5 py-0.5 rounded font-bold">{m.type}</span>
                      </div>
                    </div>
                    <p className="text-[12px] text-slate-500 dark:text-slate-400 truncate mb-1.5">{m.bcName}</p>
                    <div className="flex items-center gap-1.5 text-[12px] text-slate-500 dark:text-slate-400 mb-1.5">
                      <Calendar size={10} className="flex-shrink-0" />
                      <span>{m.isPastMeeting ? 'Mtg: ' : ''}{new Date(m.date).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short' })}{!m.isPastMeeting && m.time ? ` · ${m.time}` : ''}</span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {docStatus.issuedItems && docStatus.issuedItems.map((item: { label: string; date: string }) => (
                        <span key={item.label} className="text-[12px] font-bold px-1.5 py-0.5 rounded-full border bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/20 dark:text-emerald-400 dark:border-emerald-900/40">
                          ✓ {item.label}{item.date ? ` ${new Date(item.date).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short' })}` : ''}
                        </span>
                      ))}
                      <span className={`text-[12px] font-bold px-1.5 py-0.5 rounded-full border ${statusChipCls}`}>
                        {isNoticeSent ? 'Notices complete' : docStatus.label}
                        {!isNoticeSent && docStatus.deadline && docStatus.deadline !== 'Complete' ? ` · ${new Date(docStatus.deadline).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short' })}` : ''}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        </div>{/* end flex cards+meetings */}
      </div>

      {/* Property Task Drawer */}
      {selectedBcId && (() => {
        const card = propertyCards.find(c => c.bcId === selectedBcId);
        if (!card) return null;
        const items = [...card.items].sort(byOrder);
        const overdueItems = items.filter(i => new Date(i.dueDate + 'T00:00:00') < today);
        const upcomingItems = items.filter(i => new Date(i.dueDate + 'T00:00:00') >= today);
        const allSnoozeableRems = card.items
          .filter(i => i.kind === 'alert' || i.kind === 'action')
          .map(i => (i as any).rem as Reminder);
        const nextTodoId = todoIds.find(id => id !== selectedBcId);
        const nextCard = propertyCards.find(c =>
          c.bcId !== selectedBcId &&
          c.items.length > 0 &&
          (dashUrgencyTab === 'todo' ? c.bcId === nextTodoId : dashCatFilter === 'all' || c.cats.includes(dashCatFilter))
        );
        const renderDrawerItem = (item: PropertyItem) => {
          const chip = getDueChip(item.dueDate);
          const action = getJobAction(item);
          const actionButton = action.label !== 'Open' && (
            <div className="flex flex-col gap-1 shrink-0">
            <button onClick={e => { e.stopPropagation(); action.run(); }} className="shrink-0 flex items-center gap-1 text-[12px] font-bold px-2 py-1 rounded bg-pink-600 text-white hover:bg-pink-700 transition-colors">{action.icon}{action.label}</button>
            {canMarkHeld(item) && <button onClick={e => { e.stopPropagation(); setAgmHeldReminder((item as any).rem); }} className="text-[12px] font-bold px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">Already held</button>}
            </div>
          );
          if (item.kind === 'alert') {
            return (
              <div key={item.id} className="flex items-start gap-2 px-4 py-2.5 border-l-2 border-red-400 dark:border-red-600 hover:bg-red-50/40 dark:hover:bg-red-950/10 cursor-pointer group transition-colors"
                onClick={() => item.rem.type === ReminderType.AGM_DUE ? setAgmModalReminder(item.rem) : navigate(jobLink(item.rem))}>
                <div className="flex-1 min-w-0">
                  <div className="text-[12px] text-slate-600 dark:text-slate-300 line-clamp-3 leading-snug">{item.rem.message}</div>
                  <span className={`inline-block text-[12px] font-bold px-1.5 py-0.5 rounded border mt-1 ${chip.cls}`}>{chip.label}</span>
                </div>
                {actionButton}
                <div className="flex gap-0.5 shrink-0 items-center">
                  <button onClick={e => { e.stopPropagation(); setSnoozeTarget(item.rem); setSnoozeGroupItems([item.rem]); }} className="p-1 rounded text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20" title="Snooze"><BellOff size={12} /></button>
                  <button onClick={e => { e.stopPropagation(); setSelectedReminder(item.rem); }} className="p-1 rounded text-slate-500 dark:text-slate-400 hover:text-pink-500 hover:bg-pink-50 dark:hover:bg-pink-900/20" title="Audit Trail"><MessageCircle size={12} /></button>
                  <ExternalLink size={12} className="text-pink-600 dark:text-pink-400 ml-0.5" />
                </div>
              </div>
            );
          }
          if (item.kind === 'levy') {
            const levyStatusChip = getLevyStatusChip(item.rem.bcId, item.rem.dueDate);
            const escStage = getEscalationStage(item.rem.dueDate);
            const cleanLabel = jobText(item.rem);
            return (
              <div key={item.id} className="px-4 py-3 border-l-2 border-amber-400 dark:border-amber-500 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                <div className="flex items-start gap-2 cursor-pointer" onClick={() => navigate(jobLink(item.rem))}>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">{item.rem.bcName}</div>
                    <div className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">{cleanLabel}</div>
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      <span className={`inline-block text-[12px] font-bold px-1.5 py-0.5 rounded border ${chip.cls}`}>{chip.label}</span>
                      <span className={`inline-block text-[12px] font-bold px-1.5 py-0.5 rounded border ${escStage.cls}`}>{escStage.label}</span>
                      {levyStatusChip && <span className={`inline-block text-[12px] font-bold px-1.5 py-0.5 rounded border ${levyStatusChip.cls}`}>{levyStatusChip.label}</span>}
                    </div>
                  </div>
                  <ExternalLink size={12} className="text-pink-600 dark:text-pink-400 mt-0.5 shrink-0" />
                </div>
                <div className="flex gap-1.5 mt-2.5">
                  <button onClick={e => { e.stopPropagation(); setSnoozeTarget(item.rem); setSnoozeGroupItems([item.rem]); }} className="flex items-center gap-1 px-2 py-1 rounded-lg text-[12px] font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 hover:bg-amber-100 dark:hover:bg-amber-900/40 border border-amber-200 dark:border-amber-800/40 transition-colors"><BellOff size={10} /> Snooze</button>
                  <button onClick={e => { e.stopPropagation(); openLevyLog(item.rem); }} className="flex items-center gap-1 px-2 py-1 rounded-lg text-[12px] font-bold text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/20 hover:bg-blue-100 dark:hover:bg-blue-900/40 border border-blue-200 dark:border-blue-800/40 transition-colors"><FileText size={10} /> Log Action</button>
                  <button onClick={e => { e.stopPropagation(); handleLevyMarkDone(item.rem.bcId, item.rem.dueDate); }} className="flex items-center gap-1 px-2 py-1 rounded-lg text-[12px] font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/20 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 border border-emerald-200 dark:border-emerald-800/40 transition-colors"><CheckCircle2 size={10} /> Resolve</button>
                </div>
              </div>
            );
          }
          if (item.kind === 'action') {
            const isAgmDue = item.rem.message.startsWith('AGM DUE:');
            return (
              <div key={item.id} className="flex items-start gap-2 px-4 py-2.5 border-l-2 border-amber-400 dark:border-amber-500 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer group transition-colors"
                onClick={() => isAgmDue ? setAgmModalReminder(item.rem) : navigate(jobLink(item.rem))}>
                <div className="flex-1 min-w-0">
                  <div className="text-[12px] text-slate-500 dark:text-slate-400 line-clamp-3 leading-snug">{item.rem.message}</div>
                  <span className={`inline-block text-[12px] font-bold px-1.5 py-0.5 rounded border mt-1 ${chip.cls}`}>{chip.label}</span>
                </div>
                {actionButton}
                <div className="flex gap-0.5 shrink-0 items-center">
                  <button onClick={e => { e.stopPropagation(); setSnoozeTarget(item.rem); setSnoozeGroupItems([item.rem]); }} className="p-1 rounded text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20" title="Snooze"><BellOff size={12} /></button>
                  <button onClick={e => { e.stopPropagation(); setSelectedReminder(item.rem); }} className="p-1 rounded text-slate-500 dark:text-slate-400 hover:text-pink-500 hover:bg-pink-50 dark:hover:bg-pink-900/20" title="Log Details"><MessageCircle size={12} /></button>
                  <ExternalLink size={12} className="text-pink-600 dark:text-pink-400 ml-0.5" />
                </div>
              </div>
            );
          }
          // checklist
          return (
            <div key={item.id} className="flex items-start gap-2 px-4 py-2.5 border-l-2 border-amber-400 dark:border-amber-500 hover:bg-slate-50 dark:hover:bg-slate-800/50 group transition-colors">
              <button onClick={e => { e.stopPropagation(); handleChecklistTick(item.ci); }} aria-label={`Mark done: ${item.ci.item.label}`} className="mt-0.5 shrink-0 w-4 h-4 rounded border-2 border-amber-400 dark:border-amber-500 hover:bg-amber-50 dark:hover:bg-amber-900/30 flex items-center justify-center transition-colors" title="Mark done" />
              <div className="flex-1 min-w-0 cursor-pointer" onClick={() => navigate(`/complexes?id=${item.ci.bcId}&tab=meetings&from=dashboard`)}>
                <div className="text-[12px] text-slate-500 dark:text-slate-400 line-clamp-3 leading-snug">{itemText(item)}</div>
                <span className={`inline-block text-[12px] font-bold px-1.5 py-0.5 rounded border mt-1 ${chip.cls}`}>{chip.label}</span>
              </div>
              <ExternalLink size={12} className="opacity-0 group-hover:opacity-100 transition-opacity text-pink-600 dark:text-pink-400 shrink-0 mt-1 cursor-pointer" onClick={() => navigate(`/complexes?id=${item.ci.bcId}&tab=meetings&from=dashboard`)} />
            </div>
          );
        };
        return (
          <div className="fixed inset-0 !mt-0 z-40 flex justify-end" onClick={() => setSelectedBcId(null)}>
            <div className="fixed inset-0 !mt-0 bg-black/30 backdrop-blur-sm" />
            <div className="relative z-10 w-full max-w-sm bg-white dark:bg-slate-900 shadow-2xl flex flex-col overflow-hidden border-l border-slate-200 dark:border-slate-700" onClick={e => e.stopPropagation()}>
              {/* Drawer header */}
              <div className="flex items-start gap-3 px-4 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className={`text-[12px] font-bold px-1.5 py-0.5 rounded border ${
                      card.bcType === 'Incorporated Society'
                        ? 'bg-pink-50 text-pink-700 border-pink-100 dark:bg-pink-950/20 dark:text-pink-400 dark:border-pink-900/30'
                        : 'bg-blue-50 text-blue-700 border-blue-100 dark:bg-blue-950/20 dark:text-blue-400 dark:border-blue-900/30'
                    }`}>{card.bcType === 'Incorporated Society' ? 'IS' : 'BC'}</span>
                    {card.bcNumber && <span className="text-[12px] text-slate-500 dark:text-slate-400">{card.bcNumber}</span>}
                  </div>
                  <div className="font-bold text-slate-800 dark:text-white text-sm leading-tight">{card.bcName}</div>
                  <div className="text-[12px] text-slate-500 dark:text-slate-400 mt-1">{card.items.length} task{card.items.length !== 1 ? 's' : ''}{card.overdueCount > 0 ? ` · ${card.overdueCount} overdue` : ''}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {card.items.filter(i => i.kind === 'levy').length > 1 && (
                    <button
                      onClick={async () => {
                        if (!await confirm({ title: 'Resolve all overdue levies?', message: `This marks all ${card.items.filter(i => i.kind === 'levy').length} overdue levy instalments for ${card.bcName} as resolved.`, confirmLabel: 'Resolve all' })) return;
                        handleLevyMarkDone(card.bcId, ...card.items.filter(i => i.kind === 'levy').map(i => (i as any).rem.dueDate));
                      }}
                      className="flex items-center gap-1 text-[12px] font-bold px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors"
                    ><CheckCircle2 size={11} /> Resolve all</button>
                  )}
                  {allSnoozeableRems.length > 0 && (
                    <button
                      onClick={() => { setSnoozeGroupItems(allSnoozeableRems); setSnoozeTarget(allSnoozeableRems[0]); }}
                      className="flex items-center gap-1 text-[12px] font-bold px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-900/50 hover:bg-amber-100 dark:hover:bg-amber-900/40 transition-colors"
                    ><BellOff size={11} /> Snooze all</button>
                  )}
                  <button onClick={() => { setSelectedBcId(null); navigate(`/complexes?id=${card.bcId}&from=dashboard`); }} className="flex items-center gap-1 text-[12px] font-bold px-2 py-1 rounded-lg bg-pink-50 dark:bg-pink-900/20 text-pink-700 dark:text-pink-400 border border-pink-200 dark:border-pink-900/50 hover:bg-pink-100 dark:hover:bg-pink-900/40 transition-colors"><ExternalLink size={11} /> Open</button>
                  <button onClick={() => setSelectedBcId(null)} className="p-1 rounded text-slate-500 dark:text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"><X size={16} /></button>
                </div>
              </div>
              {/* Drawer body */}
              <div className="flex-1 overflow-y-auto">
                {card.items.length === 0 ? (
                  <div className="flex flex-col items-center gap-3 py-12 text-slate-500 dark:text-slate-400">
                    <CheckCircle2 size={24} className="text-emerald-700 dark:text-emerald-400 opacity-60" />
                    <p className="text-sm">No outstanding tasks</p>
                    {nextCard && (
                      <button
                        onClick={() => setSelectedBcId(nextCard.bcId)}
                        className="flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg bg-pink-50 dark:bg-pink-900/20 text-pink-700 dark:text-pink-400 border border-pink-200 dark:border-pink-900/50 hover:bg-pink-100 dark:hover:bg-pink-900/40 transition-colors"
                      >
                        Next: {nextCard.bcName} <ChevronRight size={12} />
                      </button>
                    )}
                  </div>
                ) : (
                  <>
                    {overdueItems.length > 0 && (
                      <>
                        <div className="px-4 py-2 bg-red-50 dark:bg-red-950/20 border-b border-red-100 dark:border-red-900/30 text-[12px] font-bold text-red-700 dark:text-red-400">● Overdue</div>
                        <div className="divide-y divide-slate-100 dark:divide-slate-800">{overdueItems.map(renderDrawerItem)}</div>
                      </>
                    )}
                    {upcomingItems.length > 0 && (
                      <>
                        <div className="px-4 py-2 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-100 dark:border-slate-800 text-[12px] font-bold text-slate-500 dark:text-slate-400">▲ Upcoming</div>
                        <div className="divide-y divide-slate-100 dark:divide-slate-800">{upcomingItems.map(renderDrawerItem)}</div>
                      </>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Comment Modal */}
      {selectedReminder && (
          <CommentModal
            reminder={selectedReminder}
            // The insurance line moves from step to step, so it shows the notes from every step.
            comments={actionComments.filter(c => c.reminderId === selectedReminder.id || c.reminderId === selectedReminder.legacyId
              || (!!selectedReminder.insurance && c.bcId === selectedReminder.bcId && /^(ins|wf)-/.test(c.reminderId)))}
            onClose={() => setSelectedReminder(null)}
            onAddComment={(id, text, u) => addActionComment(id, selectedReminder.bcId, text, u)}
            onDeleteComment={removeActionComment}
            currentUser={user}
          />
      )}
      {snoozeTarget && (
          <SnoozeModal
            reminder={snoozeTarget}
            onClose={() => { setSnoozeTarget(null); }}
            onSnooze={(_remId, _bcId, days, reason) => {
              if (user) snoozeGroupItems.forEach(item => snoozeAlert(item.id, item.bcId, days, reason, user));
            }}
          />
      )}
      {agmModalReminder && (() => {
        const bc = complexes.find(c => c.id === agmModalReminder.bcId);
        if (!bc) return null;
        const upcomingFYE = new Date(agmModalReminder.dueDate + 'T00:00:00');
        const fyeYear = upcomingFYE.getFullYear();
        return (
          <StartAgmProcessModal
            bc={bc}
            systemSettings={systemSettings}
            fyeYear={fyeYear}
            upcomingFYE={upcomingFYE}
            onConfirm={handleStartAgm}
            onClose={() => setAgmModalReminder(null)}
          />
        );
      })()}
      {agmHeldReminder && <AgmHeldModal key={agmHeldReminder.id} complexName={agmHeldReminder.bcName} yearEnd={new Date(agmHeldReminder.dueDate + 'T00:00:00')} onSave={handleAgmHeld} onClose={() => setAgmHeldReminder(null)} />}
      {finishBcId && (() => {
        const bc = complexes.find(c => c.id === finishBcId);
        return bc && (
          <div className="fixed inset-0 !mt-0 z-50 bg-black/50 backdrop-blur-sm flex flex-col items-center justify-center p-4 text-center">
            <h3 className="text-xl font-bold text-white mb-1">{getInsuranceJob(bc, systemSettings.insuranceSettings)?.likelyRenewed ? 'Has this insurance been renewed?' : 'All insurance steps are done'}</h3>
            <p className="text-slate-100 text-sm mb-4">{bc.name}: check the new policy and enter its expiry date.</p>
            <FinishInsuranceCycle key={bc.id} complex={bc} onFinish={handleFinishInsurance} onCancel={() => setFinishBcId(null)} />
          </div>
        );
      })()}
      {levyLogTarget && (() => {
        const modalEsc = getEscalationStage(levyLogTarget.dueDate);
        const modalBc = complexes.find(c => c.id === levyLogTarget.bcId);
        const prevLog = modalBc?.levyInstalmentStatuses?.find(s => s.dueDate === levyLogTarget.dueDate);
        const noteSuggestions: Record<string, string> = {
          letter_sent: `Sent ${modalEsc.label} notice. Requested payment within 14 days.`,
          phone_call: 'Called owner regarding overdue levy.',
          owner_responded: 'Owner acknowledged debt and agreed to arrange payment.',
          waived: 'Debt waived — no further action required.',
        };
        return (
          <div className="fixed inset-0 !mt-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setLevyLogTarget(null)}>
            <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-sm overflow-hidden" onClick={e => e.stopPropagation()}>
              <div className="flex items-center gap-3 px-5 py-4 border-b border-slate-100 dark:border-slate-800">
                <div className="p-2 rounded-lg bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-400"><FileText size={16} /></div>
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-slate-800 dark:text-white text-sm truncate">{levyLogTarget.bcName}</div>
                  <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                    <div className="text-[12px] text-slate-500 dark:text-slate-400 truncate">{levyLogTarget.instalmentLabel}</div>
                    <span className={`shrink-0 text-[12px] font-bold px-1.5 py-0.5 rounded border ${modalEsc.cls}`}>{modalEsc.label}</span>
                  </div>
                </div>
                <button onClick={() => setLevyLogTarget(null)} className="text-slate-500 dark:text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"><X size={16} /></button>
              </div>
              <div className="p-5 space-y-4">
                {prevLog && (
                  <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3">
                    <div className="text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1.5">Last Action</div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                      <span className="font-semibold capitalize">{prevLog.status.replace('_', ' ')}</span>
                      <span className="text-slate-500 dark:text-slate-400">·</span>
                      <span>{prevLog.lastUpdated}</span>
                      {prevLog.updatedBy && <><span className="text-slate-500 dark:text-slate-400">·</span><span>{prevLog.updatedBy}</span></>}
                    </div>
                    {prevLog.note && <div className="mt-1 text-[12px] text-slate-500 dark:text-slate-400 italic">"{prevLog.note}"</div>}
                  </div>
                )}
                <div>
                  <div className="text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-2">Action Type</div>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { val: 'letter_sent', label: 'Letter Sent', icon: <Mail size={13} /> },
                      { val: 'phone_call', label: 'Phone Call', icon: <Phone size={13} /> },
                      { val: 'owner_responded', label: 'Owner Responded', icon: <MessageSquare size={13} /> },
                      { val: 'waived', label: 'Waived', icon: <Ban size={13} /> },
                    ].map(({ val, label, icon }) => (
                      <button key={val} onClick={() => { setLevyLogAction(val); if (!levyLogNote) setLevyLogNote(noteSuggestions[val] || ''); }} className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${levyLogAction === val ? 'bg-pink-600 text-white border-pink-600' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:border-pink-400 hover:text-pink-600'}`}>{icon}{label}</button>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-2">Note (optional)</div>
                  <textarea className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-3 text-xs resize-none outline-none focus:ring-1 focus:ring-pink-500 min-h-[72px]" placeholder="Add a note about this action..." value={levyLogNote} onChange={e => setLevyLogNote(e.target.value)} />
                </div>
                <div className="flex gap-2 justify-end">
                  <button onClick={() => setLevyLogTarget(null)} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">Cancel</button>
                  <button onClick={handleSaveLevyLog} disabled={!levyLogAction} className="px-4 py-2 rounded-xl text-xs font-bold bg-pink-600 hover:bg-pink-700 disabled:opacity-40 disabled:cursor-not-allowed text-white transition-colors">Save Log</button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
      {showAgmRemainingModal && (
        <div className="fixed inset-0 !mt-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setShowAgmRemainingModal(false)}>
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-3xl overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-3 px-5 py-4 border-b border-slate-100 dark:border-slate-800">
              <div className="p-2 rounded-lg bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-400"><Calendar size={18} /></div>
              <div>
                <div className="font-bold text-slate-800 dark:text-white text-sm">AGMs Remaining This Year</div>
                <div className="text-[12px] text-slate-500 dark:text-slate-400">{agmRemainingList.length} AGM{agmRemainingList.length !== 1 ? 's' : ''} remaining — {groupA.length} scheduled, {groupB.length} not yet scheduled</div>
              </div>
              <button onClick={() => setShowAgmRemainingModal(false)} className="ml-auto text-slate-500 dark:text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"><X size={18} /></button>
            </div>
            <div className="overflow-x-auto max-h-[60vh] overflow-y-auto">
              {agmRemainingList.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">No AGMs remaining — all complexes with a FYE this year have held or scheduled their AGM.</div>
              ) : (
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-slate-100 dark:border-slate-800">
                      <th className="px-5 py-2 text-left text-[12px] font-bold text-slate-500 dark:text-slate-400">Complex</th>
                      <th className="px-5 py-2 text-left text-[12px] font-bold text-slate-500 dark:text-slate-400">Date</th>
                      <th className="px-5 py-2 text-left text-[12px] font-bold text-slate-500 dark:text-slate-400">Status</th>
                      <th className="px-5 py-2"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {agmRemainingList.map(item => {
                      if (item.kind === 'scheduled') {
                        const agmDate = new Date(item.agmDate! + 'T00:00:00');
                        const diffDays = Math.round((agmDate.getTime() - today.getTime()) / 86400000);

                        const nomDeadline = item.nomDueDate
                          ? new Date(item.nomDueDate + 'T00:00:00')
                          : (() => { const d = new Date(agmDate); d.setDate(d.getDate() - item.nomDeadDays!); return d; })();
                        const noiDeadline = new Date(nomDeadline);
                        noiDeadline.setDate(noiDeadline.getDate() - (item.noiDeadDays! - item.nomDeadDays!));

                        const dDiff = (d: Date) => Math.round((d.getTime() - today.getTime()) / 86400000);
                        const fmtD = (d: Date) => d.toLocaleDateString('en-NZ', { day: 'numeric', month: 'short' });
                        const chipBase = 'text-[12px] font-bold px-2 py-0.5 rounded-full border whitespace-nowrap';
                        const CG = `${chipBase} bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/20 dark:text-emerald-400 dark:border-emerald-900/50`;
                        const CA = `${chipBase} bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/20 dark:text-amber-400 dark:border-amber-900/50`;
                        const CR = `${chipBase} bg-red-50 text-red-700 border-red-200 dark:bg-red-950/20 dark:text-red-400 dark:border-red-900/50`;
                        const CB = `${chipBase} bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/20 dark:text-blue-400 dark:border-blue-900/50`;
                        const CS = `${chipBase} bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700`;

                        const noiD = dDiff(noiDeadline);
                        const noiChip = item.noiNotApplicable
                          ? <span className={CS}>NOI N/A</span>
                          : item.noiIssued
                            ? <span className={CG}>{item.noiIssuedDate ? `✓ NOI ${fmtD(new Date(item.noiIssuedDate + 'T00:00:00'))}` : '✓ NOI sent'}</span>
                            : <span className={noiD < 0 ? CR : noiD <= 7 ? CA : CS}>{noiD < 0 ? `NOI ${Math.abs(noiD)}d overdue` : noiD === 0 ? 'NOI due today' : `NOI due ${fmtD(noiDeadline)}`}</span>;

                        const nomD = dDiff(nomDeadline);
                        const nomChip = (item.noiIssued || item.noiNotApplicable)
                          ? item.nomIssued
                            ? <span className={CG}>{item.nomIssuedDate ? `✓ NOM ${fmtD(new Date(item.nomIssuedDate + 'T00:00:00'))}` : '✓ NOM sent'}</span>
                            : <span className={nomD < 0 ? CR : nomD <= 7 ? CA : CS}>{nomD < 0 ? `NOM ${Math.abs(nomD)}d overdue` : nomD === 0 ? 'NOM due today' : `NOM due ${fmtD(nomDeadline)}`}</span>
                          : null;

                        const countdownChip = <span className={diffDays <= 7 ? CR : diffDays <= 14 ? CA : CB}>{diffDays}d to AGM</span>;

                        return (
                          <tr key={item.id + item.agmDate} className="border-b border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                            <td className="px-5 py-2.5 font-semibold text-slate-800 dark:text-white text-[12px]">{item.name}</td>
                            <td className="px-5 py-2.5 text-slate-500 dark:text-slate-400 text-[12px] whitespace-nowrap">{agmDate.toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</td>
                            <td className="px-5 py-3">
                              <div className="flex flex-wrap gap-1 items-center">
                                {noiChip}
                                {nomChip}
                                {countdownChip}
                              </div>
                            </td>
                            <td className="px-5 py-2.5 text-right"><button onClick={() => { setShowAgmRemainingModal(false); navigate(`/complexes?id=${item.id}&tab=meetings`); }} className="text-[12px] font-bold text-pink-600 dark:text-pink-400 hover:underline">Go →</button></td>
                          </tr>
                        );
                      } else {
                        const fyeDate = item.fyeDate!;
                        const diffDays = Math.round((fyeDate.getTime() - today.getTime()) / 86400000);
                        const isOverdue = diffDays < 0;
                        const chipCls = isOverdue
                          ? 'bg-red-50 text-red-700 border border-red-200 dark:bg-red-950/20 dark:text-red-400 dark:border-red-900/50'
                          : diffDays <= 30
                          ? 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/20 dark:text-amber-400 dark:border-amber-900/50'
                          : 'bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700';
                        const chipLabel = isOverdue ? `FYE ${Math.abs(diffDays)}d ago` : `FYE in ${diffDays}d`;
                        return (
                          <tr key={item.id} className="border-b border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                            <td className="px-5 py-2.5 font-semibold text-slate-800 dark:text-white text-[12px]">{item.name}</td>
                            <td className="px-5 py-2.5 text-slate-500 dark:text-slate-400 text-[12px] whitespace-nowrap italic">Not scheduled</td>
                            <td className="px-5 py-2.5"><span className={`text-[12px] font-bold px-2 py-0.5 rounded-full ${chipCls}`}>{chipLabel}</span></td>
                            <td className="px-5 py-2.5 text-right"><button onClick={() => { setShowAgmRemainingModal(false); navigate(`/complexes?id=${item.id}&tab=meetings`); }} className="text-[12px] font-bold text-pink-600 dark:text-pink-400 hover:underline">Go →</button></td>
                          </tr>
                        );
                      }
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// --- Sub Components ---

const CommentModal: React.FC<{
    reminder: Reminder;
    comments: any[];
    onClose: () => void;
    onAddComment: (id: string, text: string, user: any) => void;
    onDeleteComment: (id: string) => void;
    currentUser: any;
}> = ({ reminder, comments, onClose, onAddComment, onDeleteComment, currentUser }) => {
    const [text, setText] = useState('');
    const [showHistory, setShowHistory] = useState(false);

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (text.trim() && currentUser) {
            onAddComment(reminder.id, text, currentUser);
            setText('');
        }
    };

    const isAdmin = currentUser?.role === 'admin';
    const displayedComments = comments.filter(c => showHistory ? true : !c.isDeleted).sort((a,b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    return (
        <div className="fixed inset-0 !mt-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
            <div className="bg-white dark:bg-slate-900 rounded-xl w-full max-w-md shadow-2xl overflow-hidden flex flex-col max-h-[80vh] border dark:border-slate-800 transition-colors">
                <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-slate-50 dark:bg-slate-900 transition-colors">
                    <div>
                        <h3 className="font-bold text-slate-800 dark:text-white">Action Log</h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{reminder.bcName}</p>
                    </div>
                    <button onClick={onClose} aria-label="Close"><X size={20} className="text-slate-500 dark:text-slate-400 hover:text-slate-600" /></button>
                </div>
                
                <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-50/50 dark:bg-slate-950/50">
                    <div className="bg-pink-50 dark:bg-pink-900/10 p-3 rounded-lg border border-pink-100 dark:border-pink-900/30">
                        <p className="text-[12px] font-bold text-pink-800 dark:text-pink-300 mb-1">Target Action</p>
                        <p className="text-sm font-medium text-pink-700 dark:text-pink-200">{reminder.message}</p>
                    </div>

                    {displayedComments.length === 0 ? (
                        <div className="text-center text-slate-500 dark:text-slate-400 py-8 text-sm italic">
                            No notes recorded for this action.
                        </div>
                    ) : (
                        displayedComments.map(comment => (
                            <div key={comment.id} className={`flex flex-col gap-1 ${comment.isDeleted ? 'opacity-50' : ''}`}>
                                <div className="flex justify-between items-baseline">
                                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">{comment.userName}</span>
                                    <span className="text-[12px] text-slate-500 dark:text-slate-400">
                                        {new Date(comment.timestamp).toLocaleString('en-NZ', { month: 'short', day: 'numeric', hour: '2-digit', minute:'2-digit' })}
                                    </span>
                                </div>
                                <div className={`p-3 rounded-lg border text-sm shadow-sm group relative transition-colors ${
                                    comment.isDeleted 
                                        ? 'bg-red-50 border-red-100 dark:bg-red-950/20 dark:border-red-900/20' 
                                        : 'bg-white border-slate-200 dark:bg-slate-800 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                                }`}>
                                    {comment.isDeleted ? (
                                        <div className="flex items-center gap-2">
                                            <span className="italic line-through text-slate-500 dark:text-slate-400">{comment.text}</span>
                                            <span className="text-[12px] text-red-600 dark:text-red-400 font-bold border border-red-200 px-1 rounded">Deleted</span>
                                        </div>
                                    ) : (
                                        comment.text
                                    )}
                                    
                                    {!comment.isDeleted && (
                                        <button 
                                            onClick={() => onDeleteComment(comment.id)}
                                            className="absolute top-2 right-2 text-slate-500 dark:text-slate-400 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-all"
                                            title="Remove Log"
                                        >
                                            <Trash2 size={14} />
                                        </button>
                                    )}
                                </div>
                            </div>
                        ))
                    )}
                </div>

                <div className="p-4 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800">
                    <form onSubmit={handleSubmit} className="flex gap-2">
                        <input 
                            type="text" 
                            className="flex-1 border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-pink-500 dark:bg-slate-800 dark:border-slate-700 dark:text-white transition-colors"
                            placeholder="Add progress note..."
                            value={text}
                            onChange={(e) => setText(e.target.value)}
                        />
                        <button 
                            type="submit" 
                            disabled={!text.trim()}
                            className="bg-pink-600 hover:bg-pink-700 disabled:bg-slate-300 dark:disabled:bg-slate-800 text-white p-2 rounded-lg transition-colors"
                        >
                            <Send size={18} />
                        </button>
                    </form>
                </div>
            </div>
        </div>
    )
}

const SnoozeModal: React.FC<{
    reminder: Reminder;
    onClose: () => void;
    onSnooze: (reminderId: string, bcId: string, days: number, reason: string) => void;
}> = ({ reminder, onClose, onSnooze }) => {
    const [days, setDays] = useState(3);
    const [reason, setReason] = useState('');

    const previewDate = new Date();
    previewDate.setDate(previewDate.getDate() + days);

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!reason.trim()) return;
        onSnooze(reminder.id, reminder.bcId, days, reason.trim());
        onClose();
    };

    return (
        <div className="fixed inset-0 !mt-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
            <div className="bg-white dark:bg-slate-900 rounded-xl w-full max-w-sm shadow-2xl overflow-hidden border dark:border-slate-800 transition-colors">
                <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-slate-50 dark:bg-slate-900 transition-colors">
                    <div>
                        <h3 className="font-bold text-slate-800 dark:text-white flex items-center gap-2">
                            <BellOff size={16} className="text-amber-700 dark:text-amber-400" /> Snooze Alert
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{reminder.bcName}</p>
                    </div>
                    <button onClick={onClose} aria-label="Close"><X size={20} className="text-slate-500 dark:text-slate-400 hover:text-slate-600" /></button>
                </div>

                <form onSubmit={handleSubmit} className="p-4 space-y-4">
                    <div className="bg-amber-50 dark:bg-amber-900/10 p-3 rounded-lg border border-amber-100 dark:border-amber-900/30 text-xs text-amber-800 dark:text-amber-300 line-clamp-3">
                        {reminder.message}
                    </div>

                    <div>
                        <label className="text-xs font-bold text-slate-600 dark:text-slate-400 block mb-2">
                            Snooze for
                        </label>
                        <div className="grid grid-cols-7 gap-1">
                            {[1, 2, 3, 4, 5, 6, 7].map(d => (
                                <button
                                    key={d}
                                    type="button"
                                    onClick={() => setDays(d)}
                                    className={`py-2 rounded-lg text-sm font-bold transition-colors ${
                                        days === d
                                            ? 'bg-amber-700 text-white'
                                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-amber-100 dark:hover:bg-amber-900/30'
                                    }`}
                                >
                                    {d}
                                </button>
                            ))}
                        </div>
                        <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-2">
                            day{days !== 1 ? 's' : ''} — alert returns <span className="font-bold text-amber-700 dark:text-amber-400">{previewDate.toLocaleDateString('en-NZ', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
                        </p>
                    </div>

                    <div>
                        <label className="text-xs font-bold text-slate-600 dark:text-slate-400 block mb-2">
                            Reason <span className="text-red-600 dark:text-red-400 font-normal normal-case">(required)</span>
                        </label>
                        <textarea
                            className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg p-3 text-sm resize-none outline-none focus:ring-1 focus:ring-amber-500 min-h-[80px]"
                            placeholder="Why is this being snoozed?"
                            value={reason}
                            onChange={e => setReason(e.target.value)}
                            autoFocus
                        />
                    </div>

                    <div className="flex gap-2 pt-1">
                        <button
                            type="button"
                            onClick={onClose}
                            className="flex-1 px-4 py-2 border border-slate-200 dark:border-slate-700 rounded-lg text-sm text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={!reason.trim()}
                            className="flex-1 px-4 py-2 bg-amber-700 hover:bg-amber-800 disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:cursor-not-allowed text-white rounded-lg text-sm font-bold transition-colors flex items-center justify-center gap-2"
                        >
                            <BellOff size={14} /> Snooze
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

export default Dashboard;