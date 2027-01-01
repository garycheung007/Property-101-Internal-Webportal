import { BodyCorporate, Reminder, ReminderType, InsuranceSettings, MeetingChecklistItem, MeetingDateSettings, SystemSettings } from '../types';
import { DEFAULT_INSURANCE_SETTINGS, DEFAULT_WORKFLOW, DEFAULT_MEETING_DATE_SETTINGS } from '../constants/defaults';
import { parseDate, toLocalISO, addDays, daysBetween, parseFyeDate } from './dates';
import { getAgmCycle, getLevyInstalments, getLtmpDue, getRenewalState, isLevyOutstanding, levyReminderDate } from './schedules';

const subtractWorkingDays = (date: Date, n: number): Date => {
  const result = new Date(date);
  let count = 0;
  while (count < n) {
    result.setDate(result.getDate() - 1);
    if (result.getDay() !== 0 && result.getDay() !== 6) count++;
  }
  return result;
};

type StageTemplates = { NOI: MeetingChecklistItem[]; NOM: MeetingChecklistItem[]; PRIOR_TO_MEETING: MeetingChecklistItem[]; AFTER_MEETING: MeetingChecklistItem[]; };
type ChecklistTemplates = { bc: StageTemplates; rs: StageTemplates; };
type MeetingDateConfig = { bc: MeetingDateSettings; rs: MeetingDateSettings; };

