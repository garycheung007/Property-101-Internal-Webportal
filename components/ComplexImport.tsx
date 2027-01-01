import React, { useMemo, useState } from 'react';
import { CheckCircle2, Download, FileText, Loader2, Upload } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useData } from '../contexts/DataContext';
import { useDialog } from '../contexts/DialogContext';
import { BodyCorporate } from '../types';
import { decodeCsv, IMPORT_COLUMNS, parseCsv, planImport, planUnits, showCell, toCsv, UNIT_HEADERS } from '../utils/complexImport';
import { localToday } from '../utils/dates';

const CARD = 'bg-white dark:bg-slate-900 p-6 rounded-2xl border dark:border-slate-800 shadow-sm space-y-5';
const NOTE = 'text-[12px] text-slate-500 dark:text-slate-400';
const HEADING = 'text-[12px] font-bold text-slate-500 dark:text-slate-400';
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const download = (name: string, rows: string[][]) => {
  const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8;' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}-${localToday()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
};

const FileButton: React.FC<{ label: string; onFile: (rows: string[][], oldFormat: boolean) => void }> = ({ label, onFile }) => (
  <label className="flex items-center justify-center gap-2 w-full p-3 border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl cursor-pointer hover:border-pink-500 hover:bg-pink-50 dark:hover:bg-pink-900/10 focus-within:ring-2 focus-within:ring-pink-500 transition-all">
    <Upload size={15} className="text-slate-500 dark:text-slate-400" />
    <span className="text-xs font-bold text-slate-600 dark:text-slate-300">Choose CSV file</span>
    <input
      type="file" accept=".csv" aria-label={label} className="sr-only"
      onChange={async e => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        const { text, oldFormat } = decodeCsv(await file.arrayBuffer());
        onFile(parseCsv(text), oldFormat);
      }}
    />
  </label>
);

const OldFormatNote: React.FC = () => (
  <p className="p-3 rounded-xl border bg-amber-50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/30 text-xs text-amber-800 dark:text-amber-400">This file was not saved as "CSV UTF-8", so check any names with macrons (ā, ē, ō). Excel may have changed them to a plain letter or a question mark.</p>
);

const Messages: React.FC<{ title: string; items: string[]; tone: 'red' | 'amber' }> = ({ title, items, tone }) => items.length === 0 ? null : (
  <div className={`p-3 rounded-xl border ${tone === 'red' ? 'bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-900/30 text-red-700 dark:text-red-400' : 'bg-amber-50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/30 text-amber-800 dark:text-amber-400'}`}>
    <p className="text-xs font-bold">{title} ({items.length})</p>
    <ul className="mt-1.5 max-h-40 overflow-y-auto space-y-1 text-xs">{items.map((t, i) => <li key={i} className="break-words">{t}</li>)}</ul>
  </div>
);

const Result: React.FC<{ text: string; failed: boolean }> = ({ text, failed }) => !text ? null : (
  <p role="status" className={`p-3 rounded-xl border text-xs font-bold ${failed ? 'bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-900/30 text-red-700 dark:text-red-400' : 'bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/30 text-emerald-700 dark:text-emerald-400'}`}>{text}</p>
);

const toggle = (set: Set<string>, id: string): Set<string> => { const next = new Set(set); if (!next.delete(id)) next.add(id); return next; };

/** A tick list. `ticked` holds the ids to apply. */
const PickList: React.FC<{ title: string; rows: { id: string; content: React.ReactNode }[]; ticked: Set<string>; onChange: (next: Set<string>) => void }> = ({ title, rows, ticked, onChange }) => {
  if (!rows.length) return null;
  const all = rows.every(r => ticked.has(r.id));
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className={HEADING}>{title} ({rows.length})</p>
        <button type="button" onClick={() => { const next = new Set(ticked); rows.forEach(r => all ? next.delete(r.id) : next.add(r.id)); onChange(next); }} className="text-[12px] font-bold text-pink-600 dark:text-pink-400 hover:underline">{all ? 'Untick all' : 'Tick all'}</button>
      </div>
      <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
        {rows.map(r => (
          <label key={r.id} className={`flex items-start gap-2.5 rounded-xl p-3 border cursor-pointer ${ticked.has(r.id) ? 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700' : 'bg-white dark:bg-slate-900/50 border-slate-200 dark:border-slate-700'}`}>
            <input type="checkbox" checked={ticked.has(r.id)} onChange={() => onChange(toggle(ticked, r.id))} className="mt-0.5 accent-pink-600 shrink-0" />
            <div className="flex-1 min-w-0 text-xs text-slate-700 dark:text-slate-300">{r.content}</div>
          </label>
        ))}
      </div>
    </div>
  );
};

