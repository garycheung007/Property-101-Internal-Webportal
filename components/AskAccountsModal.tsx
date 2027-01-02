import React, { useRef, useState } from 'react';
import { X, FileText, Send } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useData } from '../contexts/DataContext';
import { useToast } from '../contexts/ToastContext';
import { useDialog } from '../contexts/DialogContext';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { BodyCorporate } from '../types';
import { localToday } from '../utils/dates';
import { accountsRequestChanges, getAccountsRequest, getReplacedYear, suggestFinancialsDate } from '../utils/meetings';

const longDate = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' });

/** Tells accounts when the financial statements are needed for a booked AGM. */
const AskAccountsModal: React.FC<{
  complexName: string;
  agmDate: string;
  yearEnd: Date;
  initialDate: string;
  initialNotes: string;
  changing: boolean;
  onSave: (neededBy: string, notes: string) => Promise<void>;
  onClose: () => void;
}> = ({ complexName, agmDate, yearEnd, initialDate, initialNotes, changing, onSave, onClose }) => {
  const [neededBy, setNeededBy] = useState(initialDate);
  const [notes, setNotes] = useState(initialNotes);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const problem = !neededBy ? 'Enter the date you need them by.'
    : neededBy < localToday() ? 'This date has already passed.'
    : neededBy > agmDate ? 'This is after the AGM.' : '';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (problem || busy.current) return;
    busy.current = true; // a double click must not send it twice
    setSaving(true);
    try { await onSave(neededBy, notes.trim()); } finally { busy.current = false; setSaving(false); }
  };

  return (
    <div className="fixed inset-0 !mt-0 z-[70] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={onClose}>
      <form role="dialog" aria-modal="true" aria-label="Ask accounts for the financial statements" onSubmit={submit} onClick={e => e.stopPropagation()}
        onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); onClose(); } }}
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-md max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h2 className="text-base font-bold text-slate-800 dark:text-white">{changing ? 'Change the date needed' : 'Ask accounts for the financial statements'}</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">{complexName}, AGM on {longDate(agmDate)}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"><X size={16} /></button>
        </div>
        <div className="px-6 py-5 space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300 flex items-start gap-2"><FileText size={15} className="mt-0.5 flex-shrink-0 text-pink-600 dark:text-pink-400" /> For the financial year ending {yearEnd.toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' })}. Accounts will see this in Financial, FYE Schedule.</p>
          <div className="space-y-1.5">
            <label htmlFor="ask-accounts-date" className="text-sm font-semibold text-slate-700 dark:text-slate-200">Needed by</label>
            <input id="ask-accounts-date" type="date" autoFocus value={neededBy} onChange={e => setNeededBy(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-400" />
            {problem && <p role="alert" className="text-[13px] font-semibold text-red-700 dark:text-red-400">{problem}</p>}
            {changing && !problem && neededBy !== initialDate && <p className="text-[13px] text-slate-500 dark:text-slate-400">Accounts will be asked to confirm the new date.</p>}
          </div>
          <div className="space-y-1.5">
            <label htmlFor="ask-accounts-notes" className="text-sm font-semibold text-slate-700 dark:text-slate-200">Notes for accounts (optional)</label>
            <textarea id="ask-accounts-notes" rows={3} value={notes} onChange={e => setNotes(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-400 resize-none" />
          </div>
        </div>
        <div className="flex gap-2 px-6 py-4 border-t border-slate-100 dark:border-slate-800">
          <button type="button" onClick={onClose} className="flex-1 px-4 py-2 text-sm font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">Cancel</button>
          <button type="submit" disabled={!!problem || saving} className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-bold rounded-lg bg-pink-600 text-white hover:bg-pink-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"><Send size={14} /> {saving ? 'Saving…' : changing ? 'Save new date' : 'Ask accounts'}</button>
        </div>
      </form>
    </div>
  );
};

/** Asks first when a request for a new year would replace statements from another year. */
export const useConfirmReplacedYear = () => {
  const { confirm } = useDialog();
  return async (bc: BodyCorporate, year: number): Promise<boolean> => {
    const other = getReplacedYear(bc, year);
    return !other || confirm({
      title: `Replace the ${other} financial statements request?`,
      message: `Accounts ${bc.agmCycleFinancialsStatus === 'done' ? 'have finished' : 'are still working on'} the ${other} statements for ${bc.name}, and that AGM has not been held. The FYE Schedule keeps one year at a time, so asking for ${year} replaces it.`,
      confirmLabel: `Ask for ${year}`,
    });
  };
};

/** Opens the form for one booked AGM and saves the request straight away. */
export const useAskAccounts = () => {
  const { complexes, patchComplex, addActionComment, systemSettings } = useData();
  const { user } = useAuth();
  const { showToast } = useToast();
  const confirmReplacedYear = useConfirmReplacedYear();
  const [target, setTarget] = useState<{ bcId: string; meetingId: string } | null>(null);
  const bc = complexes.find(c => c.id === target?.bcId);
  const meeting = bc?.meetings?.find(m => m.id === target?.meetingId);
  const request = bc && meeting ? getAccountsRequest(bc, meeting) : null;

  const save = async (neededBy: string, notes: string) => {
    if (!bc || !request || !user) return;
    // Accounts may have started a moment ago, so check the saved record, not the copy on screen.
    let live: BodyCorporate;
    try {
      const saved = (await getDoc(doc(db, 'complexes', bc.id))).data();
      if (!saved) throw new Error('missing');
      live = { ...saved, id: bc.id, meetings: bc.meetings } as BodyCorporate;
    } catch { showToast('This was not saved. Check your internet connection and try again.', 'error'); return; }
    if (!await confirmReplacedYear(live, request.year)) return;
    const changes = accountsRequestChanges(live, request.year, neededBy, notes);
    if (!Object.keys(changes).length) {
      showToast('Accounts have already started these financial statements, so nothing was changed.', 'info');
      setTarget(null);
      return;
    }
    // On a failed save the window stays open with what was typed. patchComplex has already told the person.
    try { await patchComplex(live, changes); } catch { return; }
    setTarget(null);
    showToast(`${bc.name}: accounts asked for the financial statements by ${longDate(neededBy)}.`, 'success');
    try { await addActionComment(`fin-ask-${Date.now()}`, bc.id, `Accounts asked for the ${request.year} financial statements by ${longDate(neededBy)}.`, user); }
    catch { showToast('Accounts were asked, but the History entry was not saved.', 'error'); }
  };

  return {
    openAskAccounts: (bcId: string, meetingId: string) => setTarget({ bcId, meetingId }),
    askAccountsModal: bc && meeting && request && !request.started
      ? <AskAccountsModal key={bc.id + meeting.id} complexName={bc.name} agmDate={meeting.date} yearEnd={request.yearEnd} changing={request.requested}
          initialDate={request.requested ? bc.agmCycleFinancialsNeededBy! : suggestFinancialsDate(bc, request.yearEnd, systemSettings, meeting.date)}
          initialNotes={request.requested ? bc.agmCycleFinancialsNotes || '' : ''} onSave={save} onClose={() => setTarget(null)} />
      : null,
  };
};