export function generateReminders(complexes: BodyCorporate[], settings: InsuranceSettings = DEFAULT_INSURANCE_SETTINGS, checklistTemplates?: ChecklistTemplates, meetingDateConfig?: MeetingDateConfig, systemSettings?: SystemSettings, meetingsLoaded = true): Reminder[] {
  const reminders: Reminder[] = [];
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const workflowSteps = settings.workflowSteps || DEFAULT_WORKFLOW;

  const getDateSettings = (bc: BodyCorporate): MeetingDateSettings => {
    const typeKey = bc.type === 'Incorporated Society' ? 'rs' : 'bc';
    const sysDefault = meetingDateConfig?.[typeKey] || DEFAULT_MEETING_DATE_SETTINGS[typeKey];
    return { ...sysDefault, ...bc.meetingDateSettings };
  };

  complexes.filter(c => !c.isArchived).forEach(bc => {
    const progress = bc.insuranceWorkflowProgress || {};

    if (bc.insuranceExpiry) {
      const insDate = parseDate(bc.insuranceExpiry);
      if (insDate) { const diffDays = daysBetween(today, insDate);

      const lastPriorStep = workflowSteps
        .filter(s => s.type === 'prior' && s.id && !(s.isBcOnly && bc.type !== 'Body Corporate'))
        .sort((a, b) => a.offsetDays - b.offsetDays)[0];
      const lastPriorStepDone = lastPriorStep ? !!progress[lastPriorStep.id!]?.completed : false;

      const insDueDateStr = toLocalISO(insDate);
      if (diffDays < 0) {
        // Stays until the new expiry date is entered, even when some steps are ticked.
        reminders.push({ id: `ins-exp-${bc.id}`, bcId: bc.id, bcName: bc.name, type: ReminderType.INSURANCE, dueDate: insDueDateStr, message: `EXPIRED: Insurance on ${bc.insuranceExpiry}`, severity: 'high' });
      } else if (diffDays <= 90) {
        if (!lastPriorStepDone) {
          reminders.push({ id: `ins-${bc.id}`, bcId: bc.id, bcName: bc.name, type: diffDays < 30 ? ReminderType.INSURANCE : ReminderType.UPCOMING_ACTION, dueDate: insDueDateStr, message: `Insurance due in ${diffDays} days.`, severity: diffDays < 30 ? 'high' : 'medium' });
        }
      }

      if (!bc.insuranceCycleComplete) workflowSteps.forEach(step => {
        if (step.isBcOnly && bc.type !== 'Body Corporate') return;
        if (step.id && progress[step.id]?.completed) return;

        const triggerDate = new Date(insDate);
        if (step.type === 'prior') triggerDate.setDate(triggerDate.getDate() - step.offsetDays);
        else triggerDate.setDate(triggerDate.getDate() + step.offsetDays);

        if (today >= triggerDate) {
          if (step.isValuationCheck && bc.lastInsuranceValuationDate) {
            const valDate = parseDate(bc.lastInsuranceValuationDate);
            if (!valDate) return;
            const valAge = (insDate.getTime() - valDate.getTime()) / (1000 * 60 * 60 * 24 * 365.25);
            if (valAge < settings.valuationValidityYears) return;
          }
          const daysUntilTrigger = daysBetween(today, triggerDate);
          reminders.push({
            id: `wf-${step.id || Math.random()}-${bc.id}`, bcId: bc.id, bcName: bc.name,
            type: step.isValuationCheck ? ReminderType.INSURANCE_VALUATION : step.type === 'after' ? ReminderType.INSURANCE : daysUntilTrigger < 0 ? ReminderType.INSURANCE : ReminderType.UPCOMING_ACTION,
            dueDate: toLocalISO(triggerDate),
            message: `INSURANCE: ${step.label}`,
            severity: daysUntilTrigger < 0 ? 'high' : 'medium'
          });
        }
      });
      } // end if (insDate)
    }

    // NOI/NOM reminders — upcoming meetings only
    (bc.meetings || []).forEach(meeting => {
      const mtgDate = parseDate(meeting.date);
      if (!mtgDate || mtgDate < today) return;

      const s = getDateSettings(bc);
      const noiPref = new Date(mtgDate); noiPref.setDate(noiPref.getDate() - s.noiPreferDays);
      const noiDead = new Date(mtgDate); noiDead.setDate(noiDead.getDate() - s.noiDeadlineDays);
      const nomPref = new Date(mtgDate); nomPref.setDate(nomPref.getDate() - s.nomPreferDays);
      const nomDead = new Date(mtgDate); nomDead.setDate(nomDead.getDate() - s.nomDeadlineDays);

      const processMeetingTask = (type: 'NOI' | 'NOM', prefDate: Date, deadDate: Date, issued?: boolean, notApp?: boolean) => {
        if (issued || notApp) return;
        const upcomingTrigger = new Date(prefDate); upcomingTrigger.setDate(upcomingTrigger.getDate() - 7);
        const isOverdue = today > prefDate;
        const isUpcoming = today >= upcomingTrigger;
        if (!isUpcoming && !isOverdue) return;
        reminders.push({
          id: `${type.toLowerCase()}-task-${bc.id}-${meeting.id}`,
          bcId: bc.id, bcName: bc.name,
          type: isOverdue ? ReminderType.AGM : ReminderType.UPCOMING_ACTION,
          dueDate: toLocalISO(deadDate),
          message: `${isOverdue ? 'OVERDUE' : 'ACTION'}: Issue ${type} for ${meeting.type} (Mtg: ${meeting.date}). ${isOverdue ? 'Passed Preferred Date: ' + prefDate.toLocaleDateString('en-NZ') : 'Target: ' + prefDate.toLocaleDateString('en-NZ')}`,
          severity: isOverdue ? 'high' : 'medium'
        });
      };

      if (!meeting.noiIssued && !meeting.noiNotApplicable) {
        processMeetingTask('NOI', noiPref, noiDead, false, false);
      } else if (!meeting.nomIssued) {
        processMeetingTask('NOM', nomPref, nomDead, false, false);
      }
    });

    // Minutes reminders — past meetings where minutes not yet issued
    (bc.meetings || []).forEach(meeting => {
      if (meeting.minutesIssued) return;
      const mtgDate = parseDate(meeting.date);
      if (!mtgDate || mtgDate >= today) return;

      const s = getDateSettings(bc);
      const minPref = new Date(mtgDate); minPref.setDate(minPref.getDate() + s.minutesPreferDays);
      const minDead = new Date(mtgDate); minDead.setDate(minDead.getDate() + s.minutesDeadlineDays);

      if (today < minPref) return;

      const daysUntilDead = daysBetween(today, minDead);
      const isOverdue = daysUntilDead < 0;
      reminders.push({
        id: `min-${bc.id}-${meeting.id}`,
        bcId: bc.id, bcName: bc.name,
        type: isOverdue ? ReminderType.AGM : ReminderType.UPCOMING_ACTION,
        dueDate: toLocalISO(minDead),
        message: `${isOverdue ? 'OVERDUE' : 'ACTION'}: Issue minutes for ${meeting.type} (Mtg: ${meeting.date}). ${isOverdue ? 'Deadline: ' + minDead.toLocaleDateString('en-NZ') : 'Due by: ' + minDead.toLocaleDateString('en-NZ')}`,
        severity: isOverdue ? 'high' : 'medium',
      });
    });
  });

  // Checklist item due-date reminders
  if (checklistTemplates) {
    complexes.filter(c => !c.isArchived).forEach(bc => {
      const stageTemplates = bc.type === 'Incorporated Society' ? checklistTemplates.rs : checklistTemplates.bc;
      (bc.meetings || []).forEach(meeting => {
        const mtgDate = parseDate(meeting.date);
        if (!mtgDate) return;
        if (meeting.minutesIssued) return;
        const progress = meeting.checklistProgress || {};
        (['NOI', 'NOM', 'PRIOR_TO_MEETING', 'AFTER_MEETING'] as const).forEach(stage => {
          (stageTemplates[stage] || []).forEach(item => {
            if (!item.dueDaysBeforeMeeting || progress[item.id]) return;
            const dueDate = new Date(mtgDate);
            dueDate.setDate(dueDate.getDate() + (stage === 'AFTER_MEETING' ? item.dueDaysBeforeMeeting : -item.dueDaysBeforeMeeting));
            const daysUntilDue = daysBetween(today, dueDate);
            if (daysUntilDue > 7) return;
            const id = `chk-${bc.id}-${meeting.id}-${item.id}`;
            const dueDateStr = toLocalISO(dueDate);
            const msg = `CHECKLIST: "${item.label}" — ${meeting.type} on ${mtgDate.toLocaleDateString('en-NZ')}`;
            reminders.push({
              id, bcId: bc.id, bcName: bc.name,
              type: daysUntilDue < 0 ? ReminderType.AGM : ReminderType.UPCOMING_ACTION,
              dueDate: dueDateStr,
              message: msg,
              severity: daysUntilDue <= 1 ? 'high' : 'medium',
            });
          });
        });
      });
    });
  }

  // NOI response due reminders — fires N working days before response due date
  complexes.filter(c => !c.isArchived).forEach(bc => {
    (bc.meetings || []).forEach(meeting => {
      if (!meeting.noiResponseDueDate || meeting.nominationsChecked || meeting.nomIssued || meeting.minutesIssued) return;
      const responseDue = new Date(meeting.noiResponseDueDate + 'T00:00:00');
      const reminderDays = meeting.noiResponseReminderDays ?? 2;
      const triggerDate = reminderDays > 0 ? subtractWorkingDays(responseDue, reminderDays) : responseDue;
      if (today < triggerDate) return;
      const isOverdue = today > responseDue;
      const formattedDate = responseDue.toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });
      const timeStr = meeting.noiResponseDueTime ? ` at ${new Date('1970-01-01T' + meeting.noiResponseDueTime).toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit' })}` : '';
      reminders.push({
        id: `noi-resp-${bc.id}-${meeting.id}`,
        bcId: bc.id,
        bcName: bc.name,
        type: isOverdue ? ReminderType.AGM : ReminderType.UPCOMING_ACTION,
        dueDate: meeting.noiResponseDueDate,
        message: `${isOverdue ? 'OVERDUE' : 'ACTION'}: Check nominations for ${meeting.type} — response due ${formattedDate}${timeStr}`,
        severity: isOverdue ? 'high' : 'medium',
      });
    });
  });

  // BWOF and long term maintenance plan renewals
  complexes.filter(c => !c.isArchived).forEach(bc => {
    const addRenewal = (id: string, label: string, due: Date | null, type: ReminderType, expiredWord: string) => {
      const state = getRenewalState(due, today);
      if (!due || state === 'none' || state === 'ok') return;
      const dateStr = due.toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' });
      const days = daysBetween(today, due);
      reminders.push({
        id, bcId: bc.id, bcName: bc.name,
        type: state === 'expired' ? type : ReminderType.UPCOMING_ACTION,
        dueDate: toLocalISO(due),
        message: state === 'expired' ? `${label}: ${expiredWord} ${dateStr}` : `${label}: Due ${dateStr} (${days === 0 ? 'today' : `in ${days} day${days !== 1 ? 's' : ''}`})`,
        severity: state === 'expired' ? 'high' : 'medium',
      });
    };
    addRenewal(`bwof-${bc.id}`, 'BWOF', parseDate(bc.bwofExpiry), ReminderType.BWOF, 'Expired on');
    addRenewal(`ltmp-${bc.id}`, 'LTMP REVIEW', getLtmpDue(bc), ReminderType.LTMP, 'Was due');
  });

  // Levy debt collection reminders
  complexes.filter(c => !c.isArchived).forEach(bc => {
    getLevyInstalments(bc, today).forEach(instalment => {
      const { entry, index, dueDate, dueDateStr } = instalment;
      if (today < levyReminderDate(bc, instalment) || !isLevyOutstanding(bc, instalment)) return;
      reminders.push({
        id: `levy-${bc.id}-${dueDateStr}`,
        legacyId: `levy-${bc.id}-${entry.month}-${entry.day}`,
        bcId: bc.id,
        bcName: bc.name,
        type: ReminderType.LEVY,
        dueDate: dueDateStr,
        message: `DEBT COLLECTION: Levy instalment ${index + 1} was due ${dueDate.toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' })}`,
        severity: 'medium',
      });
    });
  });

  // AGM Cycle / Financial Year End reminders
  const defaultLeadWeeks = systemSettings?.financialStatementLeadTimeWeeks ?? 3;

  complexes.filter(c => !c.isArchived).forEach(bc => {
    const cycle = getAgmCycle(bc, today);
    if (!cycle) {
      reminders.push({
        id: `fye-missing-${bc.id}`,
        bcId: bc.id,
        bcName: bc.name,
        type: ReminderType.UPCOMING_ACTION,
        dueDate: toLocalISO(today),
        message: `FINANCIAL YEAR END: ${bc.financialYearEnd ? `"${bc.financialYearEnd}" has no day` : 'Not recorded'}. Enter the day and month so AGM alerts can work.`,
        severity: 'medium',
      });
      return;
    }
    if (!meetingsLoaded) return; // without the meetings, every complex would look as if it had no AGM

    // "Financials Ready" shows once accounts are done, until that AGM has been held
    const workedYearEnd = bc.agmCycleYear ? parseFyeDate(bc.financialYearEnd, bc.agmCycleYear) : null;
    if (bc.agmCycleFinancialsStatus === 'done' && workedYearEnd) {
      const agms = (bc.meetings || []).filter(m => m.type === 'AGM').map(m => parseDate(m.date)).filter((d): d is Date => !!d);
      const held = agms.some(d => d >= workedYearEnd && d < today);
      if (!held && agms.some(d => d >= today)) {
        reminders.push({
          id: `fin-ready-${bc.id}`,
          bcId: bc.id,
          bcName: bc.name,
          type: ReminderType.FINANCIALS_READY,
          dueDate: toLocalISO(today),
          message: `FINANCIALS READY: Accounts have completed the financial statements for ${bc.name} (FYE ${bc.financialYearEnd} ${bc.agmCycleYear})`,
          severity: 'low',
        });
      }
    }

    if (!cycle.alert) return;
    const { kind, yearEnd } = cycle.alert;
    const yearEndStr = yearEnd.toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' });
    const shortDate = (d: Date) => d.toLocaleDateString('en-NZ', { day: 'numeric', month: 'short' });
    const requested = bc.agmCycleYear === yearEnd.getFullYear() ? parseDate(bc.agmCycleFinancialsNeededBy) : null;
    const suggested = addDays(yearEnd, defaultLeadWeeks * 7);
    const financialsBy = requested ? ` — financials requested by ${shortDate(requested)}`
      : suggested >= today ? ` — suggest financials by ${shortDate(suggested)}` : '';
    const days = daysBetween(today, yearEnd);

    reminders.push({
      id: `agm-due-${bc.id}`,
      bcId: bc.id,
      bcName: bc.name,
      type: kind === 'overdue' ? ReminderType.AGM_DUE : ReminderType.UPCOMING_ACTION,
      dueDate: toLocalISO(yearEnd),
      message: kind === 'overdue'
        ? `AGM DUE: Financial year ended ${yearEndStr} — no AGM scheduled yet${financialsBy}`
        : `AGM DUE: Financial year ends ${yearEndStr} ${days === 0 ? 'today' : `in ${days} day${days !== 1 ? 's' : ''}`} — schedule AGM and set financials date${financialsBy}`,
      severity: kind === 'overdue' ? 'high' : 'medium',
    });
  });

  return reminders;
}
