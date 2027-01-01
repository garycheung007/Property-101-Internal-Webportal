import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useBlocker } from 'react-router-dom';
import { CalendarCheck, CheckCircle2, Download, Lock, Save, Search } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useData } from '../contexts/DataContext';
import { useDialog } from '../contexts/DialogContext';
import { useToast } from '../contexts/ToastContext';
import { useAgmHeld } from '../components/AgmHeldModal';
import { BodyCorporate } from '../types';
import { useDashboardManager } from '../utils/dashboardFilter';
import { localToday, parseDate, toLocalISO } from '../utils/dates';
import { getInsuranceJob } from '../utils/insurance';
import { getAgmCycle } from '../utils/schedules';
import { getWaterArrangement } from '../utils/waterCharges';
import { DETAILS, DetailId, Draft, detailLabel, draftChanges, draftProblem, getMissingDetails, hasPastLevyDates, isTouched, levyYearKnown, longDate, startDraft, withTypedYear } from '../utils/missingDetails';

const PAGE_SIZE = 20;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const BOX = 'w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-400';
const NOTE = 'text-[13px] text-slate-500 dark:text-slate-400';
const sameName = (a?: string, b?: string) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();

const Labelled: React.FC<{ label: string; children: React.ReactElement }> = ({ label, children }) => (
  <label className="block space-y-1 text-[13px] text-slate-600 dark:text-slate-300"><span>{label}</span>{children}</label>
);