const ApplyButton: React.FC<{ label: string; busy: boolean; disabled: boolean; onClick: () => void }> = ({ label, busy, disabled, onClick }) => (
  <button type="button" onClick={onClick} disabled={busy || disabled} className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold rounded-xl transition-colors">
    {busy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />} {label}
  </button>
);
const DownloadButton: React.FC<{ label: string; onClick: () => void }> = ({ label, onClick }) => (
  <button type="button" onClick={onClick} className="flex items-center gap-2 px-4 py-2.5 bg-pink-600 hover:bg-pink-700 text-white text-xs font-bold rounded-xl transition-colors"><Download size={14} /> {label}</button>
);

// ── Complex details ─────────────────────────────────────────────────────────

export const ComplexDetailsImport: React.FC = () => {
  const { complexes, bulkUpdateComplexes, addComplexes } = useData();
  const { user } = useAuth();
  const { confirm } = useDialog();
  const [rows, setRows] = useState<string[][] | null>(null);
  const [oldFormat, setOldFormat] = useState(false);
  const [fillBlanksOnly, setFillBlanksOnly] = useState(true);
  const [levyPast, setLevyPast] = useState<'' | 'done' | 'chase'>('');
  // What the admin unticked, so a changed option or a colleague's save never loses the choice.
  const [left, setLeft] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState({ text: '', failed: false });

  const plan = useMemo(() => rows && planImport(rows, complexes, { fillBlanksOnly, levyPast, userName: user?.name || '' }), [rows, complexes, fillBlanksOnly, levyPast, user?.name]);
  const updates = plan?.updates.filter(u => !left.has(u.id)) || [];
  const created = plan?.created.filter(c => !left.has(c.id)) || [];
  const ids = [...(plan?.updates || []), ...(plan?.created || [])].map(r => r.id);
  const ticked = new Set(ids.filter(id => !left.has(id)));
  const pick = (next: Set<string>) => setLeft(new Set([...[...left].filter(id => !ids.includes(id)), ...ids.filter(id => !next.has(id))]));

  const apply = async () => {
    const parts = [updates.length && `update ${plural(updates.length, 'complex', 'complexes')}`, created.length && `create ${plural(created.length, 'new complex', 'new complexes')}`].filter(Boolean).join(' and ');
    const replaced = updates.reduce((n, u) => n + u.changes.filter(c => c.oldValue !== '(blank)').length, 0);
    const message = `This will ${parts}.${replaced ? ` ${plural(replaced, 'saved detail')} will be replaced.` : ''}`;
    if (!await confirm({ title: 'Import this file?', message, confirmLabel: 'Import' })) return;
    setBusy(true);
    let saved = '';
    try {
      if (updates.length) {
        await bulkUpdateComplexes(updates.map(u => ({ id: u.id, ...u.updates })));
        saved = `${plural(updates.length, 'complex', 'complexes')} updated`;
        // If adding the new complexes fails, trying again must not touch these a second time.
        setLeft(prev => new Set([...prev, ...updates.map(u => u.id)]));
      }
      if (created.length) {
        await addComplexes(created.map((c, i) => ({
          id: `bc_${Date.now()}_${i}`, bcNumber: c.bcNumber, name: c.name, address: c.address, units: 0, managerName: '',
          managementFee: 0, financialYearEnd: '', insuranceExpiry: '', meetings: [], ...c.data,
        } as BodyCorporate)));
        saved = [saved, `${plural(created.length, 'new complex', 'new complexes')} created`].filter(Boolean).join(', ');
      }
      setResult({ text: `${saved}.`, failed: false });
      setRows(null);
    } catch {
      setResult({ text: `${saved ? `${saved}, but the rest was not saved.` : updates.length > 400 ? 'The import did not finish, so some complexes may not be saved.' : 'Nothing was saved.'} Check your connection and press the button again.`, failed: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={CARD}>
      <h2 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2"><FileText size={18} className="text-pink-600 dark:text-pink-400" /> Complex details</h2>
      <p className="text-xs text-slate-500 dark:text-slate-400">Download the list, fill it in with Excel, save it as "CSV UTF-8" and upload it here. Nothing changes until you check the list below and apply it. Blank cells are ignored. A row with no ID and a new BC Number adds a complex.</p>
      <div>
        <DownloadButton label="Download complexes" onClick={() => download('complexes', [['ID', ...IMPORT_COLUMNS.map(c => c.header)], ...complexes.map(bc => [bc.id, ...IMPORT_COLUMNS.map(c => showCell(bc, c))])])} />
        <p className={`${NOTE} mt-1.5`}>{plural(complexes.length, 'complex', 'complexes')}, {IMPORT_COLUMNS.length + 1} columns</p>
      </div>
      <div className="border-t dark:border-slate-800 pt-5 space-y-3">
        <fieldset disabled={busy} className="min-w-0 space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
          <legend className={`${HEADING} mb-1.5`}>Import</legend>
          <label className="flex items-start gap-2 cursor-pointer"><input type="radio" name="import-mode" className="mt-0.5 accent-pink-600" checked={fillBlanksOnly} onChange={() => setFillBlanksOnly(true)} /> Fill blanks only. Details already saved stay as they are</label>
          <label className="flex items-start gap-2 cursor-pointer"><input type="radio" name="import-mode" className="mt-0.5 accent-pink-600" checked={!fillBlanksOnly} onChange={() => setFillBlanksOnly(false)} /> Also replace saved details with the ones in the file</label>
        </fieldset>
        <FileButton label="Choose the complex details CSV file" onFile={(r, old) => { setRows(r); setOldFormat(old); setLeft(new Set()); setLevyPast(''); setResult({ text: '', failed: false }); }} />
        <p className={NOTE}>Dates: 31/03/2027. Year start and end: 31-Mar. Levy due dates: 1 Nov 2026, 1 Feb 2027.</p>
        <Result {...result} />
        {plan && (
          <div className="space-y-4">
            {oldFormat && <OldFormatNote />}
            <Messages title="Left out, please check" items={plan.problems} tone="red" />
            <Messages title="Possible duplicates, not added" items={plan.duplicates} tone="amber" />
            {plan.kept > 0 && <p className={NOTE}>{plural(plan.kept, 'cell')} left alone because the portal already has a different detail.</p>}
            {!ids.length && <p className="text-xs text-slate-600 dark:text-slate-300">There is nothing to import from this file.</p>}
            <PickList title="Updates" ticked={ticked} onChange={pick} rows={plan.updates.map(u => ({ id: u.id, content: (
              <>
                <p className="font-bold">{u.name} <span className="font-normal text-slate-500 dark:text-slate-400">· {u.bcNumber}</span></p>
                <ul className="mt-1.5 space-y-1 text-[12px]">
                  {u.changes.map(c => <li key={c.field} className="break-words"><span className="text-slate-500 dark:text-slate-400">{c.field}:</span> {c.oldValue} → <strong>{c.newValue}</strong></li>)}
                </ul>
              </>
            ) }))} />
            <PickList title="New complexes" ticked={ticked} onChange={pick} rows={plan.created.map(c => ({ id: c.id, content: <p><strong>{c.name || '(no name)'}</strong>{[c.bcNumber, c.address].filter(Boolean).map(t => ` · ${t}`)}</p> }))} />
            {plan.asksAboutLevies && (
              <fieldset disabled={busy} className="min-w-0 space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                <legend className="font-bold mb-1.5">Some levy dates in this file have passed. Do they need following up?</legend>
                <label className="flex items-center gap-2"><input type="radio" name="import-levies" className="accent-pink-600" checked={levyPast === 'done'} onChange={() => setLevyPast('done')} /> No, nothing to follow up</label>
                <label className="flex items-center gap-2"><input type="radio" name="import-levies" className="accent-pink-600" checked={levyPast === 'chase'} onChange={() => setLevyPast('chase')} /> Yes, show them on the Dashboard</label>
              </fieldset>
            )}
            {ids.length > 0 && <ApplyButton label={`Apply ${plural(updates.length + created.length, 'row')}`} busy={busy} disabled={!ticked.size || (plan.asksAboutLevies && !levyPast)} onClick={apply} />}
          </div>
        )}
      </div>
    </div>
  );
};

// ── Unit lists ──────────────────────────────────────────────────────────────

export const UnitListsImport: React.FC = () => {
  const { complexes, bulkUpdateComplexes } = useData();
  const { confirm } = useDialog();
  const [rows, setRows] = useState<string[][] | null>(null);
  const [oldFormat, setOldFormat] = useState(false);
  const [choice, setChoice] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState({ text: '', failed: false });

  const plan = useMemo(() => rows && planUnits(rows, complexes), [rows, complexes]);
  const lists = plan?.lists || [];
  // A list that would replace a saved one starts unticked.
  const ticked = new Set(lists.filter(l => choice[l.id] ?? l.saved === 0).map(l => l.id));
  const chosen = lists.filter(l => ticked.has(l.id));

  const apply = async () => {
    const replacing = chosen.filter(l => l.saved > 0);
    const message = `This will save unit lists for ${plural(chosen.length, 'complex', 'complexes')}.${replacing.length ? ` It replaces the saved list for ${replacing.map(l => l.name).join(', ')}.` : ''}`;
    if (!await confirm({ title: 'Import these unit lists?', message, confirmLabel: 'Import' })) return;
    setBusy(true);
    try {
      await bulkUpdateComplexes(chosen.map(l => ({ id: l.id, unitRegister: l.units, unitRegisterEqualDefault: false })));
      setResult({ text: `Unit lists saved for ${plural(chosen.length, 'complex', 'complexes')}.`, failed: false });
      setRows(null);
    } catch {
      setResult({ text: 'The unit lists were not saved. Check your connection and press the button again.', failed: true });
    } finally {
      setBusy(false);
    }
  };

  const template = () => download('unit-lists', [UNIT_HEADERS, ...complexes.filter(c => !c.isArchived && c.type !== 'Incorporated Society').flatMap(c =>
    c.unitRegister?.length ? c.unitRegister.map(u => [c.bcNumber || '', c.name, u.unitNumber, String(u.utilityInterest)]) : [[c.bcNumber || '', c.name, '', '']])]);

  return (
    <div className={CARD}>
      <h2 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2"><FileText size={18} className="text-pink-600 dark:text-pink-400" /> Unit lists</h2>
      <p className="text-xs text-slate-500 dark:text-slate-400">Add the units and utility interests for many complexes at once. Disclosures use them to work out each unit's levy. Use one row per unit, with the whole list for each complex, and save it as "CSV UTF-8".</p>
      <DownloadButton label="Download unit lists" onClick={template} />
      <div className="border-t dark:border-slate-800 pt-5 space-y-3">
        <FileButton label="Choose the unit lists CSV file" onFile={(r, old) => { setRows(r); setOldFormat(old); setChoice({}); setResult({ text: '', failed: false }); }} />
        <p className={NOTE}>Columns: {UNIT_HEADERS.join(', ')}.</p>
        <Result {...result} />
        {plan && (
          <div className="space-y-4">
            {oldFormat && <OldFormatNote />}
            <Messages title="Left out, please check" items={plan.problems} tone="red" />
            {!lists.length && <p className="text-xs text-slate-600 dark:text-slate-300">There are no new unit lists in this file.</p>}
            <PickList title="Unit lists" ticked={ticked} onChange={next => setChoice(Object.fromEntries(lists.map(l => [l.id, next.has(l.id)])))} rows={lists.map(l => ({ id: l.id, content: (
              <>
                <p className="font-bold">{l.name} <span className="font-normal text-slate-500 dark:text-slate-400">· {l.bcNumber}</span></p>
                <p className="mt-1">{plural(l.units.length, 'unit')}, total utility interest {l.total.toLocaleString('en-NZ')}</p>
                {l.expected !== l.units.length && <p className="mt-1 font-bold text-amber-700 dark:text-amber-400">{l.expected ? `The portal says this complex has ${plural(l.expected, 'unit')}.` : 'The portal has no unit count for this complex.'}</p>}
                {l.saved > 0 && <p className="mt-1 font-bold text-amber-700 dark:text-amber-400">Replaces the saved list of {plural(l.saved, 'unit')}.</p>}
              </>
            ) }))} />
            {lists.length > 0 && <ApplyButton label={`Save ${plural(chosen.length, 'unit list')}`} busy={busy} disabled={!chosen.length} onClick={apply} />}
          </div>
        )}
      </div>
    </div>
  );
};
