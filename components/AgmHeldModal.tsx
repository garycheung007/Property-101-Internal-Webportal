import React, { useRef, useState } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import { X, CalendarCheck } from 'lucide-react';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import { useData } from '../contexts/DataContext';
import { useToast } from '../contexts/ToastContext';
import { Meeting } from '../types';
import { toLocalISO } from '../utils/dates';
import { agmHeldProblem, getAgmCycle } from '../utils/schedules';

/** Records an AGM that took place but was never entered, so its "AGM due" alert ends. */
const AgmHeldModal: React.FC<{
  complexName: string;
  yearEnd: Date;
  onSave: (date: string, minutesSent: boolean) => Promise<void>;
  onClose: () => void;
}> = ({ complexName, yearEnd, onSave, onClose }) => {
  const [date, setDate] = useState('');
  const [minutesSent, setMinutesSent] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const problem = date ? agmHeldProblem(yearEnd, date) : '';
  const ready = !!date && !problem && minutesSent !== null && !saving;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || busy.current) return;
    busy.current = true; // a double click must not save the AGM twice
    setSaving(true);
    try { await onSave(date, minutesSent!); } finally { busy.current = false; setSaving(false); }
  };

  return (
    <div className="fixed inset-0 !mt-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={onClose}>
      <form role="dialog" aria-modal="true" aria-label="AGM already held" onSubmit={submit} onClick={e => e.stopPropagation()}
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-md">
        <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h2 className="text-base font-bold text-slate-800 dark:text-white">AGM already held</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">{complexName}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"><X size={16} /></button>
        </div>
        <div className="px-6 py-5 space-y-5">
          <div className="space-y-1.5">
            <label htmlFor="agm-held-date" className="text-sm font-semibold text-slate-700 dark:text-slate-200">Date the AGM was held</label>
            <input id="agm-held-date" type="date" autoFocus value={date} onChange={e => setDate(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-400" />
            {problem
              ? <p role="alert" className="text-[13px] font-semibold text-red-700 dark:text-red-400">{problem}</p>
              : <p className="text-[13px] text-slate-500 dark:text-slate-400">For the year that ended {yearEnd.toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' })}.</p>}
          </div>
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-semibold text-slate-700 dark:text-slate-200">Have the minutes been sent?</legend>
            <div className="flex gap-2 pt-1">
              {([[true, 'Yes'], [false, 'Not yet']] as const).map(([value, label]) => (
                <label key={label} className={`flex-1 flex items-center justify-center gap-2 px-3 py-2 text-sm font-semibold rounded-lg border cursor-pointer transition-colors ${minutesSent === value ? 'border-pink-500 bg-pink-50 dark:bg-pink-900/20 text-pink-700 dark:text-pink-400' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'}`}>
                  <input type="radio" name="minutes-sent" className="accent-pink-600" checked={minutesSent === value} onChange={() => setMinutesSent(value)} /> {label}
                </label>
              ))}
            </div>
            {minutesSent === false && <p className="text-[13px] text-slate-500 dark:text-slate-400">The minutes will be added to the to-do list.</p>}
          </fieldset>
        </div>
        <div className="flex gap-2 px-6 py-4 border-t border-slate-100 dark:border-slate-800">
          <button type="button" onClick={onClose} className="flex-1 px-4 py-2 text-sm font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">Cancel</button>
          <button type="submit" disabled={!ready} className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-bold rounded-lg bg-pink-600 text-white hover:bg-pink-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"><CalendarCheck size={15} /> {saving ? 'Saving…' : 'Save AGM'}</button>
        </div>
      </form>
    </div>
  );
};

/** Opens the form for one complex and year end, and saves the answer. */
export const useAgmHeld = () => {
  const { complexes, patchComplex, addActionComment } = useData();
  const { user } = useAuth();
  const { showToast } = useToast();
  const [target, setTarget] = useState<{ bcId: string; yearEnd: string } | null>(null);
  const bc = complexes.find(c => c.id === target?.bcId);

  const save = async (date: string, minutesSent: boolean) => {
    if (!bc || !target || !user) return;
    const shown = new Date(date + 'T00:00:00').toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' });
    try {
      // Meetings are loaded once at login, so a colleague may have entered this AGM since.
      const live = (await getDocs(collection(db, 'complexes', bc.id, 'meetings'))).docs.map(d => ({ ...d.data(), id: d.id } as Meeting));
      const alert = getAgmCycle({ ...bc, meetings: live })?.alert;
      if (alert?.kind !== 'overdue' || toLocalISO(alert.yearEnd) !== target.yearEnd) {
        setTarget(null);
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
    setTarget(null);
    showToast(`${bc.name}: AGM of ${shown} saved.`, 'success');
    try { await addActionComment(`agm-held-${Date.now()}`, bc.id, `AGM held on ${shown} entered afterwards. Minutes ${minutesSent ? 'already sent' : 'not sent yet'}.`, user); }
    catch { showToast('The AGM was saved, but the History entry was not.', 'error'); }
  };

  return {
    openAgmHeld: (bcId: string, yearEnd: string) => setTarget({ bcId, yearEnd }),
    agmHeldModal: bc && target
      ? <AgmHeldModal key={bc.id + target.yearEnd} complexName={bc.name} yearEnd={new Date(target.yearEnd + 'T00:00:00')} onSave={save} onClose={() => setTarget(null)} />
      : null,
  };
};