/** The boxes for one missing detail. */
const DetailFields: React.FC<{ bc: BodyCorporate; id: DetailId; draft: Draft; set: (changes: Partial<Draft>) => void; onAgmHeld: () => void }> = ({ bc, id, draft, set, onAgmHeld }) => {
  const { contractors, systemSettings } = useData();
  const names = (category: string) => contractors.filter(c => c.category === category).map(c => c.name).sort();
  const choice = (key: 'broker' | 'underwriter', category: string, saved?: string) => (
    <>
      <select aria-label={detailLabel(id)} className={BOX} value={draft[key]} onChange={e => set({ [key]: e.target.value })}>
        <option value="">Choose…</option>
        {names(category).map(n => <option key={n} value={n}>{n}</option>)}
      </select>
      {saved && <p className={NOTE}>Saved now: {saved}, which is not on the Contractors page.</p>}
    </>
  );

  switch (id) {
    case 'insurance': {
      const old = parseDate(bc.insuranceExpiry);
      const ticked = Object.values(bc.insuranceWorkflowProgress || {}).some(t => t?.completed) ? getInsuranceJob(bc, systemSettings.insuranceSettings) : null;
      return (
        <>
          <input type="date" aria-label="New insurance expiry date" className={BOX} value={draft.insurance} onChange={e => set({ insurance: e.target.value })} />
          <p className={NOTE}>{old ? `Expired ${longDate(old)}. Enter the date on the new policy.` : bc.insuranceExpiry ? `Saved now: ${bc.insuranceExpiry}` : 'Nothing saved yet.'}</p>
          {old && ticked && ticked.done > 0 && <p className={NOTE}>{ticked.done} of {ticked.total} renewal steps are done. Saving clears them and starts next year's checklist.</p>}
        </>
      );
    }
    case 'agm': {
      const alert = getAgmCycle(bc)?.alert;
      return (
        <>
          <button type="button" onClick={onAgmHeld} className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"><CalendarCheck size={15} /> Already held</button>
          <p className={NOTE}>No AGM recorded for the year ended {alert && longDate(alert.yearEnd)}. If it has not been held, use Start AGM on the Dashboard.</p>
        </>
      );
    }
    case 'yearEnd': {
      const saved = [bc.financialYearStart, bc.financialYearEnd].filter(Boolean).join(' to ');
      return (
        <>
          <div className="flex gap-2">
            <select aria-label="Year end day" className={BOX} value={draft.yearDay} onChange={e => set({ yearDay: e.target.value })}>
              <option value="">Day</option>{Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
            </select>
            <select aria-label="Year end month" className={BOX} value={draft.yearMonth} onChange={e => set({ yearMonth: e.target.value })}>
              <option value="">Month</option>{MONTHS.map((m, i) => <option key={m} value={i}>{m}</option>)}
            </select>
          </div>
          <p className={NOTE}>{saved ? `Saved now: ${saved}. ` : ''}The year start is set to the day after.</p>
        </>
      );
    }
    case 'water': {
      const options = systemSettings.waterRateOptions ?? ['Water rate not included in levy — unit has its own meter'];
      const all = draft.water && !options.includes(draft.water) ? [draft.water, ...options] : options;
      return (
        <>
          <select aria-label="Water option" className={BOX} value={draft.water} onChange={e => set({ water: e.target.value })}>
            <option value="">Choose…</option>{all.filter(Boolean).map(o => <option key={o} value={o}>{o}</option>)}
          </select>
          {getWaterArrangement(draft.water) === 'agent' && (
            <select aria-label="Utility agent" className={BOX} value={draft.waterAgent} onChange={e => set({ waterAgent: e.target.value })}>
              <option value="">Choose the utility agent…</option>{contractors.filter(c => c.category === 'Utility').map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
        </>
      );
    }
    case 'levies': {
      if (!levyYearKnown(withTypedYear(bc, draft))) return <p className={NOTE}>The financial year end is needed first, so the dates go in the right year.</p>;
      const dates = draft.levyDates;
      const started = parseDate(bc.managementStartDate);
      const beforeUs = !!started && dates.some(d => { const due = parseDate(d); return !!due && due < started; });
      const first = parseDate(dates[0]);
      const setCount = (count: string) => set({ levyCount: count, levyDates: Array.from({ length: parseInt(count) || 0 }, (_, i) => dates[i] || '') });
      const fillMonthly = () => first && set({ levyDates: dates.map((_, i) => {
        const lastDay = new Date(first.getFullYear(), first.getMonth() + i + 1, 0).getDate();
        return toLocalISO(new Date(first.getFullYear(), first.getMonth() + i, Math.min(first.getDate(), lastDay)));
      }) });
      return (
        <>
          <select aria-label="Instalments each year" className={BOX} value={draft.levyCount} onChange={e => setCount(e.target.value)}>
            <option value="">Instalments each year…</option>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
          </select>
          {dates.length > 0 && (
            <div className="grid grid-cols-2 gap-2">
              {dates.map((d, i) => <input key={i} type="date" aria-label={`Levy ${i + 1} due date`} className={BOX} value={d} onChange={e => set({ levyDates: dates.map((x, j) => j === i ? e.target.value : x) })} />)}
            </div>
          )}
          {dates.length > 2 && first && <button type="button" onClick={fillMonthly} className="text-[13px] font-semibold text-pink-700 dark:text-pink-400 hover:underline">Fill monthly from the first date</button>}
          {hasPastLevyDates(draft) && (
            <fieldset className="space-y-1">
              <legend className="text-[13px] text-slate-600 dark:text-slate-300">Do the levies already due need following up?</legend>
              {([['done', 'No, nothing to follow up'], ['chase', 'Yes, show them on the Dashboard']] as const).map(([value, label]) => (
                <label key={value} className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
                  <input type="radio" name={`past-${bc.id}`} className="accent-pink-600" checked={draft.levyPast === value} onChange={() => set({ levyPast: value })} /> {label}
                </label>
              ))}
              {draft.levyPast === 'chase' && beforeUs && <p className={NOTE}>Levies due before we started managing ({longDate(started!)}) are not shown.</p>}
            </fieldset>
          )}
          {bc.levyDueDates && !startDraft(bc).levyDates.some(Boolean) && <p className={NOTE}>Saved now: {bc.levyDueDates}</p>}
          {!bc.levyDueDates && !startDraft(bc).levyDates.some(Boolean) && (bc.levyDueDateSchedule || []).length > 0 && <p className={NOTE}>Saved now: {bc.levyDueDateSchedule!.map(e => `${e.day} ${MONTHS[e.month - 1]}${e.year ? ` ${e.year}` : ''}`).join(', ')}</p>}
        </>
      );
    }
    case 'balances':
      return (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <Labelled label="Operating fund"><input inputMode="decimal" className={BOX} placeholder="0.00" value={draft.operating} onChange={e => set({ operating: e.target.value })} /></Labelled>
            <Labelled label="Reserve fund"><input inputMode="decimal" className={BOX} placeholder="0.00" value={draft.reserve} onChange={e => set({ reserve: e.target.value })} /></Labelled>
          </div>
          <Labelled label="Balances as at"><input type="date" max={localToday()} className={BOX} value={draft.asAt} onChange={e => set({ asAt: e.target.value })} /></Labelled>
        </div>
      );
    case 'ltmp': {
      const completed = parseDate(bc.ltmpCompletedDate);
      const iso = completed && toLocalISO(completed);
      return (
        <>
          <input type="date" aria-label="Date of the last maintenance plan" max={localToday()} className={BOX} value={draft.ltmp} onChange={e => set({ ltmp: e.target.value })} />
          {iso && iso <= localToday() && draft.ltmp !== iso && <button type="button" onClick={() => set({ ltmp: iso })} className="text-[13px] font-semibold text-pink-700 dark:text-pink-400 hover:underline text-left">Use the completed date on record, {longDate(completed!)}</button>}
        </>
      );
    }
    case 'broker': return choice('broker', 'Insurance Broker', bc.insuranceBroker);
    case 'underwriter': return choice('underwriter', 'Insurance Underwriter', bc.insuranceUnderwriter);
    case 'bank':
      return (
        <div className="space-y-2">
          <input aria-label="Account name" placeholder="Account name" className={BOX} value={draft.bankName} onChange={e => set({ bankName: e.target.value })} />
          <input aria-label="Account number" placeholder="02-0108-0123456-000" className={BOX} value={draft.bankNumber} onChange={e => set({ bankNumber: e.target.value })} />
        </div>
      );
    case 'budget':
      return <input inputMode="decimal" aria-label="Annual budget" placeholder="85000.00" className={BOX} value={draft.budget} onChange={e => set({ budget: e.target.value })} />;
  }
};

const ComplexRow: React.FC<{
  bc: BodyCorporate;
  details: DetailId[];
  locked: DetailId[];
  onTyping: (id: string, typing: boolean) => void;
  onAgmHeld: (bc: BodyCorporate) => void;
}> = ({ bc, details, locked, onTyping, onAgmHeld }) => {
  const { patchComplex, addActionComment } = useData();
  const { user } = useAuth();
  const { showToast } = useToast();
  const [edits, setEdits] = useState<Partial<Draft>>({});
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const draft: Draft = { ...startDraft(bc), ...edits };
  const typed = details.filter(id => isTouched(bc, id, draft));
  const problems = typed.map(id => [id, draftProblem(bc, id, draft)] as const).filter(([, p]) => p);
  const typing = typed.length > 0;
  useEffect(() => { onTyping(bc.id, typing); }, [typing]);
  useEffect(() => () => onTyping(bc.id, false), []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!typing || problems.length || busy.current || !user) return;
    busy.current = true;
    setSaving(true);
    try {
      const parts = typed.map(id => draftChanges(bc, id, draft, user.name));
      await patchComplex(bc, Object.assign({}, ...parts.map(p => p.changes)));
      setEdits({});
      showToast(`${bc.name}: ${typed.map(detailLabel).join(', ')} saved.`, 'success');
      try { await addActionComment(`details-${Date.now()}`, bc.id, parts.map(p => p.log).join(' '), user); }
      catch { showToast('The details were saved, but the History entry was not.', 'error'); }
    } catch { /* patchComplex has already told the person; what was typed stays */ }
    finally { busy.current = false; setSaving(false); }
  };

  return (
    <form onSubmit={save} aria-label={bc.name} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <Link to={`/complexes?id=${bc.id}`} className="text-base font-bold text-slate-800 dark:text-white hover:underline">{bc.name}</Link>
        <span className={NOTE}>{bc.bcNumber}{bc.managerName ? ` · ${bc.managerName}` : ''}</span>
      </div>
      {details.length > 0 && (
        <fieldset disabled={saving} className="min-w-0 grid sm:grid-cols-2 xl:grid-cols-3 gap-x-6 gap-y-5 mt-4">
          {details.map(id => {
            const problem = problems.find(([p]) => p === id)?.[1];
            return (
              <div key={id} role="group" aria-label={detailLabel(id)} className="space-y-2 min-w-0">
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">{detailLabel(id)}</p>
                <DetailFields bc={bc} id={id} draft={draft} set={changes => setEdits(prev => ({ ...prev, ...changes }))} onAgmHeld={() => onAgmHeld(bc)} />
                {problem && <p role="alert" className="text-[13px] font-semibold text-red-700 dark:text-red-400">{problem}</p>}
              </div>
            );
          })}
        </fieldset>
      )}
      {locked.length > 0 && <p className={`${NOTE} flex items-start gap-1.5 mt-4`}><Lock size={13} className="mt-0.5 flex-shrink-0" /> <span>Ask an admin to enter: {locked.map(detailLabel).join(', ')}</span></p>}
      {typing && (
        <div className="flex items-center justify-end gap-2 mt-4 pt-4 border-t border-slate-100 dark:border-slate-800">
          <button type="button" disabled={saving} onClick={() => setEdits({})} className="px-4 py-2 text-sm font-semibold rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">Clear</button>
          <button type="submit" disabled={problems.length > 0 || saving} className="flex items-center gap-1.5 px-4 py-2 text-sm font-bold rounded-lg bg-pink-600 text-white hover:bg-pink-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"><Save size={15} /> {saving ? 'Saving…' : 'Save'}</button>
        </div>
      )}
    </form>
  );
};

const MissingDetails: React.FC = () => {
  const { complexes, contractors, managers, loading, meetingsLoaded } = useData();
  const { hasPermission } = useAuth();
  const { confirm } = useDialog();
  const [manager, setManager] = useDashboardManager();
  const [only, setOnly] = useState<DetailId | 'all'>('all');
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(PAGE_SIZE);
  const [discards, setDiscards] = useState(0); // a new number gives every complex fresh boxes
  const { openAgmHeld, agmHeldModal } = useAgmHeld();
  const canEdit = (id: DetailId) => hasPermission(DETAILS.find(d => d.id === id)!.permission);

  // Leaving with something typed asks first.
  const typing = useRef(new Set<string>());
  const onTyping = (id: string, on: boolean) => { if (on) typing.current.add(id); else typing.current.delete(id); };
  const blocker = useBlocker(({ currentLocation, nextLocation }) => typing.current.size > 0 && currentLocation.pathname !== nextLocation.pathname);
  const okToDrop = async () => typing.current.size === 0 || await confirm({ title: 'Discard changes?', message: 'Some details you typed have not been saved.', confirmLabel: 'Discard', cancelLabel: 'Keep editing', danger: true });
  useEffect(() => {
    if (blocker.state === 'blocked') okToDrop().then(ok => ok ? blocker.proceed() : blocker.reset());
  }, [blocker.state]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (typing.current.size) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const rows = useMemo(() => complexes
    .filter(bc => !bc.isArchived && (!bc.pipelineStage || bc.pipelineStage === 'Live') && (manager === 'all' || sameName(bc.managerName, manager)))
    .map(bc => ({ bc, missing: getMissingDetails(bc, contractors, meetingsLoaded) }))
    .filter(r => r.missing.length > 0)
    .sort((a, b) => a.bc.name.localeCompare(b.bc.name, 'en-NZ', { numeric: true })), [complexes, contractors, meetingsLoaded, manager]);

  if (!hasPermission('view_complexes')) return <Navigate to="/" replace />;

  const counts = DETAILS.map(d => ({ ...d, count: rows.filter(r => r.missing.includes(d.id)).length })).filter(d => d.count > 0);
  const total = counts.reduce((n, d) => n + d.count, 0);
  const forAdmin = counts.filter(d => !canEdit(d.id)).reduce((n, d) => n + d.count, 0);
  const query = search.trim().toLowerCase();
  const visible = rows
    .filter(r => only === 'all' || r.missing.includes(only))
    .filter(r => !query || typing.current.has(r.bc.id) || r.bc.name.toLowerCase().includes(query) || (r.bc.bcNumber || '').toLowerCase().includes(query))
    .map(r => {
      const ids = only === 'all' ? r.missing : [only];
      return { bc: r.bc, details: ids.filter(canEdit), locked: ids.filter(id => !canEdit(id)) };
    })
    .sort((a, b) => Number(!a.details.length) - Number(!b.details.length));

  const change = async (apply: () => void) => {
    if (!await okToDrop()) return;
    if (typing.current.size) setDiscards(n => n + 1);
    apply();
    setShown(PAGE_SIZE);
  };

  const download = () => {
    const cell = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = [['Number', 'Complex', 'Manager', ...counts.map(d => d.label)], ...rows.map(r => [r.bc.bcNumber || '', r.bc.name, r.bc.managerName || '', ...counts.map(d => r.missing.includes(d.id) ? 'Missing' : '')])];
    const url = URL.createObjectURL(new Blob(['\uFEFF' + lines.map(l => l.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `missing-details-${localToday()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const chip = (active: boolean) => `px-3 py-1.5 text-[13px] font-semibold rounded-full border transition-colors ${active ? 'bg-pink-700 border-pink-700 text-white' : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'}`;

  return (
    <div className="space-y-5 max-w-7xl">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 dark:text-white">Missing Details</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Fill in what the documents and reminders need. Only details that are blank, unreadable or expired are shown.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Manager" className={`${BOX} !w-auto`} value={manager} onChange={e => { const value = e.target.value; void change(() => setManager(value)); }}>
            <option value="all">All managers</option>
            {[...new Set([...managers.map(m => m.name), ...(manager !== 'all' ? [manager] : [])])].map(m => <option key={m} value={m}>{m}</option>)}
          </select>
          <button onClick={download} disabled={!rows.length} className="flex items-center gap-1.5 px-3 py-2 text-sm font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"><Download size={15} /> Download list</button>
        </div>
      </div>

      {loading || !meetingsLoaded ? <p role="status" className={NOTE}>Loading…</p> : !rows.length ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center">
          <CheckCircle2 size={32} className="mx-auto text-emerald-700 dark:text-emerald-400" />
          <p className="mt-3 font-semibold text-slate-700 dark:text-slate-200">Nothing is missing.</p>
        </div>
      ) : (
        <>
          <p className="text-sm text-slate-700 dark:text-slate-200"><strong>{total}</strong> detail{total !== 1 ? 's' : ''} missing across <strong>{rows.length}</strong> complex{rows.length !== 1 ? 'es' : ''}.{forAdmin > 0 && ` ${forAdmin} of them need an admin.`}</p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Show one detail">
            <button onClick={() => void change(() => setOnly('all'))} aria-pressed={only === 'all'} className={chip(only === 'all')}>All</button>
            {counts.map(d => <button key={d.id} onClick={() => void change(() => setOnly(d.id))} aria-pressed={only === d.id} className={chip(only === d.id)}>{d.label} ({d.count})</button>)}
          </div>
          <div className="relative max-w-sm">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
            <input aria-label="Search complexes" placeholder="Search by name or number" className={`${BOX} pl-9`} value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          {visible.length === 0 && <p className={NOTE}>No complexes match.</p>}
          <div className="space-y-3">
            {/* A complex with something typed always stays on screen, so a search never loses it. */}
            {visible.filter((r, i) => i < shown || typing.current.has(r.bc.id)).map(r => (
              <ComplexRow key={`${r.bc.id}-${discards}`} bc={r.bc} details={r.details} locked={r.locked} onTyping={onTyping}
                onAgmHeld={bc => { const alert = getAgmCycle(bc)?.alert; if (alert) openAgmHeld(bc.id, toLocalISO(alert.yearEnd)); }} />
            ))}
          </div>
          {visible.length > shown && <button onClick={() => setShown(n => n + PAGE_SIZE)} className="w-full py-2.5 text-sm font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">Show more ({visible.length - shown} left)</button>}
        </>
      )}
      {agmHeldModal}
    </div>
  );
};

export default MissingDetails;
