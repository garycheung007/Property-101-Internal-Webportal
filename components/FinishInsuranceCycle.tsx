import React, { useState } from 'react';
import { CalendarRange, ShieldCheck } from 'lucide-react';
import { BodyCorporate } from '../types';
import { newExpiryProblem, suggestNextExpiry } from '../utils/insurance';

/** Asks for the new expiry date once every renewal step is done. Used by the Insurance tab and the Dashboard. */
const FinishInsuranceCycle: React.FC<{
  complex: BodyCorporate;
  onFinish: (newExpiry: string) => void | Promise<void>;
  onCancel: () => void;
}> = ({ complex, onFinish, onCancel }) => {
  const [expiry, setExpiry] = useState(() => suggestNextExpiry(complex));
  const [saving, setSaving] = useState(false);
  const problem = newExpiryProblem(complex, expiry);
  const finish = async () => {
    setSaving(true);
    try { await onFinish(expiry); } finally { setSaving(false); }
  };
  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 w-full max-w-sm shadow-2xl space-y-4">
      <div className="text-left">
        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1.5 flex items-center gap-1.5">
          <CalendarRange size={14} className="text-pink-600 dark:text-pink-400" /> New Expiry Date
        </label>
        <input
          type="date"
          aria-label="New expiry date"
          className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-3 text-sm focus:ring-2 focus:ring-pink-500 outline-none"
          value={expiry}
          onChange={e => setExpiry(e.target.value)}
        />
        {problem
          ? <p role="alert" className="text-[12px] font-bold text-red-700 dark:text-red-400 mt-2">{problem}</p>
          : <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-2">This sets the new date and clears the checklist for next year.</p>}
      </div>
      <div className="flex gap-2 pt-2">
        <button onClick={onCancel} className="flex-1 py-3 text-slate-500 dark:text-slate-400 font-bold text-xs hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl transition-colors">Not Yet</button>
        <button onClick={finish} disabled={!!problem || saving} className="flex-1 bg-pink-600 hover:bg-pink-700 disabled:opacity-40 disabled:cursor-not-allowed text-white py-3 rounded-xl font-bold text-sm shadow-lg flex items-center justify-center gap-2">
          <ShieldCheck size={16} /> {saving ? 'Saving…' : 'Finish Cycle'}
        </button>
      </div>
    </div>
  );
};

export default FinishInsuranceCycle;
