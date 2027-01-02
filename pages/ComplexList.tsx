
import React, { useMemo, useState, useEffect, useRef } from 'react';
import { useData } from '../contexts/DataContext';
import { useAuth } from '../contexts/AuthContext';
import { useSearchParams, useNavigate, Navigate, useBlocker } from 'react-router-dom';
import { useDialog } from '../contexts/DialogContext';
import {
    Search, ShieldCheck, ShieldAlert, X, Calendar, RefreshCw, Save,
    CheckCircle2, DollarSign, Clock, MapPin, History, Plus, Trash2,
    Database, Lock, MessageSquareMore, ToggleRight,
    ToggleLeft, Check, AlertCircle, MapPinHouse,
    User, Building, HardHat, Contact, Phone, Mail, ClipboardCheck,
    Briefcase, Shield, UserCircle, PartyPopper, CalendarRange, Sparkles,
    FileSignature, Activity, AlertOctagon, Info, Pencil, ChevronDown, ChevronRight, Droplets, Download, Edit2, Settings2,
    Hash, Upload, AlertTriangle, FileText
} from 'lucide-react';
import { BodyCorporate, Meeting, MeetingChecklistItem, ConflictEntry, MeetingDateSettings, PostMeetingField, UnitEntry } from '../types';
import { isWaterOnCharged } from '../utils/waterCharges';
import { DEFAULT_CONFLICT_REGISTER_TEMPLATE } from '../constants/defaultTemplates';
import { DEFAULT_MEETING_DATE_SETTINGS, DEFAULT_POST_MEETING_FIELDS } from '../constants/defaults';
import FieldHint from '../components/FieldHint';
import { useToast } from '../contexts/ToastContext';
import EmailButtons from '../components/EmailButtons';
import { sameValue, mergeRemote, mergeMeetings } from '../utils/recordChanges';
import { getLevyInstalments, getLtmpDue, getRenewalState, isLevyOutstanding } from '../utils/schedules';
import { parseDate, toLocalISO, localToday, addDays, daysBetween } from '../utils/dates';
import { finishInsuranceCycle, getInsuranceJob, getInsuranceTicks, getStepsOpenDate, isValuationCurrent, setInsuranceStep } from '../utils/insurance';
import { compareJobs, jobRank, jobTab, jobText, jobTiming } from '../utils/jobs';
import { snoozeChecker } from '../utils/dashboardFilter';
import { getLastAgmDetails, getNoiResponseDue } from '../utils/meetingDefaults';
import { asksAboutNoi, getAccountsRequest, getChasedStages, getItemDue, getMeetingChecklist, getMeetingDateSettings, getLinkedStage, getOpenStages, getStages, getUnmarked, isItemDone, IssuedStage, itemDoneDate, needsNoi, noticeTiming, setIssued, setItemDone, Stage, TASK_GROUPS } from '../utils/meetings';
import { balanceAgeWarning, MISSING } from '../utils/missingDetails';
import FoldSection from '../components/FoldSection';
import FinishInsuranceCycle from '../components/FinishInsuranceCycle';
import { useAskAccounts } from '../components/AskAccountsModal';

// Yes/No answers on the Disclosure tab, each with the field holding its details
const STATUTORY_ANSWERS: [keyof BodyCorporate, keyof BodyCorporate | null][] = [
    ['weathertightnessClaimMade', 'weathertightnessClaimDetails'], ['weathertightnessRemediatedWithoutClaim', 'weathertightnessRemediatedDetails'],
    ['weathertightnessNotRemediated', 'weathertightnessNotRemediatedDetails'], ['earthquakeProneIssues', 'earthquakeProneDetails'],
    ['anyOtherSignificantDefects', 'anyOtherSignificantDefectsDetails'], ['involvedInProceedings', 'proceedingsInCourt'],
    ['proceedingsPendingAgainst', null], ['proceedingsInitiatedBy', null], ['proceedingsIntendedToInitiate', null], ['writtenClaimByBC', null],
];
const HEADER_BTN = 'flex items-center gap-1.5 px-2.5 py-2 md:px-3 rounded-lg text-xs font-bold text-pink-700 dark:text-pink-400 bg-pink-50 dark:bg-pink-900/20 border border-pink-200 dark:border-pink-900/50 hover:bg-pink-100 dark:hover:bg-pink-900/40 transition-colors whitespace-nowrap';
const PILL = 'flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border transition-opacity hover:opacity-75 whitespace-nowrap flex-shrink-0';
const PILL_TONE = {
    red: 'bg-red-50 dark:bg-red-950/20 text-red-700 dark:text-red-400 border-red-200 dark:border-red-900/30',
    amber: 'bg-amber-50 dark:bg-amber-950/20 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-900/30',
    green: 'bg-emerald-50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/30',
    blue: 'bg-blue-50 dark:bg-blue-950/20 text-blue-700 dark:text-blue-400 border-blue-200 dark:border-blue-900/30',
    grey: 'bg-slate-50 dark:bg-slate-800/40 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700',
};

/**
 * Formats a date string to NZ standard (DD/MM/YYYY).
 * If parsing fails, returns the raw string to avoid "Invalid Date" UI errors.
 */
const formatDateNZ = (dateStr?: string) => {
  if (!dateStr) return 'N/A';
  const parsed = parseDate(dateStr);
  if (!parsed) return dateStr;
  return parsed.toLocaleDateString('en-NZ');
};

const FY_MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const FY_MONTHS_ABBR = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

const parseFyField = (str: string): { day: string; month: string } => {
  if (!str) return { day: '', month: '' };
  const normalized = str.trim().replace('-', ' ');
  const parts = normalized.split(' ');
  if (parts.length < 2) return { day: str, month: '' };
  const day = parts[0];
  const monthStr = parts[1];
  const fullIdx = FY_MONTHS.findIndex(m => m.toLowerCase() === monthStr.toLowerCase());
  if (fullIdx !== -1) return { day, month: FY_MONTHS[fullIdx] };
  const abbrIdx = FY_MONTHS_ABBR.findIndex(m => m.toLowerCase() === monthStr.toLowerCase());
  if (abbrIdx !== -1) return { day, month: FY_MONTHS[abbrIdx] };
  return { day, month: '' };
};

/**
 * Checks if a date is today or in the future using timestamp comparison.
 */
const isInsuranceValid = (dateStr?: string) => {
  const parsed = parseDate(dateStr);
  if (!parsed) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return parsed >= today;
};

// Global helper for meeting status comparison
const isMeetingPassed = (dateStr?: string) => {
  const parsed = parseDate(dateStr);
  if (!parsed) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return parsed < today;
};


const COMPLEX_TABS = ['details', 'levy', 'units', 'insurance', 'meetings', 'compliance', 'disclosure', 'logs'] as const;

const ComplexList: React.FC = () => {
  const { confirm } = useDialog();
  const { complexes, saveComplexChanges, addComplex, managers, initializeDummyData, loading } = useData();
  const { user, hasPermission } = useAuth();
  const { showToast: showListToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchTerm, setSearchTerm] = useState('');
  const [filterManager, setFilterManager] = useState<string>('all');
  const [filterType, setFilterType] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<'active' | 'archived' | 'all'>('active');
  const hasInitializedFilter = useRef(false);
  const savedScrollY = useRef(0);
  // The open complex lives in the address, so F5 and the Back button keep it right.
  const selectedComplexId = searchParams.get('id');
  const initialModalTab = COMPLEX_TABS.find(t => t === searchParams.get('tab')) || 'details';
  const openComplex = (id: string) => { savedScrollY.current = window.scrollY; setSearchParams({ id }, { replace: true }); };
  const [showAddModal, setShowAddModal] = useState(false);
  const modalDirtyRef = useRef(false);
  const [currentPage, setCurrentPage] = useState(1);

  const selectedComplex = complexes.find(c => c.id === selectedComplexId) || null;

  useEffect(() => {
    if (!hasInitializedFilter.current && complexes.length > 0 && user) {
      if (user.role === 'support' && user.supportedManagerName) {
        const managerHasComplexes = complexes.some(c => !c.isArchived && c.managerName?.trim().toLowerCase() === user.supportedManagerName?.trim().toLowerCase());
        if (managerHasComplexes) setFilterManager(user.supportedManagerName);
      } else if (user.role === 'account_manager' || user.role === 'admin') {
        const hasOwnComplexes = complexes.some(c => !c.isArchived && c.managerName?.trim().toLowerCase() === user.name?.trim().toLowerCase());
        if (hasOwnComplexes) setFilterManager(user.name);
      }
      hasInitializedFilter.current = true;
    }
  }, [complexes, user]);

  // Any way of leaving a complex with unsaved typing (menu, search, Back) asks first.
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    modalDirtyRef.current && (currentLocation.pathname !== nextLocation.pathname
      || new URLSearchParams(currentLocation.search).get('id') !== new URLSearchParams(nextLocation.search).get('id')));
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    confirm({ title: 'Discard changes?', message: `${selectedComplex?.name || 'This complex'} has unsaved changes. Leaving now will lose them.`, confirmLabel: 'Discard', cancelLabel: 'Keep editing', danger: true })
      .then(ok => { if (ok) { modalDirtyRef.current = false; blocker.proceed(); } else blocker.reset(); });
  }, [blocker.state]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (modalDirtyRef.current) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const filteredComplexes = complexes.filter(c => !c.pipelineStage || c.pipelineStage === 'Live').filter(c => {
    if (filterStatus === 'active') return !c.isArchived;
    if (filterStatus === 'archived') return !!c.isArchived;
    return true;
  }).filter(c => {
        const matchesSearch = c.name.toLowerCase().includes(searchTerm.toLowerCase()) || c.bcNumber.toLowerCase().includes(searchTerm.toLowerCase()) || c.address.toLowerCase().includes(searchTerm.toLowerCase());
        const matchesManager = filterManager === 'all' || c.managerName?.trim().toLowerCase() === filterManager.trim().toLowerCase();
        const matchesType = filterType === 'all' || c.type === filterType;
        return matchesSearch && matchesManager && matchesType;
  });

  const PAGE_SIZE = 50;
  const totalPages = Math.ceil(filteredComplexes.length / PAGE_SIZE);
  const pagedComplexes = filteredComplexes.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  // Reset to page 1 whenever filters change
  useEffect(() => { setCurrentPage(1); }, [searchTerm, filterManager, filterType, filterStatus]);

  const handleUpdate = async (before: BodyCorporate, after: BodyCorporate, deletedMeetingIds: string[]): Promise<boolean> => {
    try {
      await saveComplexChanges(before, after, deletedMeetingIds);
    } catch (err) {
      console.error('Save failed:', err);
      showListToast('Could not save. Your changes are still here. Check your connection and try again.', 'error');
      return false;
    }
    showListToast('Changes saved.', 'success');
    handleCloseModal();
    return true;
  };

  const handleCloseModal = () => {
    modalDirtyRef.current = false; // saved, or the person chose to discard
    setSearchParams({}, { replace: true });
    const y = savedScrollY.current;
    requestAnimationFrame(() => window.scrollTo(0, y));
  };

  if (!hasPermission('view_complexes')) return <Navigate to="/" replace />;
  if (loading) return (
    <div className="space-y-6 animate-pulse">
      <div className="h-8 bg-slate-200 dark:bg-slate-800 rounded-lg w-40" />
      <div className="bg-white dark:bg-slate-900 rounded-xl border dark:border-slate-800 overflow-hidden">
        <div className="p-4 border-b dark:border-slate-800"><div className="h-9 bg-slate-200 dark:bg-slate-800 rounded-lg w-64" /></div>
        <div className="divide-y dark:divide-slate-800">
          {[...Array(8)].map((_, i) => (
            <div key={i} className="px-6 py-4 flex gap-6">
              <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-16" />
              <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded flex-1" />
              <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-24" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
       <div className="flex flex-col sm:flex-row justify-between items-center gap-4">
        <div><h1 className="text-2xl font-bold text-slate-800 dark:text-white">Complexes</h1><p className="text-slate-500 dark:text-slate-400">Find and update the complexes we manage</p></div>
        {hasPermission('edit_complex_admin_fields') && (
          <button onClick={() => setShowAddModal(true)} className="flex items-center gap-2 px-4 py-2 bg-pink-600 hover:bg-pink-700 text-white rounded-lg text-sm font-medium transition-colors">
            <Plus size={16} /> Add Complex
          </button>
        )}
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-xl shadow-sm border dark:border-slate-800 overflow-hidden transition-colors">
        <div className="p-4 border-b dark:border-slate-800 flex flex-col md:flex-row gap-4 items-center">
            <div className="relative flex-1 w-full md:max-w-md"><Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" size={18} /><input type="text" placeholder="Search..." className="w-full pl-10 pr-4 py-2 rounded-lg border dark:border-slate-700 dark:bg-slate-800 dark:text-white text-sm outline-none transition-all" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)}/></div>
            <div className="flex flex-wrap gap-2 w-full md:w-auto">
                 <select className="flex-1 md:flex-none py-2 px-3 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg text-sm outline-none transition-all" value={filterManager} onChange={(e) => setFilterManager(e.target.value)}><option value="all">All Managers</option>{managers.map(m => <option key={m.id} value={m.name}>{m.name}</option>)}</select>
                 <select className="flex-1 md:flex-none py-2 px-3 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg text-sm outline-none transition-all" value={filterType} onChange={(e) => setFilterType(e.target.value)}><option value="all">All Types</option><option value="Body Corporate">Body Corporate</option><option value="Incorporated Society">Incorporated Society</option></select>
                 <select className="flex-1 md:flex-none py-2 px-3 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg text-sm outline-none transition-all" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value as any)}><option value="active">Active</option><option value="archived">Archived</option><option value="all">All</option></select>
            </div>
        </div>
        {/* Cards on phones, a table on anything wider */}
        <ul className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
            {pagedComplexes.map(bc => (
                <li key={bc.id}>
                    <button onClick={() => openComplex(bc.id)} className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">
                        <span className="flex-1 min-w-0">
                            <span className="block font-semibold text-slate-800 dark:text-white">{bc.name}</span>
                            <span className="block text-[13px] text-slate-500 dark:text-slate-400"><span className="font-mono">{bc.bcNumber}</span>{bc.managerName ? ` · ${bc.managerName}` : ''}</span>
                            <span className={`flex items-center gap-1.5 text-[13px] mt-0.5 ${isInsuranceValid(bc.insuranceExpiry) ? 'text-slate-500 dark:text-slate-400' : 'font-semibold text-red-700 dark:text-red-400'}`}>
                                {isInsuranceValid(bc.insuranceExpiry) ? <ShieldCheck size={14} className="text-emerald-700 dark:text-emerald-400" /> : <ShieldAlert size={14} />}
                                {!bc.insuranceExpiry ? 'Insurance expiry not recorded' : `Insurance ${isInsuranceValid(bc.insuranceExpiry) ? 'to' : 'expired'} ${formatDateNZ(bc.insuranceExpiry)}`}
                            </span>
                        </span>
                        <ChevronRight size={18} className="text-slate-500 dark:text-slate-400 flex-shrink-0" />
                    </button>
                </li>
            ))}
        </ul>
        <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-600 dark:text-slate-400">
                <thead className="bg-slate-50 dark:bg-slate-800 text-xs font-semibold">
                    <tr><th className="px-6 py-4">Number</th><th className="px-6 py-4">Name</th><th className="px-6 py-4">Manager</th><th className="px-6 py-4">Insurance Expiry</th><th className="px-6 py-4 text-right">Actions</th></tr>
                </thead>
                <tbody className="divide-y dark:divide-slate-800">
                    {pagedComplexes.map((bc) => (
                        <tr
                            key={bc.id}
                            tabIndex={0}
                            className="hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer group transition-colors focus:outline-none focus:ring-2 focus:ring-inset focus:ring-pink-500"
                            onClick={() => openComplex(bc.id)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openComplex(bc.id); }
                                if (e.key === 'ArrowDown') { e.preventDefault(); (e.currentTarget.nextElementSibling as HTMLElement)?.focus(); }
                                if (e.key === 'ArrowUp') { e.preventDefault(); (e.currentTarget.previousElementSibling as HTMLElement)?.focus(); }
                            }}
                            aria-label={`Open ${bc.name}`}
                        >
                            <td className="px-6 py-4 font-mono">{bc.bcNumber}</td>
                            <td className="px-6 py-4 font-medium text-slate-800 dark:text-white">{bc.name}</td>
                            <td className="px-6 py-4"><div className="flex items-center gap-2"><div className="w-7 h-7 rounded-full bg-pink-100 dark:bg-pink-900/40 text-pink-700 dark:text-pink-400 flex items-center justify-center text-[12px] font-bold border border-pink-200 dark:border-pink-800">{bc.managerName?.charAt(0) || '?'}</div><span className="text-xs font-medium">{bc.managerName || 'Unassigned'}</span></div></td>
                            <td className="px-6 py-4"><div className="flex items-center gap-2">{isInsuranceValid(bc.insuranceExpiry) ? <ShieldCheck size={16} className="text-emerald-700 dark:text-emerald-400" /> : <ShieldAlert size={16} className="text-red-600 dark:text-red-400" />}<span className="text-xs">{formatDateNZ(bc.insuranceExpiry)}</span></div></td>
                            <td className="px-6 py-4 text-right"><ChevronRight size={18} className="text-slate-500 dark:text-slate-400 group-hover:text-pink-600 transition-colors inline-block" /></td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
        {totalPages > 1 && (
          <div className="px-6 py-3 border-t dark:border-slate-800 flex items-center justify-between gap-4 text-sm text-slate-500 dark:text-slate-400">
            <span>{filteredComplexes.length} complexes — page {currentPage} of {totalPages}</span>
            <div className="flex gap-1">
              <button disabled={currentPage === 1} onClick={() => setCurrentPage(p => p - 1)} className="px-3 py-1 rounded-lg border dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors font-medium">‹ Prev</button>
              <button disabled={currentPage === totalPages} onClick={() => setCurrentPage(p => p + 1)} className="px-3 py-1 rounded-lg border dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors font-medium">Next ›</button>
            </div>
          </div>
        )}
      </div>
      {selectedComplex && <EditComplexModal key={selectedComplex.id} complex={selectedComplex} onClose={handleCloseModal} onSave={handleUpdate} initialTab={initialModalTab} initialMeetingId={searchParams.get('meeting') || undefined} dirtyRef={modalDirtyRef} />}
      {showAddModal && <AddComplexModal managers={managers} onClose={() => setShowAddModal(false)} onSave={async (bc) => { await addComplex(bc); setShowAddModal(false); }} />}
    </div>
  );
};

const WIZARD_STEPS = ['Identity', 'Portfolio', 'Insurance', 'First Meeting'];

const AddComplexModal: React.FC<{ managers: import('../types').User[]; onClose: () => void; onSave: (bc: BodyCorporate) => Promise<void> }> = ({ managers, onClose, onSave }) => {
  const [step, setStep] = useState(0);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    // Step 1
    name: '', bcNumber: '', type: 'Body Corporate' as import('../types').ComplexType, address: '',
    // Step 2
    managerName: managers[0]?.name || '', managementFee: '', managementStartDate: '',
    financialYearStart: '1 April', financialYearEnd: '31 March',
    // Step 3
    insuranceExpiry: '', insuranceBroker: '',
    // Step 4
    meetingType: 'AGM' as 'AGM'|'EGM'|'SGM'|'Committee', meetingDate: '', meetingTime: '', meetingVenue: '', skipMeeting: false,
  });

  const input = (label: string, key: keyof typeof form, type = 'text', placeholder = '', required = false) => (
    <div>
      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">{label}{required && ' *'}</label>
      <input type={type} value={form[key] as string} onChange={e => { setForm(f => ({ ...f, [key]: e.target.value })); setError(''); }}
        className="w-full px-3 py-2.5 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl text-sm outline-none focus:ring-2 focus:ring-pink-500"
        placeholder={placeholder} />
    </div>
  );

  const validate = (): boolean => {
    if (step === 0) {
      if (!form.name.trim()) { setError('Complex name is required.'); return false; }
      if (!form.bcNumber.trim()) { setError('BC / IS number is required.'); return false; }
      if (!form.address.trim()) { setError('Address is required.'); return false; }
    }
    if (step === 2 && !form.insuranceExpiry) { setError('Insurance expiry date is required.'); return false; }
    return true;
  };

  const handleNext = () => { if (validate()) { setError(''); setStep(s => s + 1); } };
  const handleBack = () => { setError(''); setStep(s => s - 1); };

  const handleCreate = async () => {
    if (!validate()) return;
    setSaving(true);
    const newBc: BodyCorporate = {
      id: `bc_${Date.now()}`,
      bcNumber: form.bcNumber.trim(), name: form.name.trim(), address: form.address.trim(),
      units: 0, type: form.type, managerName: form.managerName,
      managementFee: parseFloat(form.managementFee) || 0,
      managementStartDate: form.managementStartDate || undefined,
      financialYearStart: form.financialYearStart, financialYearEnd: form.financialYearEnd,
      insuranceExpiry: form.insuranceExpiry, insuranceBroker: form.insuranceBroker || undefined,
      meetings: [],
    };
    if (!form.skipMeeting && form.meetingDate) {
      newBc.meetings = [{ id: `mtg_${Date.now()}`, type: form.meetingType, date: form.meetingDate, time: form.meetingTime, venue: form.meetingVenue }];
    }
    await onSave(newBc);
    setSaving(false);
  };

  return (
    <div className="fixed inset-0 !mt-0 bg-black/60 flex items-center justify-center z-50 p-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-lg flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b dark:border-slate-700 flex-shrink-0">
          <div>
            <h2 className="text-lg font-bold text-slate-800 dark:text-white">Add New Complex</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Step {step + 1} of {WIZARD_STEPS.length} — {WIZARD_STEPS[step]}</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-slate-500 dark:text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"><X size={20} /></button>
        </div>

        {/* Step indicator */}
        <div className="flex px-6 pt-4 gap-2 flex-shrink-0">
          {WIZARD_STEPS.map((s, i) => (
            <div key={i} className="flex-1 flex flex-col items-center gap-1">
              <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition-colors ${i < step ? 'bg-emerald-700 text-white' : i === step ? 'bg-pink-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'}`}>
                {i < step ? '✓' : i + 1}
              </div>
              <span className={`text-[12px] font-bold ${i === step ? 'text-pink-600 dark:text-pink-400' : 'text-slate-500 dark:text-slate-400'}`}>{s}</span>
            </div>
          ))}
        </div>

        {/* Body */}
        <div className="p-6 space-y-4 overflow-y-auto flex-1">
          {error && <p className="text-sm text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-900/20 rounded-xl px-3 py-2">{error}</p>}

          {step === 0 && (
            <>
              {input('Complex Name', 'name', 'text', 'e.g. Harbour View Apartments', true)}
              <div className="grid grid-cols-2 gap-4">
                {input('BC / IS Number', 'bcNumber', 'text', 'e.g. BC12345', true)}
                <div>
                  <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">Type</label>
                  <select value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value as any }))} className="w-full px-3 py-2.5 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl text-sm outline-none">
                    <option value="Body Corporate">Body Corporate</option>
                    <option value="Incorporated Society">Incorporated Society</option>
                  </select>
                </div>
              </div>
              {input('Address', 'address', 'text', 'e.g. 123 Main Street, Auckland', true)}
            </>
          )}

          {step === 1 && (
            <>
              <div>
                <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">Account Manager</label>
                <select value={form.managerName} onChange={e => setForm(f => ({ ...f, managerName: e.target.value }))} className="w-full px-3 py-2.5 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl text-sm outline-none">
                  {managers.map(m => <option key={m.id} value={m.name}>{m.name}</option>)}
                </select>
              </div>
              {input('Management Fee (NZD)', 'managementFee', 'number', 'e.g. 12500')}
              {input('Management Start Date', 'managementStartDate', 'date')}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">FY Start</label>
                  <div className="flex gap-1.5">
                    <input type="number" min="1" max="31" placeholder="D" value={parseFyField(form.financialYearStart).day} onChange={e => setForm(f => ({ ...f, financialYearStart: `${e.target.value} ${parseFyField(f.financialYearStart).month || 'April'}` }))} className="w-14 px-2 py-2.5 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl text-sm outline-none text-center" />
                    <select value={parseFyField(form.financialYearStart).month} onChange={e => setForm(f => ({ ...f, financialYearStart: `${parseFyField(f.financialYearStart).day || '1'} ${e.target.value}` }))} className="flex-1 px-3 py-2.5 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl text-sm outline-none">
                      {FY_MONTHS.map(m => <option key={m}>{m}</option>)}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">FY End</label>
                  <div className="flex gap-1.5">
                    <input type="number" min="1" max="31" placeholder="D" value={parseFyField(form.financialYearEnd).day} onChange={e => setForm(f => ({ ...f, financialYearEnd: `${e.target.value} ${parseFyField(f.financialYearEnd).month || 'March'}` }))} className="w-14 px-2 py-2.5 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl text-sm outline-none text-center" />
                    <select value={parseFyField(form.financialYearEnd).month} onChange={e => setForm(f => ({ ...f, financialYearEnd: `${parseFyField(f.financialYearEnd).day || '31'} ${e.target.value}` }))} className="flex-1 px-3 py-2.5 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl text-sm outline-none">
                      {FY_MONTHS.map(m => <option key={m}>{m}</option>)}
                    </select>
                  </div>
                </div>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              {input('Insurance Expiry *', 'insuranceExpiry', 'date', '', true)}
              {input('Insurance Broker', 'insuranceBroker', 'text', 'e.g. Crombie Lockwood')}
              <p className="text-xs text-slate-500 dark:text-slate-400">Other insurance details (underwriter, valuer, workflow) can be filled in after creation.</p>
            </>
          )}

          {step === 3 && (
            <>
              <div className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-800 rounded-xl">
                <span className="text-sm font-medium dark:text-white">Schedule a first meeting now</span>
                <button type="button" onClick={() => setForm(f => ({ ...f, skipMeeting: !f.skipMeeting }))}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${!form.skipMeeting ? 'bg-pink-600' : 'bg-slate-200 dark:bg-slate-700'}`}>
                  <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${!form.skipMeeting ? 'translate-x-6' : 'translate-x-1'}`} />
                </button>
              </div>
              {!form.skipMeeting && (
                <>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">Meeting Type</label>
                      <select value={form.meetingType} onChange={e => setForm(f => ({ ...f, meetingType: e.target.value as any }))} className="w-full px-3 py-2.5 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl text-sm outline-none">
                        {['AGM','EGM','SGM','Committee'].map(t => <option key={t}>{t}</option>)}
                      </select>
                    </div>
                    {input('Date', 'meetingDate', 'date')}
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    {input('Time', 'meetingTime', 'time')}
                    {input('Venue', 'meetingVenue', 'text', 'e.g. Onsite')}
                  </div>
                </>
              )}
              {form.skipMeeting && <p className="text-xs text-slate-500 dark:text-slate-400">You can schedule meetings from the complex's Meetings tab after creation.</p>}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex justify-between gap-3 p-6 border-t dark:border-slate-700 flex-shrink-0">
          <button type="button" onClick={step === 0 ? onClose : handleBack}
            className="px-4 py-2 text-sm rounded-xl border dark:border-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">
            {step === 0 ? 'Cancel' : '← Back'}
          </button>
          {step < WIZARD_STEPS.length - 1 ? (
            <button type="button" onClick={handleNext} className="px-6 py-2 text-sm rounded-xl bg-pink-600 hover:bg-pink-700 text-white font-medium transition-colors">
              Next →
            </button>
          ) : (
            <button type="button" onClick={handleCreate} disabled={saving} className="px-6 py-2 text-sm rounded-xl bg-pink-600 hover:bg-pink-700 text-white font-medium transition-colors disabled:opacity-50">
              {saving ? 'Creating...' : 'Create Complex'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

const updatedText = (u?: { on: string; by: string }) => u ? `Last updated ${formatDateNZ(u.on)}${u.by ? ` by ${u.by}` : ''}.` : 'Update date not recorded.';

function buildMonthlySchedule(n: number, startMonth: number, day: number, startYear: number): Array<{month: number; day: number; year: number}> {
    return Array.from({ length: n }, (_, i) => {
        const totalMonth = startMonth - 1 + i;
        return { month: (totalMonth % 12) + 1, day, year: startYear + Math.floor(totalMonth / 12) };
    });
}

const EditComplexModal: React.FC<{ complex: BodyCorporate; onClose: () => void; onSave: (before: BodyCorporate, after: BodyCorporate, deletedMeetingIds: string[]) => Promise<boolean>; initialTab?: 'details' | 'levy' | 'units' | 'insurance' | 'meetings' | 'compliance' | 'disclosure' | 'logs'; initialMeetingId?: string; dirtyRef: React.MutableRefObject<boolean> }> = ({ complex, onClose, onSave, initialTab = 'details', initialMeetingId, dirtyRef }) => {
    const { contractors, actionComments, addActionComment, systemSettings, managers, loadMeetings, meetingsLoaded, reminders, snoozedAlerts, patchComplex } = useData();
    const { user: currentUser, hasPermission } = useAuth();
    const canEditAdminFields = hasPermission('edit_complex_admin_fields');
    const canEditUnits = hasPermission('edit_complex_units');
    const canEditBudget = canEditUnits || hasPermission('edit_complex_levy');
    useEffect(() => { loadMeetings(); }, [loadMeetings]);
    const { showToast } = useToast();
    const navigate = useNavigate();
    const [form, setForm] = useState<BodyCorporate>(complex);
    const [baseline, setBaseline] = useState<BodyCorporate>(complex);
    const [hasBuildingManager, setHasBuildingManager] = useState<boolean>(!!complex.buildingManagerName);
    const [activeTab, setActiveTab] = useState<'details' | 'levy' | 'units' | 'insurance' | 'meetings' | 'compliance' | 'disclosure' | 'logs'>(initialTab);
    const [unitImportPreview, setUnitImportPreview] = useState<UnitEntry[] | null>(null);
    const unitCsvRef = useRef<HTMLInputElement>(null);
    const [selectedConflictId, setSelectedConflictId] = useState<string | null>(null);
    const [conflictForm, setConflictForm] = useState<Partial<ConflictEntry>>({});
    const [selectedMeetingId, setSelectedMeetingId] = useState<string | null>(null);
    const [meetingForm, setMeetingForm] = useState<Partial<Meeting>>({});
    const [agmEmailModal, setAgmEmailModal] = useState(false);
    const [agmEmailSubject, setAgmEmailSubject] = useState('');
    const [agmEmailBody, setAgmEmailBody] = useState('');
    const [showRenewalPrompt, setShowRenewalPrompt] = useState(false);
    const [bwofRenewalPrompt, setBwofRenewalPrompt] = useState<{ show: boolean, pendingDate: string }>({ show: false, pendingDate: '' });
    const [feeEditing, setFeeEditing] = useState(false);
    const [balanceEditing, setBalanceEditing] = useState(false);
    const [stageToggles, setStageToggles] = useState<Partial<Record<Stage, boolean>>>({});
    const [showFinished, setShowFinished] = useState<Partial<Record<Stage, boolean>>>({});
    const [detailsOpen, setDetailsOpen] = useState(false);
    const [aigEditing, setAigEditing] = useState(false);
    const [ltmpEditing, setLtmpEditing] = useState(false);
    const [portfolioEditing, setPortfolioEditing] = useState(false);
    const [complianceEditing, setComplianceEditing] = useState(false);
    const [hsEditing, setHsEditing] = useState(false);
    const [bwofDraft, setBwofDraft] = useState<string>(complex.bwofExpiry || '');
    const bwofDraftRef = useRef<string>(complex.bwofExpiry || '');
    const [insurancePolicyEditing, setInsurancePolicyEditing] = useState(false);
    const [venueOther, setVenueOther] = useState(false);
    const [meetingDeleteConfirm, setMeetingDeleteConfirm] = useState<string | null>(null);
    const [adminUnlocked, setAdminUnlocked] = useState(false);
    const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
    const [meetingSwitchPrompt, setMeetingSwitchPrompt] = useState<{ target: string | 'new' | null } | null>(null);
    const hasAutoSelectedMeeting = useRef(false);
    const modalRef = useRef<HTMLDivElement>(null);
    const isDirtyRef = useRef(false);
    const deletedMeetingIds = useRef<Set<string>>(new Set());
    const newMeetingId = useRef('');
    const newMeetingStart = useRef<Partial<Meeting>>({});
    // History entries wait here until the save succeeds, so a discarded change leaves no record.
    const pendingLogs = useRef<{ id: string; text: string }[]>([]);
    const initialPostMeeting = useRef<Record<string, string>>({});
    const [saving, setSaving] = useState(false);
    const [showJobs, setShowJobs] = useState(false);
    const postMeetingCardRef = useRef<HTMLDivElement>(null);
    const [resultsOpen, setResultsOpen] = useState(false);
    const { openAskAccounts, askAccountsModal } = useAskAccounts();
    const [postMeetingFormData, setPostMeetingFormData] = useState<Record<string, string>>({});
    const [postMeetingSchedule, setPostMeetingSchedule] = useState<Array<{month: number; day: number; year?: number}>>([]);
    const [settingsQf, setSettingsQf] = useState({ day: 1, month: 1, year: new Date().getFullYear() + 1 });
    const [pmQf, setPmQf] = useState({ day: 1, month: 1, year: new Date().getFullYear() + 1 });
    
    const brokers = contractors.filter(c => c.category === 'Insurance Broker');
    const valuers = contractors.filter(c => c.category === 'Insurance Valuer');
    const underwriters = contractors.filter(c => c.category === 'Insurance Underwriter');
    const bwofCos = contractors.filter(c => c.category === 'Compliance');
    
    const relevantComments = actionComments.filter(c => c.bcId === complex.id || c.reminderId.endsWith(complex.id)).sort((a,b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    // The live record changed (a colleague saved, or meetings finished loading): take their
    // changes, and keep everything this person has typed.
    const editRef = useRef({ form, baseline });
    editRef.current = { form, baseline };
    useEffect(() => {
        const remote = { ...complex, waterRateDescription: complex.waterRateDescription || '' };
        const { form: mine, baseline: was } = editRef.current;
        const { merged, conflicts } = mergeRemote(was, mine, remote);
        merged.meetings = mergeMeetings(was.meetings || [], mine.meetings || [], remote.meetings || [], deletedMeetingIds.current);
        setForm(merged);
        setBaseline(remote);
        if (conflicts.some(k => k !== 'previousAgmDate')) {
            showToast('A colleague has just changed a field you are also editing. Your version is kept, and saving will replace theirs.', 'info');
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [complex]);

    /**
     * Finds the most recent completed AGM date based on meeting data
     */
    const getCalculatedLastAgmDate = () => {
        const today = localToday();
        const agmMeetings = (form.meetings || []).filter(m =>
            m.type === 'AGM' && m.date && m.date < today
        );
        if (agmMeetings.length === 0) return null;
        const sorted = [...agmMeetings].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        return sorted[0].date;
    };

    const calculatedAgmDate = getCalculatedLastAgmDate();

    // Side effect to sync calculated date to form if user hasn't manually overridden it
    // or if the calculated date has changed (newly completed meeting)
    useEffect(() => {
        if (calculatedAgmDate && calculatedAgmDate !== form.previousAgmDate) {
            setForm(prev => ({ ...prev, previousAgmDate: calculatedAgmDate }));
        }
    }, [calculatedAgmDate]);

    useEffect(() => {
        if (complianceEditing) { const v = form.bwofExpiry || ''; setBwofDraft(v); bwofDraftRef.current = v; }
    }, [complianceEditing]);

    useEffect(() => {
        const venues = systemSettings.meetingVenues || [];
        if (selectedMeetingId && venues.length > 0 && meetingForm.venue && !venues.includes(meetingForm.venue)) {
            setVenueOther(true);
        } else {
            setVenueOther(false);
        }
        setAdminUnlocked(false);
    }, [selectedMeetingId]);

    useEffect(() => {
        if (activeTab !== 'meetings') { hasAutoSelectedMeeting.current = false; return; }
        // The meetings can reach this window a moment after they finish loading
        if (!meetingsLoaded || !(form.meetings || []).length) return;
        if (hasAutoSelectedMeeting.current || selectedMeetingId) return;
        hasAutoSelectedMeeting.current = true;
        const upcoming = (form.meetings || []).find(m => m.id === initialMeetingId) || [...(form.meetings || [])]
            .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
            .find(m => !isMeetingPassed(m.date));
        if (upcoming) { setMeetingForm({ ...upcoming }); setSelectedMeetingId(upcoming.id); }
    }, [activeTab, form.meetings, meetingsLoaded]);


    // An AGM entered after it was held, then moved to today or later, is an ordinary coming AGM again.
    // Done on save, not while typing: a half-typed date can briefly be in the future.
    const asSaved = (m: Meeting): Meeting =>
        m.recordedAfterwards && m.date >= localToday() ? { ...m, recordedAfterwards: undefined, minutesIssued: undefined, minutesIssuedDate: undefined } : m;
    const heldAlready = !!meetingForm.recordedAfterwards && !!meetingForm.date && meetingForm.date < localToday();

    const applyMeetingForm = (mId = selectedMeetingId, mForm = meetingForm) => {
        if (!mId) return { updatedForm: form, resolvedId: null as string | null };
        if (!isMeetingDirty()) return { updatedForm: form, resolvedId: mId === 'new' ? null : mId };
        const currentMeetings = form.meetings || [];
        const resolvedId = mId === 'new' ? newMeetingId.current : mId;
        // Saving the meeting counts as having checked the details copied from the last AGM.
        const finalMeeting = asSaved({ id: resolvedId, type: mForm.type || 'AGM', date: mForm.date || '', time: mForm.time || '10:00', venue: mForm.venue || 'TBC', ...mForm, prefilledFrom: undefined } as Meeting);
        let updatedMeetings = [...currentMeetings];
        if (mId === 'new') updatedMeetings.push(finalMeeting);
        else updatedMeetings = currentMeetings.map(m => m.id === mId ? finalMeeting : m);
        return { updatedForm: { ...form, meetings: updatedMeetings }, resolvedId };
    };

    // A meeting as the form shows it, with the default response time and reminder filled in.
    const withMeetingDefaults = (m: Partial<Meeting>): Partial<Meeting> => {
        const s = systemSettings.meetingDateSettings?.[form.type === 'Incorporated Society' ? 'rs' : 'bc'];
        return {
            ...m,
            noiResponseDueTime: m.noiResponseDueTime ?? (s?.noiResponseDueTime || ''),
            noiResponseReminderDays: m.noiResponseReminderDays ?? (s?.noiResponseReminderDays ?? 2),
        };
    };

    const isMeetingDirty = () => {
        if (!selectedMeetingId) return false;
        // Details the portal filled in are not typing, so leaving them asks nothing.
        if (selectedMeetingId === 'new') return !!meetingForm.date || (!!meetingForm.venue && !sameValue(meetingForm, newMeetingStart.current));
        const orig = (form.meetings || []).find(m => m.id === selectedMeetingId);
        return !sameValue(withMeetingDefaults(meetingForm), withMeetingDefaults(orig || {}));
    };

    const doSwitch = (target: string | 'new' | null) => {
        if (target === null) {
            setSelectedMeetingId(null); setMeetingForm({}); setMeetingDeleteConfirm(null); hasAutoSelectedMeeting.current = true;
        } else if (target === 'new') {
            newMeetingId.current = `mtg_${Date.now()}`;
            const last = getLastAgmDetails(form);
            const start = withMeetingDefaults({ type: 'AGM', date: '', checklistProgress: {}, ...last, time: last.time || '10:00', venue: last.venue || '' });
            newMeetingStart.current = start;
            setMeetingForm(start);
            setVenueOther(false); setSelectedMeetingId('new');
        } else {
            const m = (form.meetings || []).find(x => x.id === target);
            if (m) {
                setMeetingForm(withMeetingDefaults(m));
                setSelectedMeetingId(target);
            }
        }
        setMeetingSwitchPrompt(null);
    };

    const guardedSwitch = (target: string | 'new' | null) => {
        if (target === selectedMeetingId) { return; }
        if (resultsUnsaved) { showToast('Save or cancel the AGM results first.', 'info'); return; }
        if (isMeetingDirty()) setMeetingSwitchPrompt({ target });
        else doSwitch(target);
    };

    const handleToggleChecklistItem = (item: MeetingChecklistItem) => {
        const done = isItemDone(item, meetingForm, form), linked = getLinkedStage(item);
        if (done && linked) handleMarkIssued(linked, null); // clears every task linked to the same job
        else setMeetingForm({ ...meetingForm, ...setItemDone(item, meetingForm, !done) });
    };

    const handleMarkIssued = (stage: IssuedStage, date: string | null) =>
        setMeetingForm({ ...meetingForm, ...setIssued(stage, checklist, meetingForm, date) });

    // Changing the type changes which notices the meeting needs.
    const handleMeetingType = (type: Meeting['type']) => {
        const next: Partial<Meeting> = { ...meetingForm, type };
        if (!(asksAboutNoi(meetingForm) && asksAboutNoi(next))) next.noiNotApplicable = undefined;
        if (needsNoi(next) && !next.noiResponseDueDate && next.date) next.noiResponseDueDate = getNoiResponseDue(form, systemSettings, next.date);
        setMeetingForm(next);
    };
    const handleNoiAnswer = (needed: boolean) => setMeetingForm({
        ...meetingForm, noiNotApplicable: !needed,
        noiResponseDueDate: needed ? meetingForm.noiResponseDueDate || (form.meetings || []).find(m => m.id === selectedMeetingId && m.date === meetingForm.date)?.noiResponseDueDate || (meetingForm.date ? getNoiResponseDue(form, systemSettings, meetingForm.date) : undefined) : undefined,
    });
    // Meetings already saved without an answer keep their NOI reminders and can still be saved.
    const noiAnswerMissing = () => {
        if (!isMeetingDirty() || !asksAboutNoi(meetingForm) || meetingForm.noiNotApplicable !== undefined) return false;
        const saved = (form.meetings || []).find(m => m.id === selectedMeetingId);
        if (saved && asksAboutNoi(saved) && saved.noiNotApplicable === undefined) return false;
        showToast(`Choose whether this ${meetingForm.type} needs an NOI before saving.`, 'error');
        return true;
    };

    const handleDeleteMeeting = (e: React.MouseEvent, id: string) => {
        e.stopPropagation();
        setMeetingDeleteConfirm(id);
    };

    const confirmDeleteMeeting = (id: string) => {
        const updatedMeetings = (form.meetings || []).filter(m => m.id !== id);
        deletedMeetingIds.current.add(id);
        setForm({ ...form, meetings: updatedMeetings });
        setSelectedMeetingId(null);
        setMeetingForm({});
        setMeetingDeleteConfirm(null);
    };

    const checklist = getMeetingChecklist(systemSettings, form, meetingForm);
    const meetingStages = getStages(meetingForm);
    const isDoneItem = (item: MeetingChecklistItem) => isItemDone(item, meetingForm, form);
    // Worked out when a meeting is opened, so ticking a task never folds the stage being worked on.
    const openStages = useMemo(() => getOpenStages(checklist, form, meetingForm, systemSettings),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [selectedMeetingId, meetingForm.type, meetingForm.noiNotApplicable, systemSettings.meetingChecklistTemplates]);
    const savedMeeting = (form.meetings || []).find(m => m.id === selectedMeetingId);
    // Shown in full for a new meeting, one with something missing, or once Edit is pressed.
    // What the Disclosure tab headings say while the sections are folded
    const isSociety = form.type === 'Incorporated Society';
    const balancesWarning = isSociety ? undefined : balanceAgeWarning(form) ? `Check: ${balanceAgeWarning(form).replace(/^./, c => c.toLowerCase())}` : undefined;
    const ltmpDue = getLtmpDue(form);
    const ltmpState = getRenewalState(ltmpDue);
    const ltmpWarning = ltmpDue && (ltmpState === 'expired' || ltmpState === 'due') ? `Review ${ltmpState === 'expired' ? 'was due' : 'due'} ${formatDateNZ(toLocalISO(ltmpDue))}` : undefined;
    const statutoryYes = STATUTORY_ANSWERS.filter(([field]) => !!form[field]);
    const statutoryBlank = statutoryYes.filter(([, details]) => details && !String(form[details] || '').trim()).length;
    const notSet = (v?: string) => !v?.trim() || v.trim().toUpperCase() === 'TBC';
    const placeMissing = !!savedMeeting && !isMeetingPassed(savedMeeting.date) && (notSet(savedMeeting.time) || notSet(savedMeeting.venue));
    const showDetails = detailsOpen || placeMissing || selectedMeetingId === 'new' || !parseDate(savedMeeting?.date) || !parseDate(meetingForm.date) || !!meetingForm.prefilledFrom;
    const isStageOpen = (stage: Stage) => stageToggles[stage] ?? openStages.includes(stage);
    const allChecklistItems = meetingStages.flatMap(stage => checklist[stage]);
    const checkedCount = allChecklistItems.filter(isDoneItem).length;
    const isMeetingLocked = allChecklistItems.length > 0 && checkedCount === allChecklistItems.length && getUnmarked(meetingForm).length === 0;
    const effectiveLocked = isMeetingLocked && !adminUnlocked;

    // AGM results: levy dates, budget and balances, entered any time after the AGM.
    const postMeetingFields: PostMeetingField[] = systemSettings.postMeetingFields || DEFAULT_POST_MEETING_FIELDS;
    const hasRequiredPostMeetingMissing = postMeetingFields.some(f => f.required && !postMeetingFormData[f.id]?.trim());
    // Only for the latest AGM held: an older one would put back last year's figures.
    const canEnterResults = selectedMeetingId !== 'new' && meetingForm.type === 'AGM' && !meetingForm.recordedAfterwards && !!meetingForm.date && meetingForm.date <= localToday()
        && !(form.meetings || []).some(m => m.type === 'AGM' && m.id !== selectedMeetingId && m.date > meetingForm.date! && m.date <= localToday());
    const showPostMeetingCard = resultsOpen && canEnterResults;
    const resultsUnsaved = showPostMeetingCard && (!sameValue(postMeetingFormData, initialPostMeeting.current) || !sameValue(postMeetingSchedule, form.levyDueDateSchedule || []));
    const openResults = () => {
        const initial: Record<string, string> = {};
        postMeetingFields.forEach(f => { initial[f.id] = String((form as any)[f.fieldKey] ?? ''); });
        initialPostMeeting.current = initial;
        setPostMeetingFormData(initial);
        setPostMeetingSchedule(form.levyDueDateSchedule || []);
        setResultsOpen(true);
    };

    const insuranceExpired = !isInsuranceValid(form.insuranceExpiry);
    const insuranceDaysFromNow = (() => {
        const parsed = parseDate(form.insuranceExpiry);
        if (!parsed) return null;
        return daysBetween(new Date(), parsed);
    })();
    const bwofState = getRenewalState(parseDate(form.bwofExpiry));
    const upcomingMeetingsCount = (form.meetings || []).filter(m => !isMeetingPassed(m.date)).length;
    const nextMeeting = [...(form.meetings || [])]
        .filter(m => !isMeetingPassed(m.date))
        .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())[0];
    const isSnoozed = snoozeChecker(snoozedAlerts);
    const jobs = reminders.filter(r => r.bcId === complex.id && !isSnoozed(r))
        .sort((a, b) => compareJobs({ ...a, rank: jobRank(a) }, { ...b, rank: jobRank(b) }));
    const levyDebt = (() => {
        const today = new Date(); today.setHours(0, 0, 0, 0);
        const overdue = getLevyInstalments(form).filter(l => l.dueDate < today && isLevyOutstanding(form, l));
        if (!overdue.length) return null;
        const worst = Math.max(...overdue.map(l => daysBetween(l.dueDate, today)));
        return { count: overdue.length, stage: worst > 60 ? 'Legal' : worst > 30 ? 'Final Notice' : worst > 14 ? 'Follow Up' : 'Initial Notice' };
    })();
    // The last AGM date fills itself in from the meetings, so on its own it is not an unsaved edit.
    const autoAgmDate = !!calculatedAgmDate && form.previousAgmDate === calculatedAgmDate;
    const isDirty = !sameValue(autoAgmDate ? { ...form, previousAgmDate: baseline.previousAgmDate } : form, baseline) || isMeetingDirty() || resultsUnsaved;
    isDirtyRef.current = isDirty;
    dirtyRef.current = isDirty;
    useEffect(() => () => { dirtyRef.current = false; }, [dirtyRef]);

    useEffect(() => {
        const modal = modalRef.current;
        if (!modal) return;
        modal.focus();
        const FOCUSABLE = 'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])';
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                if (isDirtyRef.current) setShowDiscardConfirm(true);
                else onClose();
                return;
            }
            if (e.key !== 'Tab') return;
            const els = Array.from(modal.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(el => !el.closest('[aria-hidden="true"]'));
            if (!els.length) return;
            const first = els[0], last = els[els.length - 1];
            if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        };
        document.addEventListener('keydown', handleKeyDown);
        return () => document.removeEventListener('keydown', handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => { setResultsOpen(false); setStageToggles({}); setShowFinished({}); setDetailsOpen(false); }, [selectedMeetingId]);

    useEffect(() => {
        if (showPostMeetingCard && postMeetingCardRef.current) {
            setTimeout(() => postMeetingCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 150);
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [showPostMeetingCard, selectedMeetingId]);

    const applyPostMeetingData = (base: BodyCorporate): BodyCorporate => {
        let updated = { ...base };
        postMeetingFields.forEach(f => {
            if (f.fieldKey === 'levyDueDates') return;
            const val = postMeetingFormData[f.id];
            // Only what was changed on the card, so blanks and old figures never replace the record.
            if (val !== undefined && val !== initialPostMeeting.current[f.id]) {
                (updated as any)[f.fieldKey] = f.fieldKey === 'managementFee' ? (parseFloat(val) || 0) : f.fieldKey === 'numberOfCommitteeMembers' ? (parseInt(val) || 0) : val;
            }
        });
        // The card does not ask for the date of new balances, so the old one no longer applies.
        if (updated.operatingFundBalance !== base.operatingFundBalance || updated.reserveFundBalance !== base.reserveFundBalance) updated.fundBalancesAsAt = undefined;
        if (postMeetingFields.some(f => f.fieldKey === 'levyInstalments') && !sameValue(postMeetingSchedule, base.levyDueDateSchedule || [])) {
            const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
            (updated as any).levyDueDateSchedule = postMeetingSchedule;
            (updated as any).levyDueDates = postMeetingSchedule.map(e => `${e.day} ${months[e.month - 1]}`).join(', ');
        }
        const updatedMeeting: Partial<Meeting> = { ...meetingForm, postMeetingUpdateSaved: true };
        const resolvedId = selectedMeetingId === 'new' ? newMeetingId.current : selectedMeetingId!;
        const finalMeeting = asSaved({ id: resolvedId, type: updatedMeeting.type || 'AGM', date: updatedMeeting.date || '', time: updatedMeeting.time || '10:00', venue: updatedMeeting.venue || 'TBC', ...updatedMeeting } as Meeting);
        const currentMeetings = updated.meetings || [];
        updated = {
            ...updated,
            meetings: selectedMeetingId === 'new'
                ? [...currentMeetings, finalMeeting]
                : currentMeetings.map(m => m.id === resolvedId ? finalMeeting : m),
        };
        return updated;
    };

    const noiAnswerLogs = (updated: BodyCorporate): string[] => (updated.meetings || []).flatMap(m => {
        const was = (baseline.meetings || []).find(x => x.id === m.id)?.noiNotApplicable;
        if (!asksAboutNoi(m) || m.noiNotApplicable === undefined || m.noiNotApplicable === was) return [];
        return [`${m.type} on ${formatDateNZ(m.date)}: NOI ${m.noiNotApplicable ? 'not needed' : 'needed'}${was === undefined ? '' : ' (changed)'}`];
    });

    const saveAndLog = async (updated: BodyCorporate, ...changes: string[]) => {
        const extraLog = [...changes, ...noiAnswerLogs(updated)].join(' | ');
        setSaving(true);
        const saved = await onSave(baseline, updated, [...deletedMeetingIds.current]);
        setSaving(false);
        if (!saved || !currentUser) return;
        const logs = extraLog ? [...pendingLogs.current, { id: `edit-${Date.now()}`, text: extraLog }] : pendingLogs.current;
        pendingLogs.current = [];
        try {
            await Promise.all(logs.map(l => addActionComment(l.id, updated.id, l.text, currentUser)));
        } catch {
            showToast('Your changes were saved, but the History entry was not.', 'error');
        }
    };

    const handleSavePostMeeting = () => {
        const requiredMissing = postMeetingFields.filter(f => f.required && !postMeetingFormData[f.id]?.trim());
        if (requiredMissing.length > 0) {
            showToast(`Please fill in: ${requiredMissing.map(f => f.label).join(', ')}`, 'error');
            return;
        }
        void saveAndLog(applyPostMeetingData(form));
    };

    const handleMarkAllAfterMeeting = () => {
        // The minutes and the AGM results are left, because their own dates and figures must be real.
        const left = (item: MeetingChecklistItem) => item.action === 'minutes_issued' || (item.action === 'results' && meetingForm.type === 'AGM');
        const todo = checklist.AFTER_MEETING.filter(item => !isDoneItem(item));
        setMeetingForm(todo.filter(i => !left(i)).reduce<Partial<Meeting>>((m, item) => ({ ...m, ...setItemDone(item, m, true) }), meetingForm));
        const kept = todo.filter(left).map(i => i.label);
    if (!meetingForm.minutesIssued && !todo.some(i => i.action === 'minutes_issued')) kept.push('Mark Minutes Issued');
        if (kept.length) showToast(`Still to do: ${kept.join(', ')}`, 'info');
    };

    const workflowSteps = systemSettings.insuranceSettings?.workflowSteps || [];
    const insuranceProgress = getInsuranceTicks(form, systemSettings.insuranceSettings);
    const stepsOpen = getStepsOpenDate(form, systemSettings.insuranceSettings);
    const stepsNotOpen = !!stepsOpen && stepsOpen > new Date();
    const insuranceJob = getInsuranceJob(form, systemSettings.insuranceSettings);
    const valuationCurrent = isValuationCurrent(form, systemSettings.insuranceSettings);

    const toggleInsuranceStep = (stepId: string) => {
        if (!currentUser || !stepId || stepsNotOpen) return;
        const { allDone, changes } = setInsuranceStep(form, systemSettings.insuranceSettings, stepId, !insuranceProgress[stepId]?.completed, currentUser);
        if (allDone) setShowRenewalPrompt(true);
        setForm({ ...form, ...changes });
    };

    const confirmRenewal = (newExpiry: string) => {
        const { changes, log } = finishInsuranceCycle(form, newExpiry);
        pendingLogs.current.push({ id: `ren-${Date.now()}`, text: log });
        setForm(f => ({ ...f, ...changes }));
        setShowRenewalPrompt(false);
    };

    const handleBwofDateChange = (newDate: string) => {
        if (!newDate) return;
        setBwofRenewalPrompt({ show: true, pendingDate: newDate });
    };

    const handleBwofRemove = () => {
        const oldExpiry = form.bwofExpiry;
        pendingLogs.current.push({ id: `bwof-rem-${Date.now()}`, text: `BWOF expiry removed (was ${oldExpiry || 'N/A'}).` });
        setForm(f => ({ ...f, bwofExpiry: '' }));
    };

    const confirmBwofRenewal = () => {
        const oldExpiry = form.bwofExpiry;
        const newExpiry = bwofRenewalPrompt.pendingDate;
        pendingLogs.current.push({ id: `bwof-${Date.now()}`, text: `BWOF Renewal Confirmed. Statutory expiry advanced from ${oldExpiry || 'N/A'} to ${newExpiry}.` });
        setForm(f => ({ ...f, hasBwof: true, bwofExpiry: newExpiry }));
        setBwofRenewalPrompt({ show: false, pendingDate: '' });
    };

    const sortedMeetings = [...(form.meetings || [])].sort((a,b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    const computeMeetingDates = (dateStr: string) => {
        const mDate = parseDate(dateStr) || new Date(NaN);
        const shift = (days: number) => toLocalISO(addDays(mDate, days));
        const s = getMeetingDateSettings(form, systemSettings);
        return {
            noiPref: shift(-s.noiPreferDays),
            noiDead: shift(-s.noiDeadlineDays),
            nomPref: shift(-s.nomPreferDays),
            nomDead: shift(-s.nomDeadlineDays),
            minutesPref: shift(s.minutesPreferDays),
            minutesDead: shift(s.minutesDeadlineDays),
        };
    };

    const toggleStatutoryField = (field: keyof BodyCorporate) => {
        setForm(prev => ({ ...prev, [field]: !prev[field] }));
    };

    const handleDetailChange = (field: keyof BodyCorporate, value: string) => {
        setForm(prev => ({ ...prev, [field]: value }));
    };

    const handleSaveConflictEntry = () => {
        const entry: ConflictEntry = {
            id: selectedConflictId === 'new' ? `conflict_${Date.now()}` : selectedConflictId!,
            memberName: conflictForm.memberName || '',
            matter: conflictForm.matter || '',
            conflictNature: conflictForm.conflictNature || '',
            dateDisclosed: conflictForm.dateDisclosed || '',
            breachOccurred: conflictForm.breachOccurred || '',
            breachNotifiedDate: conflictForm.breachNotifiedDate || '',
        };
        const current = form.conflictRegister || [];
        const updated = selectedConflictId === 'new'
            ? [...current, entry]
            : current.map(e => e.id === selectedConflictId ? entry : e);
        setForm({ ...form, conflictRegister: updated });
        setSelectedConflictId(null);
        setConflictForm({});
    };

    const handleDeleteConflictEntry = (id: string) => {
        setForm({ ...form, conflictRegister: (form.conflictRegister || []).filter(e => e.id !== id) });
        if (selectedConflictId === id) { setSelectedConflictId(null); setConflictForm({}); }
    };

    const buildConflictRegisterHtml = () => {
        const template = systemSettings.conflictRegisterTemplate || DEFAULT_CONFLICT_REGISTER_TEMPLATE;
        const entries = form.conflictRegister || [];
        const rows = entries.length > 0
            ? entries.map(e => `<tr>
                <td style="border:1px solid #000;padding:5pt;vertical-align:top;">${e.memberName}</td>
                <td style="border:1px solid #000;padding:5pt;vertical-align:top;">${e.matter}</td>
                <td style="border:1px solid #000;padding:5pt;vertical-align:top;">${e.conflictNature}</td>
                <td style="border:1px solid #000;padding:5pt;vertical-align:top;">${e.dateDisclosed ? new Date(e.dateDisclosed).toLocaleDateString('en-NZ') : ''}</td>
                <td style="border:1px solid #000;padding:5pt;vertical-align:top;text-align:center;">${e.breachOccurred}</td>
                <td style="border:1px solid #000;padding:5pt;vertical-align:top;">${e.breachOccurred === 'YES' && e.breachNotifiedDate ? new Date(e.breachNotifiedDate).toLocaleDateString('en-NZ') : ''}</td>
            </tr>`).join('')
            : `<tr><td colspan="6" style="border:1px solid #000;padding:5pt;text-align:center;color:#666;font-style:italic;">No entries recorded.</td></tr>`;
        return template
            .replace(/\{\{BC_NAME\}\}/g, form.name || '')
            .replace(/\{\{BC_NUMBER\}\}/g, form.bcNumber || '')
            .replace(/\{\{GENERATED_DATE\}\}/g, new Date().toLocaleDateString('en-NZ'))
            .replace(/\{\{CONFLICT_REGISTER_ROWS\}\}/g, rows);
    };

    const downloadConflictRegisterWord = () => {
        const html = buildConflictRegisterHtml();
        const wordHtml = `<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'><head><meta charset='utf-8'><title>Conflict Register - ${form.name}</title><style>body{font-family:Arial,sans-serif;margin:40px;}table{border-collapse:collapse;width:100%;}@page{size:A4 landscape;margin:20mm;}</style></head><body>${html}</body></html>`;
        const blob = new Blob(['﻿', wordHtml], { type: 'application/msword' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Conflict-Register-${form.name || form.bcNumber}.doc`;
        a.click();
        URL.revokeObjectURL(url);
    };

    const downloadConflictRegisterPdf = () => {
        const html = buildConflictRegisterHtml();
        const win = window.open('', '_blank');
        if (win) {
            win.document.write(`<!DOCTYPE html><html><head><title>Conflict Register - ${form.name}</title><style>body{font-family:Arial,sans-serif;margin:40px;}@page{size:A4 landscape;margin:0;}@media print{body{margin:0;padding:15mm;}}</style></head><body>${html}</body></html>`);
            win.document.close();
            win.focus();
            setTimeout(() => win.print(), 500);
        }
    };

    const handleUnitCsvImport = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
            const text = (ev.target?.result as string) || '';
            const lines = text.split(/\r?\n/).filter(l => l.trim());
            const parsed: UnitEntry[] = [];
            const errors: string[] = [];
            lines.forEach((line, i) => {
                const parts = line.split(',').map(p => p.trim().replace(/^["']|["']$/g, ''));
                if (parts.length < 2 || !parts[0]) return;
                const ui = parseFloat(parts[1]);
                if (isNaN(ui) || ui <= 0) { errors.push(`Row ${i + 1}: invalid utility interest "${parts[1]}"`); return; }
                parsed.push({ unitNumber: parts[0], utilityInterest: ui });
            });
            if (errors.length > 0) { showToast(`CSV import errors: ${errors.join('; ')}`, 'error'); return; }
            if (parsed.length === 0) { showToast('No valid rows found in the CSV.', 'error'); return; }
            setUnitImportPreview(parsed);
        };
        reader.readAsText(file);
        e.target.value = '';
    };

    const handleSaveWithLogs = async () => {
        if (resultsUnsaved) {
            showToast('Save or cancel the AGM results first.', 'error');
            setActiveTab('meetings');
            return;
        }
        if (noiAnswerMissing()) { setActiveTab('meetings'); return; }
        const { updatedForm } = applyMeetingForm();
        const changes: string[] = [];
        if (form.managerName !== complex.managerName)
            changes.push(`Account Manager changed from "${complex.managerName || 'Unassigned'}" to "${form.managerName || 'Unassigned'}"`);
        if (form.financialYearStart !== complex.financialYearStart)
            changes.push(`FY Start changed from "${complex.financialYearStart || 'N/A'}" to "${form.financialYearStart || 'N/A'}"`);
        if (form.financialYearEnd !== complex.financialYearEnd)
            changes.push(`FY End changed from "${complex.financialYearEnd || 'N/A'}" to "${form.financialYearEnd || 'N/A'}"`);
        if (form.numberOfCommitteeMeetings !== complex.numberOfCommitteeMeetings)
            changes.push(`Contracted Committee Meetings changed from ${complex.numberOfCommitteeMeetings || 0} to ${form.numberOfCommitteeMeetings || 0}`);
        if (form.managementFee !== complex.managementFee)
            changes.push(`Management Fee changed from $${complex.managementFee || 0} to $${form.managementFee || 0}`);
        if (form.approvedBudget !== complex.approvedBudget)
            changes.push(`Approved Budget changed from "${complex.approvedBudget || 'N/A'}" to "${form.approvedBudget || 'N/A'}"`);
        if (form.numberOfCommitteeMembers !== complex.numberOfCommitteeMembers)
            changes.push(`Number of Committee Members changed from ${complex.numberOfCommitteeMembers || 0} to ${form.numberOfCommitteeMembers || 0}`);
        await saveAndLog(updatedForm, ...changes);
    };

    return (
        <div className="fixed inset-0 !mt-0 z-50 bg-black/60 flex items-center justify-center p-2 sm:p-4">
            <div ref={modalRef} tabIndex={-1} className="relative bg-white dark:bg-slate-900 w-full max-w-6xl max-h-[95vh] overflow-hidden flex flex-col shadow-2xl rounded-2xl outline-none">
                <div className="p-5 border-b dark:border-slate-800 flex justify-between bg-slate-50 dark:bg-slate-950 flex-shrink-0">
                    <div>
                        <h2 className="text-xl font-bold dark:text-white">{form.name}</h2>
                        <p className="text-slate-500 dark:text-slate-400 text-xs font-mono">{form.bcNumber} • {form.address}</p>
                    </div>
                    <div className="flex items-start gap-2 flex-shrink-0 ml-3">
                    {!complex.isArchived && hasPermission('generate_documents') && <button onClick={() => navigate(`/document-preparation?bc=${complex.id}`)} aria-label="Meeting documents" title="Meeting documents" className={HEADER_BTN}><FileText size={14} /><span className="hidden md:inline">Meeting documents</span></button>}
                    {!complex.isArchived && hasPermission('generate_disclosure') && <button onClick={() => navigate(`/disclosure?bc=${complex.id}`)} aria-label="Create disclosure" title="Create disclosure" className={HEADER_BTN}><FileSignature size={14} /><span className="hidden md:inline">Create disclosure</span></button>}
                    <button onClick={isDirty ? () => setShowDiscardConfirm(true) : onClose} aria-label="Close" className="p-2 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-full transition-colors"><X size={20} /></button>
                    </div>
                </div>

                {/* Status strip: every key date, once */}
                <div className="flex gap-2 overflow-x-auto md:flex-wrap items-center px-5 py-2.5 border-b dark:border-slate-800 bg-white dark:bg-slate-900 flex-shrink-0">
                    <button onClick={() => setActiveTab('insurance')} className={`${PILL} ${insuranceDaysFromNow === null ? PILL_TONE.amber : insuranceExpired ? PILL_TONE.red : insuranceDaysFromNow <= 30 ? PILL_TONE.amber : PILL_TONE.green}`}>
                        {insuranceExpired ? <ShieldAlert size={12} /> : <ShieldCheck size={12} />}
                        {insuranceDaysFromNow === null ? 'Insurance expiry not recorded'
                            : insuranceExpired ? `Insurance expired ${formatDateNZ(form.insuranceExpiry)}`
                            : `Insurance to ${formatDateNZ(form.insuranceExpiry)} (${insuranceDaysFromNow} day${insuranceDaysFromNow !== 1 ? 's' : ''})`}
                    </button>
                    {(form.hasBwof || form.bwofExpiry) && (
                        <button onClick={() => setActiveTab('compliance')} className={`${PILL} ${bwofState === 'expired' ? PILL_TONE.red : bwofState === 'ok' ? PILL_TONE.green : PILL_TONE.amber}`}>
                            <ClipboardCheck size={12} />
                            BWOF {{ ok: 'valid to', due: 'due', expired: 'expired', none: '' }[bwofState]} {bwofState === 'none' ? 'date not recorded' : formatDateNZ(form.bwofExpiry)}
                        </button>
                    )}
                    {meetingsLoaded && (
                        <button onClick={() => setActiveTab('meetings')} className={`${PILL} ${nextMeeting ? PILL_TONE.blue : PILL_TONE.grey}`}>
                            <Calendar size={12} />
                            {nextMeeting ? `Next ${nextMeeting.type}: ${formatDateNZ(nextMeeting.date)}` : 'No meeting scheduled'}
                        </button>
                    )}
                    <button onClick={() => setActiveTab('meetings')} className={`${PILL} ${PILL_TONE.grey}`}>
                        <History size={12} /> Last AGM {form.previousAgmDate ? formatDateNZ(form.previousAgmDate) : 'not recorded'}
                    </button>
                    {levyDebt && (
                        <button onClick={() => setActiveTab('levy')} className={`${PILL} ${PILL_TONE.red}`}>
                            <DollarSign size={12} /> Levies overdue: {levyDebt.count} ({levyDebt.stage})
                        </button>
                    )}
                </div>

                {/* The next job, with the rest one click away */}
                {jobs.length > 0 && (
                    <div className="border-b dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex-shrink-0">
                        <div className="flex items-center gap-3 px-5 py-2">
                            {jobTiming(jobs[0]) === 'now' ? <AlertTriangle size={15} className="text-red-600 dark:text-red-400 flex-shrink-0" /> : <Clock size={15} className="text-amber-700 dark:text-amber-400 flex-shrink-0" />}
                            <p className="flex-1 min-w-0 text-[13px] leading-snug text-slate-700 dark:text-slate-200"><span className="font-bold">Next job:</span> {jobText(jobs[0])}</p>
                            {jobTab(jobs[0]) !== activeTab && <button onClick={() => setActiveTab(jobTab(jobs[0]))} className="text-xs font-bold text-pink-700 dark:text-pink-400 hover:underline whitespace-nowrap">Go to it</button>}
                            {jobs.length > 1 && <button onClick={() => setShowJobs(s => !s)} aria-expanded={showJobs} className="text-xs font-bold text-slate-600 dark:text-slate-300 hover:underline whitespace-nowrap">{showJobs ? 'Hide jobs' : `All ${jobs.length} jobs`}</button>}
                        </div>
                        {showJobs && jobs.length > 1 && (
                            <ul className="max-h-40 overflow-y-auto border-t dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                                {jobs.slice(1).map(r => (
                                    <li key={r.id}><button onClick={() => { setActiveTab(jobTab(r)); setShowJobs(false); }} className="w-full text-left px-5 py-1.5 text-[13px] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2">
                                        <span className={`w-2 h-2 rounded-full flex-shrink-0 ${jobTiming(r) === 'now' ? 'bg-red-500' : 'bg-amber-500'}`} />{jobText(r)}
                                    </button></li>
                                ))}
                            </ul>
                        )}
                    </div>
                )}

                <div className="flex border-b dark:border-slate-800 px-6 overflow-x-auto bg-white dark:bg-slate-900 transition-colors flex-shrink-0">
                    {([
                        { id: 'details', label: 'Property', icon: Building },
                        { id: 'meetings', label: 'Meetings', icon: Calendar, count: upcomingMeetingsCount },
                        { id: 'insurance', label: 'Insurance', icon: ShieldCheck },
                        { id: 'levy', label: 'Levy & Debt', icon: DollarSign },
                        { id: 'units', label: 'Units', icon: Hash },
                        { id: 'compliance', label: 'Compliance', icon: ClipboardCheck },
                        { id: 'disclosure', label: 'Disclosure', icon: FileSignature },
                        { id: 'logs', label: 'History', icon: History }
                    ] as Array<{ id: string; label: string; icon: React.ElementType; count?: number }>).map(tab => {
                        const Icon = tab.icon;
                        const tabJobs = jobs.filter(r => jobTab(r) === tab.id);
                        const overdue = tabJobs.some(r => jobTiming(r) === 'now') || (tab.id === 'insurance' && insuranceDaysFromNow !== null && insuranceExpired);
                        return (
                            <button key={tab.id} onClick={() => setActiveTab(tab.id as any)} className={`py-3.5 mr-3 text-xs font-bold border-b-[3px] transition-colors whitespace-nowrap flex items-center gap-1.5 ${activeTab === tab.id ? 'border-pink-600 text-pink-600 dark:text-pink-400' : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'}`}>
                                <Icon size={14} /><span>{tab.label}</span>
                                {(overdue || tabJobs.length > 0) && <span role="img" aria-label={overdue ? 'Has overdue work' : 'Has work coming up'} title={overdue ? 'Has overdue work' : 'Has work coming up'} className={`w-2 h-2 rounded-full flex-shrink-0 ${overdue ? 'bg-red-500' : 'bg-amber-500'}`} />}
                                {tab.count !== undefined && tab.count > 0 && <span className="px-1.5 py-0.5 rounded-full text-[12px] font-bold leading-none bg-pink-100 dark:bg-pink-900/30 text-pink-700 dark:text-pink-400">{tab.count}</span>}
                            </button>
                        );
                    })}
                </div>

                <div className={`flex-1 min-h-0 transition-colors relative ${activeTab === 'meetings' ? 'overflow-hidden flex flex-col sm:flex-row' : 'overflow-y-auto p-4 sm:p-8 bg-slate-50/30 dark:bg-slate-950/30'}`}>
                    {activeTab === 'details' && (
                        <div className="space-y-5">
                        <div>
                            <div className="space-y-4">
                                {canEditAdminFields && (
                                    <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-sm border dark:border-slate-800 space-y-4">
                                        <h3 className="text-[12px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-2 border-b dark:border-slate-800 pb-3">
                                            <Pencil size={16} className="text-pink-600 dark:text-pink-400" /> Property Information
                                        </h3>
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <div className="md:col-span-2">
                                                <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Complex Name</label>
                                                <input type="text" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500" value={form.name || ''} onChange={e => setForm({...form, name: e.target.value})} />
                                            </div>
                                            <div>
                                                <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">BC / IS Number</label>
                                                <input type="text" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500" value={form.bcNumber || ''} onChange={e => setForm({...form, bcNumber: e.target.value})} />
                                            </div>
                                            <div>
                                                <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Type</label>
                                                <select className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500" value={form.type || 'Body Corporate'} onChange={e => setForm({...form, type: e.target.value as import('../types').ComplexType})}>
                                                    <option value="Body Corporate">Body Corporate</option>
                                                    <option value="Incorporated Society">Incorporated Society</option>
                                                </select>
                                            </div>
                                            <div className="md:col-span-2">
                                                <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Address</label>
                                                <input type="text" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500" value={form.address || ''} onChange={e => setForm({...form, address: e.target.value})} />
                                            </div>
                                            <div>
                                                <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Number of Units</label>
                                                <input type="number" min={0} className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500" value={form.units || 0} onChange={e => setForm({...form, units: parseInt(e.target.value) || 0})} />
                                            </div>
                                        </div>
                                    </div>
                                )}
                                <div>
                                    {/* Portfolio */}
                                    <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-sm border dark:border-slate-800 space-y-5">
                                        <h3 className="text-[12px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-2 border-b dark:border-slate-800 pb-3">
                                            <Building size={16} className="text-pink-600 dark:text-pink-400" /> Portfolio
                                            {portfolioEditing ? (
                                                <button onClick={() => setPortfolioEditing(false)} className="ml-auto flex items-center gap-1 text-[12px] font-bold text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300 transition-colors"><Check size={12} /> Done</button>
                                            ) : (
                                                <button onClick={() => setPortfolioEditing(true)} className="ml-auto flex items-center gap-1 text-[12px] font-bold text-pink-600 dark:text-pink-400 hover:text-pink-700 transition-colors"><Pencil size={12} /> Edit</button>
                                            )}
                                        </h3>
                                        <div className="space-y-4">
                                            <div>
                                                <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Account Manager</label>
                                                {portfolioEditing && canEditAdminFields ? (
                                                    <select className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500" value={form.managerName || ''} onChange={e => setForm({...form, managerName: e.target.value})}>
                                                        <option value="">-- Choose Manager --</option>
                                                        {managers.map(m => <option key={m.id} value={m.name}>{m.name}</option>)}
                                                    </select>
                                                ) : (
                                                    <p className="text-sm font-medium text-slate-700 dark:text-slate-200 px-1 py-1">{form.managerName || 'Unassigned'}</p>
                                                )}
                                            </div>
                                            <div className="grid grid-cols-2 gap-4">
                                                <div>
                                                    <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">FY Start</label>
                                                    {portfolioEditing && canEditAdminFields ? (
                                                        <div className="flex gap-1.5">
                                                            <input type="number" min="1" max="31" placeholder="D" value={parseFyField(form.financialYearStart || '').day} onChange={e => setForm(f => ({ ...f, financialYearStart: `${e.target.value} ${parseFyField(f.financialYearStart || '').month || 'April'}` }))} className="w-14 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm text-center outline-none" />
                                                            <select value={parseFyField(form.financialYearStart || '').month} onChange={e => setForm(f => ({ ...f, financialYearStart: `${parseFyField(f.financialYearStart || '').day || '1'} ${e.target.value}` }))} className="flex-1 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none">
                                                                {FY_MONTHS.map(m => <option key={m}>{m}</option>)}
                                                            </select>
                                                        </div>
                                                    ) : (
                                                        <p className="text-sm font-medium text-slate-700 dark:text-slate-200 px-1 py-1">{form.financialYearStart || 'N/A'}</p>
                                                    )}
                                                </div>
                                                <div>
                                                    <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">FY End</label>
                                                    {portfolioEditing && canEditAdminFields ? (
                                                        <div className="flex gap-1.5">
                                                            <input type="number" min="1" max="31" placeholder="D" value={parseFyField(form.financialYearEnd || '').day} onChange={e => setForm(f => ({ ...f, financialYearEnd: `${e.target.value} ${parseFyField(f.financialYearEnd || '').month || 'March'}` }))} className="w-14 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm text-center outline-none" />
                                                            <select value={parseFyField(form.financialYearEnd || '').month} onChange={e => setForm(f => ({ ...f, financialYearEnd: `${parseFyField(f.financialYearEnd || '').day || '31'} ${e.target.value}` }))} className="flex-1 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none">
                                                                {FY_MONTHS.map(m => <option key={m}>{m}</option>)}
                                                            </select>
                                                        </div>
                                                    ) : (
                                                        <p className="text-sm font-medium text-slate-700 dark:text-slate-200 px-1 py-1">{form.financialYearEnd || 'N/A'}</p>
                                                    )}
                                                </div>
                                            </div>
                                            <div
                                                className={`flex items-center justify-between p-3 rounded-2xl border dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/50 select-none ${portfolioEditing && canEditAdminFields ? 'cursor-pointer' : 'cursor-default'}`}
                                                onClick={() => portfolioEditing && canEditAdminFields && setForm(f => ({ ...f, isGstRegistered: !f.isGstRegistered }))}
                                            >
                                                <div className="flex flex-col">
                                                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300">GST Registered</span>
                                                    <span className="text-[12px] text-slate-500 dark:text-slate-400">Used in S146 disclosure</span>
                                                </div>
                                                <div className={`w-12 h-6 rounded-full p-1 transition-colors ${form.isGstRegistered ? 'bg-pink-600' : 'bg-slate-300 dark:bg-slate-700'}`}>
                                                    <div className={`w-4 h-4 bg-white rounded-full transition-transform ${form.isGstRegistered ? 'translate-x-6' : 'translate-x-0'}`}></div>
                                                </div>
                                            </div>
                                            <div>
                                                <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Management Fee (Annual)</label>
                                                {feeEditing ? (
                                                    <div className="flex gap-2 items-center">
                                                        <div className="relative flex-1">
                                                            <DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" size={16} />
                                                            <input autoFocus type="number" className="w-full pl-10 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500" value={form.managementFee || 0} onChange={e => setForm({...form, managementFee: parseFloat(e.target.value) || 0})} placeholder="0.00" />
                                                        </div>
                                                        <button onClick={() => setFeeEditing(false)} className="px-3 py-2 bg-pink-600 hover:bg-pink-700 text-white rounded-xl text-xs font-bold transition-colors">Done</button>
                                                        <button onClick={() => { setForm({...form, managementFee: complex.managementFee}); setFeeEditing(false); }} className="px-3 py-2 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition-colors">Cancel</button>
                                                    </div>
                                                ) : (
                                                    <div className="flex items-center justify-between px-3 py-2.5 border dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-800">
                                                        <div className="flex items-center gap-2">
                                                            <DollarSign size={16} className="text-slate-500 dark:text-slate-400" />
                                                            <span className="text-sm font-medium text-slate-700 dark:text-slate-200">{(form.managementFee || 0).toLocaleString('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                                        </div>
                                                        <button onClick={() => setFeeEditing(true)} className="flex items-center gap-1.5 text-[12px] font-bold text-pink-600 dark:text-pink-400 hover:text-pink-700 transition-colors">
                                                            <Pencil size={12} /> Edit
                                                        </button>
                                                    </div>
                                                )}
                                            </div>
                                            <div>
                                                <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Contracted Committee Meetings</label>
                                                {portfolioEditing && canEditAdminFields ? (
                                                    <div className="relative">
                                                        <Clock className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" size={16} />
                                                        <input type="number" className="w-full pl-10 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500" value={form.numberOfCommitteeMeetings || 0} onChange={e => setForm({...form, numberOfCommitteeMeetings: parseInt(e.target.value) || 0})} placeholder="0" />
                                                    </div>
                                                ) : (
                                                    <div className="flex items-center gap-2 px-1 py-1">
                                                        <Clock size={16} className="text-slate-500 dark:text-slate-400" />
                                                        <p className="text-sm font-medium text-slate-700 dark:text-slate-200">{form.numberOfCommitteeMeetings || 0}</p>
                                                    </div>
                                                )}
                                            </div>
                                            <div>
                                                <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Management Start Date</label>
                                                {portfolioEditing && canEditAdminFields ? (
                                                    <input type="date" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500" value={form.managementStartDate || ''} onChange={e => setForm({...form, managementStartDate: e.target.value})} />
                                                ) : (
                                                    <p className="text-sm font-medium text-slate-700 dark:text-slate-200 px-1 py-1">{form.managementStartDate ? formatDateNZ(form.managementStartDate) : 'N/A'}</p>
                                                )}
                                            </div>
                                            <div>
                                                <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Onboarding Type</label>
                                                {portfolioEditing && canEditAdminFields ? (
                                                    <select className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500" value={form.onboardingType || ''} onChange={e => setForm({...form, onboardingType: e.target.value as import('../types').OnboardingType || undefined})}>
                                                        <option value="">— Not set —</option>
                                                        <option value="New Development">New Development</option>
                                                        <option value="Takeover">Takeover</option>
                                                    </select>
                                                ) : (
                                                    <p className="text-sm font-medium text-slate-700 dark:text-slate-200 px-1 py-1">{form.onboardingType || 'N/A'}</p>
                                                )}
                                            </div>
                                            <div>
                                                <div className="flex justify-between items-center mb-1">
                                                    <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400">Last AGM Date</label>
                                                    {form.previousAgmDate === calculatedAgmDate && calculatedAgmDate && (
                                                        <span className="flex items-center gap-1 text-[12px] font-bold text-pink-700 dark:text-pink-400 bg-pink-50 dark:bg-pink-900/30 px-1.5 py-0.5 rounded-full animate-pulse">
                                                            <Sparkles size={8} /> Smart Value
                                                        </span>
                                                    )}
                                                </div>
                                                {portfolioEditing ? (
                                                    <div className="relative">
                                                        <Calendar className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" size={16} />
                                                        <input type="date" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm" value={form.previousAgmDate || ''} onChange={e => setForm({...form, previousAgmDate: e.target.value})} />
                                                    </div>
                                                ) : (
                                                    <p className="text-sm font-medium text-slate-700 dark:text-slate-200 px-1 py-1">{form.previousAgmDate ? formatDateNZ(form.previousAgmDate) : 'N/A'}</p>
                                                )}
                                                <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-1 italic leading-tight">Auto-fills from the most recent past AGM in scheduled meetings. Manual entry allowed.</p>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                                {/* Building Manager */}
                                <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-sm border dark:border-slate-800 space-y-5">
                                    <h3 className="text-[12px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-2 border-b dark:border-slate-800 pb-3">
                                        <UserCircle size={16} className="text-pink-600 dark:text-pink-400" /> Building Manager
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (hasBuildingManager) {
                                                    setHasBuildingManager(false);
                                                    setForm(f => ({ ...f, buildingManagerName: '', buildingManagerPhone: '', buildingManagerEmail: '' }));
                                                } else {
                                                    setHasBuildingManager(true);
                                                }
                                            }}
                                            className="ml-auto text-[12px] font-bold text-pink-600 dark:text-pink-400 hover:text-pink-700 dark:hover:text-pink-300 transition-colors"
                                        >
                                            {hasBuildingManager ? 'Remove' : '+ Add'}
                                        </button>
                                    </h3>
                                    {hasBuildingManager ? (
                                        <div className="space-y-4">
                                            <div>
                                                <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Name</label>
                                                <input type="text" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-3 text-sm" value={form.buildingManagerName || ''} onChange={e => setForm({...form, buildingManagerName: e.target.value})} />
                                            </div>
                                            <div>
                                                <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Contact Details</label>
                                                <div className="space-y-2">
                                                    <div className="relative">
                                                        <Phone className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" size={14} />
                                                        <input type="text" className="w-full pl-10 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-xs" placeholder="Phone" value={form.buildingManagerPhone || ''} onChange={e => setForm({...form, buildingManagerPhone: e.target.value})} />
                                                    </div>
                                                    <div className="relative">
                                                        <Mail className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" size={14} />
                                                        <input type="email" className="w-full pl-10 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-xs" placeholder="Email" value={form.buildingManagerEmail || ''} onChange={e => setForm({...form, buildingManagerEmail: e.target.value})} />
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="flex flex-col items-center justify-center py-8 gap-2 text-center">
                                            <UserCircle size={28} className="text-slate-200 dark:text-slate-700" />
                                            <p className="text-xs text-slate-500 dark:text-slate-400 italic">No building manager assigned</p>
                                        </div>
                                    )}
                                </div>
                                {/* Notes */}
                                <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-sm border dark:border-slate-800 space-y-3">
                                    <h3 className="text-[12px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-2 border-b dark:border-slate-800 pb-3">
                                        <MessageSquareMore size={16} className="text-pink-600 dark:text-pink-400" /> Notes
                                    </h3>
                                    <textarea
                                        className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-3 text-sm resize-none outline-none focus:ring-1 focus:ring-pink-500 min-h-[120px]"
                                        placeholder="Add internal notes for this complex..."
                                        value={form.notes || ''}
                                        onChange={e => setForm({...form, notes: e.target.value})}
                                    />
                                </div>
                            </div>
                        </div>
                        </div>
                    )}

                    {activeTab === 'levy' && (
                        <div className="space-y-6">
                        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-sm border dark:border-slate-800 space-y-5">
                            <h3 className="text-[12px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-2 border-b dark:border-slate-800 pb-3">
                                <DollarSign size={16} className="text-pink-600 dark:text-pink-400" /> Body Corporate Bank Account &amp; Levy
                                {!canEditAdminFields && <Lock size={12} className="text-slate-500 dark:text-slate-400 ml-auto" />}
                            </h3>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Account Name</label>
                                    {canEditAdminFields ? (
                                        <input type="text" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500" value={form.bcAccountName || ''} onChange={e => setForm({...form, bcAccountName: e.target.value})} placeholder="e.g. BC 12345 Sunset Apartments" />
                                    ) : (
                                        <p className="text-sm font-medium text-slate-700 dark:text-slate-200 px-1 py-1">{form.bcAccountName || 'N/A'}</p>
                                    )}
                                </div>
                                <div>
                                    <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Account Number</label>
                                    {canEditAdminFields ? (
                                        <input type="text" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500" value={form.bcAccountNumber || ''} onChange={e => setForm({...form, bcAccountNumber: e.target.value})} placeholder="e.g. 02-0108-0123456-000" />
                                    ) : (
                                        <p className="text-sm font-medium text-slate-700 dark:text-slate-200 px-1 py-1">{form.bcAccountNumber || 'N/A'}</p>
                                    )}
                                </div>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t dark:border-slate-800">
                                <div>
                                    <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Levy Instalments (per year)</label>
                                    <select
                                        className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500"
                                        value={form.levyInstalments || ''}
                                        onChange={e => {
                                            const count = e.target.value;
                                            const n = parseInt(count) || 0;
                                            const existing = form.levyDueDateSchedule || [];
                                            const baseYear = new Date().getFullYear() + 1;
                                            const first = existing[0] || { month: 1, day: 1, year: baseYear };
                                            const monthly = buildMonthlySchedule(n, first.month, first.day, first.year ?? baseYear);
                                            const newSchedule = Array.from({ length: n }, (_, i) => existing[i] || monthly[i]);
                                            setForm({ ...form, levyInstalments: count, levyDueDateSchedule: n > 0 ? newSchedule : undefined });
                                        }}
                                    >
                                        <option value="">Select</option>
                                        {Array.from({ length: 12 }, (_, i) => i + 1).map(n => (
                                            <option key={n} value={String(n)}>{n}</option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Debt Collection Reminder (days after due date)<FieldHint text="Number of days after a levy due date before a debt collection reminder alert appears on the Dashboard. E.g. 14 = alert fires 14 days after the levy was due." /></label>
                                    <input
                                        type="number"
                                        min={1}
                                        className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500"
                                        value={form.debtCollectionReminderDays ?? ''}
                                        onChange={e => setForm({ ...form, debtCollectionReminderDays: e.target.value ? parseInt(e.target.value) : undefined })}
                                        placeholder="7 (default)"
                                    />
                                </div>
                                {(form.levyDueDateSchedule || []).length > 0 && (
                                    <div className="col-span-full space-y-3">
                                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400">Levy Due Dates</label>
                                        <div className="flex items-end gap-2 flex-wrap bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5">
                                            <span className="text-[12px] font-bold text-slate-500 dark:text-slate-400 self-center">Quick fill:</span>
                                            <div>
                                                <label className="block text-[12px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">Day</label>
                                                <input type="number" min={1} max={31} value={settingsQf.day} onChange={e => setSettingsQf(q => ({ ...q, day: parseInt(e.target.value) || 1 }))} className="w-12 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg p-1.5 text-sm outline-none focus:ring-1 focus:ring-pink-500 text-center" />
                                            </div>
                                            <div>
                                                <label className="block text-[12px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">Start month</label>
                                                <select value={settingsQf.month} onChange={e => setSettingsQf(q => ({ ...q, month: parseInt(e.target.value) }))} className="border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg p-1.5 text-sm outline-none focus:ring-1 focus:ring-pink-500">
                                                    {['January','February','March','April','May','June','July','August','September','October','November','December'].map((m, mi) => <option key={mi + 1} value={mi + 1}>{m}</option>)}
                                                </select>
                                            </div>
                                            <div>
                                                <label className="block text-[12px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">Year</label>
                                                <input type="number" min={2024} max={2099} value={settingsQf.year} onChange={e => setSettingsQf(q => ({ ...q, year: parseInt(e.target.value) || new Date().getFullYear() + 1 }))} className="w-20 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg p-1.5 text-sm outline-none focus:ring-1 focus:ring-pink-500 text-center" />
                                            </div>
                                            <button type="button" onClick={() => { const n = parseInt(form.levyInstalments || '0') || 0; if (n > 0) setForm({ ...form, levyDueDateSchedule: buildMonthlySchedule(n, settingsQf.month, settingsQf.day, settingsQf.year) }); }} className="px-3 py-1.5 bg-pink-600 hover:bg-pink-600 text-white text-xs font-bold rounded-lg whitespace-nowrap">Fill Monthly →</button>
                                            {(() => {
                                                const sched = form.levyDueDateSchedule || [];
                                                const hasYears = sched.some(e => e.year != null);
                                                if (!hasYears) return null;
                                                const maxYr = Math.max(...sched.map(e => e.year ?? 0));
                                                const nextYr = maxYr + 1;
                                                if (sched.some(e => e.year === nextYr)) return null;
                                                const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
                                                return (
                                                    <button type="button" onClick={() => {
                                                        const copied = sched.filter(e => e.year === maxYr).map(e => ({
                                                            ...e,
                                                            year: nextYr,
                                                            day: (e.month === 2 && e.day === 29 && !isLeap(nextYr)) ? 28 : e.day
                                                        }));
                                                        setForm(prev => ({ ...prev, levyDueDateSchedule: [...(prev.levyDueDateSchedule || []), ...copied] }));
                                                    }} className="px-3 py-1.5 bg-slate-500 hover:bg-slate-600 text-white text-xs font-bold rounded-lg whitespace-nowrap">
                                                        Copy to {nextYr} →
                                                    </button>
                                                );
                                            })()}
                                        </div>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                            {(form.levyDueDateSchedule || []).map((entry, idx) => (
                                                <div key={idx} className="border dark:border-slate-700 rounded-xl px-3 py-2 space-y-2">
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-[12px] font-bold text-slate-500 dark:text-slate-400 w-16 shrink-0">Instal. {idx + 1}</span>
                                                        <input
                                                            type="number"
                                                            min={1}
                                                            max={31}
                                                            title="Changing this day updates all instalments"
                                                            className="w-12 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg p-1.5 text-sm outline-none focus:ring-1 focus:ring-pink-500 text-center"
                                                            value={entry.day}
                                                            onChange={e => {
                                                                const day = parseInt(e.target.value) || 1;
                                                                setForm({ ...form, levyDueDateSchedule: (form.levyDueDateSchedule || []).map(en => ({ ...en, day })) });
                                                            }}
                                                        />
                                                        <select
                                                            className="flex-1 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg p-1.5 text-sm outline-none focus:ring-1 focus:ring-pink-500"
                                                            value={entry.month}
                                                            onChange={e => {
                                                                const schedule = [...(form.levyDueDateSchedule || [])];
                                                                schedule[idx] = { ...schedule[idx], month: parseInt(e.target.value) };
                                                                setForm({ ...form, levyDueDateSchedule: schedule });
                                                            }}
                                                        >
                                                            {['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].map((m, mi) => (
                                                                <option key={mi + 1} value={mi + 1}>{m}</option>
                                                            ))}
                                                        </select>
                                                        <input
                                                            type="number"
                                                            min={2020}
                                                            max={2099}
                                                            className="w-16 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg p-1.5 text-sm outline-none focus:ring-1 focus:ring-pink-500 text-center"
                                                            value={entry.year ?? new Date().getFullYear()}
                                                            onChange={e => {
                                                                const schedule = [...(form.levyDueDateSchedule || [])];
                                                                const yr = parseInt(e.target.value);
                                                                schedule[idx] = { ...schedule[idx], year: yr >= 2020 ? yr : undefined };
                                                                setForm({ ...form, levyDueDateSchedule: schedule });
                                                            }}
                                                        />
                                                    </div>
                                                    <div className="flex items-center gap-2 pl-[72px]">
                                                        <input
                                                            type="text"
                                                            placeholder="Label (optional, e.g. Interim Levy)"
                                                            className="flex-1 border dark:border-slate-700 dark:bg-slate-800/60 dark:text-white rounded-lg p-1.5 text-xs outline-none focus:ring-1 focus:ring-pink-500 placeholder:text-slate-400"
                                                            value={entry.label || ''}
                                                            onChange={e => {
                                                                const schedule = [...(form.levyDueDateSchedule || [])];
                                                                schedule[idx] = { ...schedule[idx], label: e.target.value || undefined };
                                                                setForm({ ...form, levyDueDateSchedule: schedule });
                                                            }}
                                                        />
                                                        <div className="flex items-center gap-1 shrink-0">
                                                            <span className="text-[12px] text-slate-500 dark:text-slate-400">$</span>
                                                            <input
                                                                type="number"
                                                                min={0}
                                                                step={0.01}
                                                                placeholder="Auto"
                                                                title="Override amount for this instalment. Leave blank to split from approved budget equally."
                                                                className="w-24 border dark:border-slate-700 dark:bg-slate-800/60 dark:text-white rounded-lg p-1.5 text-xs outline-none focus:ring-1 focus:ring-pink-500 text-right placeholder:text-slate-400"
                                                                value={entry.amount ?? ''}
                                                                onChange={e => {
                                                                    const schedule = [...(form.levyDueDateSchedule || [])];
                                                                    const amt = parseFloat(e.target.value);
                                                                    schedule[idx] = { ...schedule[idx], amount: isNaN(amt) ? undefined : amt };
                                                                    setForm({ ...form, levyDueDateSchedule: schedule });
                                                                }}
                                                            />
                                                        </div>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Insurance Levy Configuration — IS complexes only */}
                        {form.type === 'Incorporated Society' && (
                        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-sm border dark:border-slate-800 space-y-4">
                            <h3 className="text-[12px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-2 border-b dark:border-slate-800 pb-3">
                                <ShieldCheck size={16} className="text-pink-600 dark:text-pink-400" /> Insurance Levy Configuration
                            </h3>
                            <div className="flex items-center justify-between">
                                <div>
                                    <p className="text-sm font-medium text-slate-700 dark:text-slate-200">Insurance levied separately?</p>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Enable if the insurance portion of the annual levy is split differently from the operating levy</p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setForm(f => ({ ...f, levyInsuranceSeparate: !f.levyInsuranceSeparate, levyInsuranceBudget: f.levyInsuranceSeparate ? undefined : f.levyInsuranceBudget, levyInsuranceSplitMethod: f.levyInsuranceSeparate ? undefined : (f.levyInsuranceSplitMethod || 'equal') }))}
                                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${form.levyInsuranceSeparate ? 'bg-pink-500' : 'bg-slate-200 dark:bg-slate-700'}`}
                                >
                                    <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${form.levyInsuranceSeparate ? 'translate-x-6' : 'translate-x-1'}`} />
                                </button>
                            </div>
                            {form.levyInsuranceSeparate && (
                                <div className="space-y-4 pt-2 border-t dark:border-slate-800">
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <div>
                                            <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Insurance Budget ($)</label>
                                            <input
                                                type="number"
                                                min={0}
                                                step={0.01}
                                                placeholder="e.g. 45000.00"
                                                className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500"
                                                value={form.levyInsuranceBudget ?? ''}
                                                onChange={e => {
                                                    const v = parseFloat(e.target.value);
                                                    setForm(f => ({ ...f, levyInsuranceBudget: isNaN(v) ? undefined : v }));
                                                }}
                                            />
                                            <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-1">The portion of the total annual budget that covers insurance</p>
                                        </div>
                                        <div>
                                            <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Insurance Split Method</label>
                                            <select
                                                className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500"
                                                value={form.levyInsuranceSplitMethod || 'equal'}
                                                onChange={e => setForm(f => ({ ...f, levyInsuranceSplitMethod: e.target.value as 'equal' | 'utility_interest' }))}
                                            >
                                                <option value="equal">Equal per unit</option>
                                                <option value="utility_interest">By utility interest (Unit Register)</option>
                                            </select>
                                            <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-1">
                                                {form.levyInsuranceSplitMethod === 'utility_interest'
                                                    ? 'Requires Unit Register to be populated with utility interest values'
                                                    : 'Insurance budget divided equally across all units'}
                                            </p>
                                        </div>
                                    </div>
                                    {form.levyInsuranceBudget != null && form.units && (
                                        <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                                            {form.levyInsuranceSplitMethod === 'utility_interest'
                                                ? 'Insurance levy per unit will be calculated from Unit Register utility interest when generating CPL documents.'
                                                : `Equal split: $${(form.levyInsuranceBudget / Number(form.units)).toLocaleString('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} insurance levy per unit`}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                        )}

                        {/* Debt Collection History */}
                        {(form.levyDueDateSchedule || []).length > 0 && (
                        <div>
                            <p className="text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-3 flex items-center gap-2 after:content-[''] after:flex-1 after:h-px after:bg-slate-200 dark:after:bg-slate-800">Debt Collection History</p>
                            <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border dark:border-slate-800 overflow-hidden">
                                <div className="flex items-center justify-between px-5 py-3 border-b dark:border-slate-800 bg-red-50/50 dark:bg-red-950/10">
                                    <h3 className="text-[12px] font-bold text-red-600 dark:text-red-400 flex items-center gap-2">
                                        <DollarSign size={13} /> Levy Debt Collection History
                                    </h3>
                                    <span className="text-[12px] text-slate-500 dark:text-slate-400">{form.levyInstalments || '?'} instalments/yr · Reminder: {form.debtCollectionReminderDays ?? 7}d after due</span>
                                </div>
                                <div className="overflow-x-auto">
                                    <table className="w-full text-xs border-collapse">
                                        <thead>
                                            <tr className="border-b dark:border-slate-800">
                                                <th className="px-4 py-2 text-left text-[12px] font-bold text-slate-500 dark:text-slate-400 whitespace-nowrap">#</th>
                                                <th className="px-4 py-2 text-left text-[12px] font-bold text-slate-500 dark:text-slate-400 whitespace-nowrap">Due Date</th>
                                                <th className="px-4 py-2 text-left text-[12px] font-bold text-slate-500 dark:text-slate-400 whitespace-nowrap">Status</th>
                                                <th className="px-4 py-2 text-left text-[12px] font-bold text-slate-500 dark:text-slate-400 whitespace-nowrap">Last Updated By</th>
                                                <th className="px-4 py-2 text-left text-[12px] font-bold text-slate-500 dark:text-slate-400">Note</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {getLevyInstalments(form).map(({ index: idx, dueDate, dueDateStr, status: instStatus }) => {
                                                const daysOverdue = daysBetween(dueDate, new Date());
                                                const statusCfg: Record<string, { label: string; cls: string }> = {
                                                    new: { label: 'New', cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400' },
                                                    contacted: { label: 'Contacted', cls: 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400' },
                                                    letter_sent: { label: 'Letter Sent', cls: 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-400' },
                                                    resolved: { label: 'Resolved', cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400' },
                                                    escalated: { label: 'Escalated', cls: 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-400' },
                                                };
                                                const sc = instStatus ? (statusCfg[instStatus.status] || statusCfg.new) : null;
                                                return (
                                                    <tr key={`${idx}-${dueDateStr}`} className="border-b dark:border-slate-800 last:border-0 hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                                        <td className="px-4 py-2.5 font-semibold text-slate-700 dark:text-slate-200">#{idx + 1}</td>
                                                        <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300 whitespace-nowrap tabular-nums">{dueDate.toLocaleDateString('en-NZ')}</td>
                                                        <td className="px-4 py-2.5">
                                                            {sc ? (
                                                                <span className={`inline-block px-2 py-0.5 rounded-full text-[12px] font-bold ${sc.cls}`}>{sc.label}</span>
                                                            ) : daysOverdue > 0 ? (
                                                                <span className="inline-block px-2 py-0.5 rounded-full text-[12px] font-bold bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-400">{daysOverdue}d overdue</span>
                                                            ) : (
                                                                <span className="text-slate-500 dark:text-slate-400 text-[12px]">Not yet due</span>
                                                            )}
                                                        </td>
                                                        <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400 whitespace-nowrap">{instStatus?.updatedBy || '—'}</td>
                                                        <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400 max-w-[200px] truncate">{instStatus?.note || '—'}</td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>
                        )}
                        </div>
                    )}

                    {activeTab === 'units' && (() => {
                        const isAdmin = canEditUnits;
                        const register = form.unitRegister || [];
                        const totalUI = register.reduce((s, u) => s + u.utilityInterest, 0);
                        const budgetRaw = (form.approvedBudget || '').replace(/[^0-9.]/g, '');
                        const budget = parseFloat(budgetRaw);
                        const hasBudget = !isNaN(budget) && budget > 0;
                        const unitCount = parseInt(String(form.units || '0')) || 0;
                        const initEqualShares = () => {
                            if (unitCount <= 0) return;
                            const newReg = Array.from({ length: unitCount }, (_, i) => ({ unitNumber: String(i + 1), utilityInterest: 1 }));
                            setForm(prev => ({ ...prev, unitRegister: newReg, unitRegisterEqualDefault: true }));
                        };
                        return (
                        <div className="space-y-6">
                            {/* Equal-default warning banner */}
                            {form.unitRegisterEqualDefault && register.length > 0 && (
                                <div className="flex items-start gap-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-300 dark:border-amber-700 rounded-xl px-4 py-3">
                                    <AlertTriangle size={16} className="text-amber-700 dark:text-amber-400 mt-0.5 flex-shrink-0" />
                                    <div className="flex-1">
                                        <p className="text-xs font-bold text-amber-800 dark:text-amber-300">Equal-share defaults — not yet verified</p>
                                        <p className="text-xs text-amber-700 dark:text-amber-400 mt-0.5">These utility interests were auto-generated as equal shares. They may not match the actual ownership interests in the BC rules or title documents. <strong>Do not rely on these levy splits</strong> until interests have been confirmed and updated.</p>
                                        {isAdmin && (
                                            <button
                                                onClick={async () => {
                                                    await patchComplex(complex, { unitRegisterEqualDefault: false });
                                                    setForm(prev => ({ ...prev, unitRegisterEqualDefault: false }));
                                                    showToast('Unit register confirmed as verified.', 'success');
                                                }}
                                                className="mt-2 text-xs font-bold text-amber-800 dark:text-amber-300 border border-amber-400 dark:border-amber-600 rounded-lg px-3 py-1 hover:bg-amber-100 dark:hover:bg-amber-800/40 transition-colors"
                                            >
                                                ✓ Confirm these values are correct
                                            </button>
                                        )}
                                    </div>
                                </div>
                            )}

                            {/* Read-only notice for non-admins */}
                            {!isAdmin && (
                                <div className="flex items-start gap-3 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3">
                                    <Info size={16} className="text-slate-500 dark:text-slate-400 mt-0.5 flex-shrink-0" />
                                    <p className="text-xs text-slate-500 dark:text-slate-400">Unit register is <strong>read-only</strong> for your role. Contact an Admin to add, edit, or import units.</p>
                                </div>
                            )}

                            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-sm border dark:border-slate-800 space-y-4">
                                <h3 className="text-[12px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-2 border-b dark:border-slate-800 pb-3">
                                    <Hash size={16} className="text-pink-600 dark:text-pink-400" /> Annual Levy Budget
                                </h3>
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                                    <div>
                                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Annual Levy Budget ($)</label>
                                        <input
                                            type="text"
                                            disabled={!canEditBudget}
                                            className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500 disabled:opacity-60 disabled:cursor-not-allowed"
                                            placeholder="e.g. 150000"
                                            value={form.approvedBudget || ''}
                                            onChange={e => setForm({ ...form, approvedBudget: e.target.value })}
                                        />
                                    </div>
                                    <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3 text-center">
                                        <p className="text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-0.5">Units</p>
                                        <p className="text-2xl font-bold text-slate-800 dark:text-white">{register.length}</p>
                                    </div>
                                    <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3 text-center">
                                        <p className="text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-0.5">Total Utility Interest</p>
                                        <p className="text-2xl font-bold text-slate-800 dark:text-white">{totalUI > 0 ? totalUI.toLocaleString('en-NZ') : '—'}</p>
                                    </div>
                                </div>
                            </div>

                            <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border dark:border-slate-800 overflow-hidden">
                                <div className="flex items-center justify-between px-6 py-4 border-b dark:border-slate-800">
                                    <span className="text-[12px] font-bold text-slate-500 dark:text-slate-400">Unit List</span>
                                    {isAdmin && (
                                    <div className="flex items-center gap-2">
                                        <input ref={unitCsvRef} type="file" accept=".csv,text/csv" className="hidden" onChange={handleUnitCsvImport} />
                                        <button
                                            onClick={() => {
                                                const rows = ['1,100', '2,100', '3,100'];
                                                const blob = new Blob([rows.join('\n')], { type: 'text/csv' });
                                                const a = document.createElement('a');
                                                a.href = URL.createObjectURL(blob);
                                                a.download = 'unit-register-template.csv';
                                                a.click();
                                                URL.revokeObjectURL(a.href);
                                            }}
                                            className="flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-bold border dark:border-slate-700 rounded-lg text-slate-500 dark:text-slate-400 hover:text-pink-600 hover:border-pink-400 transition-colors"
                                        >
                                            <Download size={12} /> Template
                                        </button>
                                        <button
                                            onClick={() => unitCsvRef.current?.click()}
                                            className="flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-bold border dark:border-slate-700 rounded-lg text-slate-500 dark:text-slate-400 hover:text-pink-600 hover:border-pink-400 transition-colors"
                                        >
                                            <Upload size={12} /> Import CSV
                                        </button>
                                        <button
                                            onClick={() => setForm(prev => ({ ...prev, unitRegister: [...(prev.unitRegister || []), { unitNumber: '', utilityInterest: 0 }] }))}
                                            className="flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-bold bg-pink-600 text-white rounded-lg hover:bg-pink-700 transition-colors"
                                        >
                                            <Plus size={12} /> Add Unit
                                        </button>
                                    </div>
                                    )}
                                </div>
                                {register.length === 0 ? (
                                    <div className="p-12 text-center text-slate-500 dark:text-slate-400 text-sm space-y-3">
                                        {isAdmin ? (
                                            <>
                                                <p className="italic">No unit register yet.</p>
                                                {unitCount > 0 ? (
                                                    <button
                                                        onClick={initEqualShares}
                                                        className="inline-flex items-center gap-2 px-4 py-2 bg-pink-600 text-white text-xs font-bold rounded-lg hover:bg-pink-700 transition-colors"
                                                    >
                                                        <Plus size={12} /> Initialize with equal shares ({unitCount} units)
                                                    </button>
                                                ) : (
                                                    <p className="text-[12px]">Set the Number of Units in the Property tab first, then return here to initialize.</p>
                                                )}
                                                <p className="text-[12px]">Or use "Add Unit" / "Import CSV" above to enter interests manually.</p>
                                            </>
                                        ) : (
                                            <p className="italic">No unit register set up yet.</p>
                                        )}
                                    </div>
                                ) : (
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-sm">
                                            <thead>
                                                <tr className="bg-slate-50 dark:bg-slate-800/50">
                                                    <th className="text-left px-4 py-2.5 text-[12px] font-bold text-slate-500 dark:text-slate-400 w-40">Unit</th>
                                                    <th className="text-right px-4 py-2.5 text-[12px] font-bold text-slate-500 dark:text-slate-400 w-40">Utility Interest</th>
                                                    {totalUI > 0 && <th className="text-right px-4 py-2.5 text-[12px] font-bold text-slate-500 dark:text-slate-400">Share %</th>}
                                                    {totalUI > 0 && hasBudget && <th className="text-right px-4 py-2.5 text-[12px] font-bold text-slate-500 dark:text-slate-400">Annual Levy</th>}
                                                    {isAdmin && <th className="w-10" />}
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y dark:divide-slate-800">
                                                {register.map((unit, idx) => {
                                                    const share = totalUI > 0 ? (unit.utilityInterest / totalUI) * 100 : 0;
                                                    const annualLevy = hasBudget && totalUI > 0 ? (unit.utilityInterest / totalUI) * budget : null;
                                                    return (
                                                        <tr key={idx} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                                                            <td className="px-4 py-2">
                                                                {isAdmin ? (
                                                                    <input
                                                                        type="text"
                                                                        className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg px-2.5 py-1.5 text-sm outline-none focus:ring-1 focus:ring-pink-500"
                                                                        placeholder="e.g. 1"
                                                                        value={unit.unitNumber}
                                                                        onChange={e => {
                                                                            const reg = [...register];
                                                                            reg[idx] = { ...reg[idx], unitNumber: e.target.value };
                                                                            setForm(prev => ({ ...prev, unitRegister: reg }));
                                                                        }}
                                                                    />
                                                                ) : (
                                                                    <span className="text-sm font-medium dark:text-white">{unit.unitNumber}</span>
                                                                )}
                                                            </td>
                                                            <td className="px-4 py-2">
                                                                {isAdmin ? (
                                                                    <input
                                                                        type="number"
                                                                        min={0}
                                                                        step={0.001}
                                                                        className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg px-2.5 py-1.5 text-sm text-right outline-none focus:ring-1 focus:ring-pink-500"
                                                                        value={unit.utilityInterest}
                                                                        onChange={e => {
                                                                            const reg = [...register];
                                                                            reg[idx] = { ...reg[idx], utilityInterest: parseFloat(e.target.value) || 0 };
                                                                            setForm(prev => ({ ...prev, unitRegister: reg, unitRegisterEqualDefault: false }));
                                                                        }}
                                                                    />
                                                                ) : (
                                                                    <span className="text-sm text-right block font-mono tabular-nums dark:text-white">{unit.utilityInterest.toLocaleString('en-NZ', { maximumFractionDigits: 4 })}</span>
                                                                )}
                                                            </td>
                                                            {totalUI > 0 && (
                                                                <td className="px-4 py-2 text-right font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                                                                    {share.toFixed(3)}%
                                                                </td>
                                                            )}
                                                            {totalUI > 0 && hasBudget && annualLevy !== null && (
                                                                <td className="px-4 py-2 text-right font-mono font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                                                                    ${annualLevy.toLocaleString('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                                </td>
                                                            )}
                                                            {isAdmin && (
                                                            <td className="px-4 py-2 text-right">
                                                                <button
                                                                    onClick={() => setForm(prev => ({ ...prev, unitRegister: register.filter((_, i) => i !== idx) }))}
                                                                    className="p-1 text-slate-500 dark:text-slate-400 hover:text-red-500 transition-colors"
                                                                >
                                                                    <Trash2 size={14} />
                                                                </button>
                                                            </td>
                                                            )}
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                            <p className="text-[12px] text-slate-500 dark:text-slate-400 -mt-2">CSV format: column 1 = unit number, column 2 = utility interest. No header row required. Importing replaces the entire register.</p>

                            {unitImportPreview && (
                                <div className="fixed inset-0 !mt-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
                                    <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-sm shadow-2xl border dark:border-slate-800 p-6 space-y-4">
                                        <h3 className="font-bold text-slate-800 dark:text-white">Confirm CSV Import</h3>
                                        <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-4 space-y-2 text-sm">
                                            <div className="flex justify-between">
                                                <span className="text-slate-500 dark:text-slate-400">Units to import</span>
                                                <span className="font-bold dark:text-white">{unitImportPreview.length}</span>
                                            </div>
                                            <div className="flex justify-between">
                                                <span className="text-slate-500 dark:text-slate-400">Total utility interest</span>
                                                <span className="font-bold dark:text-white">{unitImportPreview.reduce((s, u) => s + u.utilityInterest, 0).toLocaleString('en-NZ')}</span>
                                            </div>
                                        </div>
                                        <p className="text-xs text-slate-500 dark:text-slate-400">This will replace the existing unit register for this complex.</p>
                                        <div className="flex gap-3">
                                            <button
                                                onClick={() => setUnitImportPreview(null)}
                                                className="flex-1 py-2.5 rounded-xl border dark:border-slate-700 text-sm font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                                            >
                                                Cancel
                                            </button>
                                            <button
                                                onClick={() => { setForm(prev => ({ ...prev, unitRegister: unitImportPreview, unitRegisterEqualDefault: false })); setUnitImportPreview(null); }}
                                                className="flex-1 py-2.5 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-sm font-bold transition-colors"
                                            >
                                                Import {unitImportPreview.length} units
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                        );
                    })()}

                    {activeTab === 'insurance' && (
                        <div className="space-y-5">
                        {/* Status bar */}
                        {(() => {
                            const completedSteps = insuranceJob?.done ?? 0;
                            const totalSteps = insuranceJob?.total ?? workflowSteps.length;
                            const pct = totalSteps > 0 ? Math.round((completedSteps / totalSteps) * 100) : 0;
                            let barClass = '';
                            let icon: React.ReactNode;
                            let primaryText = '';
                            let subText = '';
                            if (!form.insuranceExpiry) {
                                barClass = 'bg-amber-50 border-amber-200 dark:bg-amber-900/10 dark:border-amber-900/30';
                                icon = <AlertCircle size={16} className="text-amber-700 dark:text-amber-400" />;
                                primaryText = 'Insurance expiry date not set';
                                subText = 'Add an expiry date below to track renewal status';
                            } else if (insuranceExpired) {
                                const days = insuranceDaysFromNow !== null ? Math.abs(insuranceDaysFromNow) : 0;
                                barClass = 'bg-red-50 border-red-200 dark:bg-red-900/10 dark:border-red-900/30';
                                icon = <ShieldAlert size={16} className="text-red-600 dark:text-red-400" />;
                                primaryText = `Policy Expired — ${formatDateNZ(form.insuranceExpiry)}`;
                                subText = `${days} day${days !== 1 ? 's' : ''} overdue · Renewal required`;
                            } else if (insuranceDaysFromNow !== null && insuranceDaysFromNow <= 60) {
                                barClass = 'bg-amber-50 border-amber-200 dark:bg-amber-900/10 dark:border-amber-900/30';
                                icon = <AlertCircle size={16} className="text-amber-700 dark:text-amber-400" />;
                                primaryText = `Expiring Soon — ${formatDateNZ(form.insuranceExpiry)}`;
                                subText = `${insuranceDaysFromNow} day${insuranceDaysFromNow !== 1 ? 's' : ''} remaining · Start renewal process`;
                            } else {
                                barClass = 'bg-emerald-50 border-emerald-200 dark:bg-emerald-900/10 dark:border-emerald-900/30';
                                icon = <ShieldCheck size={16} className="text-emerald-700 dark:text-emerald-400" />;
                                primaryText = `Policy Valid — expires ${formatDateNZ(form.insuranceExpiry)}`;
                                subText = `${insuranceDaysFromNow} days remaining`;
                            }
                            return (
                                <div className={`flex items-center justify-between flex-wrap gap-4 p-4 rounded-2xl border ${barClass}`}>
                                    <div className="flex items-center gap-3">
                                        <div className="w-8 h-8 rounded-xl flex items-center justify-center bg-white/70 dark:bg-black/20 flex-shrink-0">{icon}</div>
                                        <div>
                                            <p className="text-sm font-bold text-slate-800 dark:text-white">{primaryText}</p>
                                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subText}</p>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2 bg-white/70 dark:bg-black/20 px-3 py-1.5 rounded-xl">
                                        <div className="w-16 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                                            <div className="h-full rounded-full bg-pink-500 transition-all" style={{ width: `${pct}%` }} />
                                        </div>
                                        <span className="text-[12px] font-bold text-slate-600 dark:text-slate-300">{completedSteps}/{totalSteps} workflow steps</span>
                                    </div>
                                </div>
                            );
                        })()}
                        <div className="grid grid-cols-1 lg:grid-cols-5 gap-8">
                            <div className="lg:col-span-2 bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-sm border dark:border-slate-800 space-y-4">
                                <h3 className="text-[12px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-2 border-b dark:border-slate-800 pb-4">
                                    <ShieldCheck size={16} className="text-pink-600 dark:text-pink-400" /> Policy Configuration
                                    {insurancePolicyEditing ? (
                                        <button onClick={() => setInsurancePolicyEditing(false)} className="ml-auto flex items-center gap-1 text-[12px] font-bold text-emerald-700 dark:text-emerald-400 hover:text-emerald-700 transition-colors"><Check size={12} /> Done</button>
                                    ) : (
                                        <button onClick={() => setInsurancePolicyEditing(true)} className="ml-auto flex items-center gap-1 text-[12px] font-bold text-pink-600 dark:text-pink-400 hover:text-pink-700 transition-colors"><Pencil size={12} /> Edit</button>
                                    )}
                                </h3>
                                <div className="grid grid-cols-1 gap-4">
                                    <div>
                                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1.5">Insurance Expiry Date</label>
                                        {insurancePolicyEditing ? (
                                            <div className="relative">
                                                <Calendar className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 pointer-events-none" size={16} />
                                                <input type="date" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm" value={form.insuranceExpiry || ''} onChange={e => setForm({...form, insuranceExpiry: e.target.value})} />
                                            </div>
                                        ) : (
                                            <div className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border ${!form.insuranceExpiry ? 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800' : insuranceExpired ? 'border-red-200 bg-red-50 dark:bg-red-950/20 dark:border-red-900/30' : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800'}`}>
                                                {!form.insuranceExpiry ? (
                                                    <span className="text-sm text-slate-500 dark:text-slate-400 italic">Not set</span>
                                                ) : insuranceExpired ? (
                                                    <><AlertCircle size={15} className="text-red-600 dark:text-red-400 flex-shrink-0" /><span className="text-sm font-bold text-red-600 dark:text-red-400">{formatDateNZ(form.insuranceExpiry)}</span></>
                                                ) : (
                                                    <><ShieldCheck size={15} className="text-emerald-700 dark:text-emerald-400 flex-shrink-0" /><span className="text-sm font-bold text-slate-700 dark:text-slate-200">{formatDateNZ(form.insuranceExpiry)}</span></>
                                                )}
                                            </div>
                                        )}
                                        <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-1.5">{updatedText(form.insuranceUpdated)}</p>
                                    </div>
                                    <div>
                                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1.5">Underwriter</label>
                                        {insurancePolicyEditing ? (
                                            <select className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm" value={form.insuranceUnderwriter || ''} onChange={e => setForm({...form, insuranceUnderwriter: e.target.value})}>
                                                <option value="">-- Choose --</option>
                                                {underwriters.map(u => <option key={u.id} value={u.name}>{u.name}</option>)}
                                            </select>
                                        ) : (
                                            <p className="text-sm font-medium text-slate-700 dark:text-slate-200 px-1 py-1">{form.insuranceUnderwriter || <span className="text-slate-500 dark:text-slate-400 italic">Not set</span>}</p>
                                        )}
                                    </div>
                                    <div>
                                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1.5">Broker</label>
                                        {insurancePolicyEditing ? (
                                            <select className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm" value={form.insuranceBroker || ''} onChange={e => setForm({...form, insuranceBroker: e.target.value})}>
                                                <option value="">-- Choose --</option>
                                                {brokers.map(b => <option key={b.id} value={b.name}>{b.name}</option>)}
                                            </select>
                                        ) : (
                                            <p className="text-sm font-medium text-slate-700 dark:text-slate-200 px-1 py-1">{form.insuranceBroker || <span className="text-slate-500 dark:text-slate-400 italic">Not set</span>}</p>
                                        )}
                                    </div>
                                    <div>
                                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1.5">Insurance Valuer</label>
                                        {insurancePolicyEditing ? (
                                            <select className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm" value={form.insuranceValuer || ''} onChange={e => setForm({...form, insuranceValuer: e.target.value})}>
                                                <option value="">-- Choose --</option>
                                                {valuers.map(v => <option key={v.id} value={v.name}>{v.name}</option>)}
                                            </select>
                                        ) : (
                                            <p className="text-sm font-medium text-slate-700 dark:text-slate-200 px-1 py-1">{form.insuranceValuer || <span className="text-slate-500 dark:text-slate-400 italic">Not set</span>}</p>
                                        )}
                                    </div>
                                    <div>
                                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1.5">Valuation Date</label>
                                        {insurancePolicyEditing ? (
                                            <div className="relative">
                                                <Calendar className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 pointer-events-none" size={16} />
                                                <input type="date" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm" value={form.lastInsuranceValuationDate || ''} onChange={e => setForm({...form, lastInsuranceValuationDate: e.target.value})} />
                                            </div>
                                        ) : (
                                            <p className="text-sm font-medium text-slate-700 dark:text-slate-200 px-1 py-1">{form.lastInsuranceValuationDate ? formatDateNZ(form.lastInsuranceValuationDate) : <span className="text-slate-500 dark:text-slate-400 italic">Not set</span>}</p>
                                        )}
                                    </div>
                                    <div>
                                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1.5">Insurance Notes</label>
                                        {insurancePolicyEditing ? (
                                            <textarea
                                                className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm resize-none"
                                                rows={3}
                                                placeholder="e.g. policy number, special conditions, broker contact notes…"
                                                value={form.insuranceNote || ''}
                                                onChange={e => setForm({...form, insuranceNote: e.target.value})}
                                            />
                                        ) : (
                                            <p className="text-sm text-slate-700 dark:text-slate-200 px-1 py-1 whitespace-pre-wrap">{form.insuranceNote || <span className="text-slate-500 dark:text-slate-400 italic">No notes added</span>}</p>
                                        )}
                                    </div>
                                </div>
                            </div>

                            <div className="lg:col-span-3 bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-800 flex flex-col transition-colors relative overflow-hidden">
                                <div className="flex justify-between items-center border-b dark:border-slate-800 pb-4 mb-4">
                                    <h3 className="text-[12px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-2">
                                        <RefreshCw size={16} className="text-pink-600 dark:text-pink-400" /> Renewal Workflow
                                    </h3>
                                    <span className="text-[12px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded-full">
                                        {insuranceJob?.done ?? 0}/{insuranceJob?.total ?? workflowSteps.length} Steps
                                    </span>
                                </div>
                                {stepsNotOpen && <p className="text-sm text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800 rounded-xl p-3 mb-3">This insurance is up to date. The steps for the next renewal open on {formatDateNZ(toLocalISO(stepsOpen!))}.</p>}
                                <div className="space-y-2 overflow-y-auto max-h-[500px] pr-2 custom-scrollbar">
                                    {workflowSteps.map(step => {
                                        if (step.isBcOnly && form.type !== 'Body Corporate') return null;
                                        const status = insuranceProgress[step.id];
                                        const isCompleted = status?.completed;
                                        return (
                                            <div key={step.id} className={`flex items-center justify-between p-3 rounded-xl border transition-all ${isCompleted ? 'bg-emerald-50/50 border-emerald-100 dark:bg-emerald-900/10 dark:border-emerald-900/30' : 'bg-white dark:bg-slate-800 border-slate-100 dark:border-slate-700 hover:border-pink-200'}`}>
                                                <div className="flex items-center gap-4">
                                                    <input 
                                                        type="checkbox" 
                                                        className="w-5 h-5 rounded text-emerald-700 dark:text-emerald-400 focus:ring-emerald-500 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                                                        disabled={stepsNotOpen}
                                                        checked={!!isCompleted}
                                                        onChange={() => toggleInsuranceStep(step.id)}
                                                    />
                                                    <div className="flex flex-col">
                                                        <span className={`text-sm font-bold ${isCompleted ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-700 dark:text-slate-200'}`}>
                                                            {step.label}
                                                        </span>
                                                        {!isCompleted && step.isValuationCheck && valuationCurrent && (
                                                            <span className="text-[12px] text-emerald-700 dark:text-emerald-400">Valuation of {formatDateNZ(form.lastInsuranceValuationDate)} is still current, so no tick is needed</span>
                                                        )}
                                                        {isCompleted && status.date && (
                                                            <span className="text-[12px] font-bold text-emerald-600/60">Completed: {new Date(status.date).toLocaleDateString()}</span>
                                                        )}
                                                    </div>
                                                </div>
                                                <div className={`px-2 py-0.5 rounded-lg text-[12px] font-bold ${step.type === 'prior' ? 'bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400' : 'bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400'}`}>
                                                    {step.offsetDays}d {step.type}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>

                                {showRenewalPrompt && (
                                    <div className="absolute inset-0 z-20 bg-pink-600/95 flex flex-col items-center justify-center p-8 text-center animate-in fade-in slide-in-from-bottom-8 duration-300">
                                        <PartyPopper size={48} className="text-white mb-4 animate-bounce" />
                                        <h3 className="text-xl font-bold text-white mb-2">Workflow 100% Complete!</h3>
                                        <p className="text-pink-100 text-sm mb-6 max-w-xs">All statutory steps for this cycle are finished. Confirm the new policy expiry date to finalize renewal.</p>
                                        
                                        <FinishInsuranceCycle complex={form} onFinish={confirmRenewal} onCancel={() => setShowRenewalPrompt(false)} />
                                    </div>
                                )}
                            </div>
                        </div>
                        </div>
                    )}

                    {activeTab === 'meetings' && !meetingsLoaded && (
                        <div className="flex-1 flex items-center justify-center text-slate-500 dark:text-slate-400 text-sm gap-2">
                            <RefreshCw size={16} className="animate-spin" />
                            Loading meetings…
                        </div>
                    )}
                    {activeTab === 'meetings' && meetingsLoaded && (
                        <>
                            {/* ── SWITCH PROMPT ── */}
                            {meetingSwitchPrompt && (
                                <div className="fixed inset-0 !mt-0 z-[60] bg-black/40 flex items-center justify-center p-4">
                                    <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl p-6 max-w-sm w-full border dark:border-slate-700">
                                        <h4 className="font-bold text-slate-800 dark:text-white mb-1">Unsaved meeting changes</h4>
                                        <p className="text-sm text-slate-500 dark:text-slate-400 mb-5">Save your changes to this meeting before switching?</p>
                                        <div className="flex gap-3">
                                            <button onClick={() => {
                                                if (noiAnswerMissing()) { setMeetingSwitchPrompt(null); return; }
                                                const { updatedForm, resolvedId } = applyMeetingForm();
                                                setForm(updatedForm);
                                                if (resolvedId && selectedMeetingId === 'new') setSelectedMeetingId(resolvedId);
                                                doSwitch(meetingSwitchPrompt.target);
                                            }} className="flex-1 bg-pink-600 hover:bg-pink-700 text-white py-2.5 rounded-xl text-sm font-bold transition-colors">Save</button>
                                            <button onClick={() => doSwitch(meetingSwitchPrompt.target)} className="flex-1 border dark:border-slate-700 text-slate-600 dark:text-slate-300 py-2.5 rounded-xl text-sm font-bold hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">Discard</button>
                                            <button onClick={() => setMeetingSwitchPrompt(null)} className="px-4 py-2.5 text-slate-500 dark:text-slate-400 hover:text-slate-600 text-sm font-bold transition-colors">Cancel</button>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* ── MEETING LIST, as a dropdown on phones ── */}
                            <div className="sm:hidden flex items-center gap-2 px-4 py-3 border-b dark:border-slate-800 bg-white dark:bg-slate-900 flex-shrink-0">
                                <select aria-label="Meeting" value={selectedMeetingId || ''} onChange={e => guardedSwitch(e.target.value || null)} className="flex-1 min-w-0 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm font-semibold">
                                    <option value="">{sortedMeetings.length ? 'Choose a meeting' : 'No meetings yet'}</option>
                                    {selectedMeetingId === 'new' && <option value="new">New meeting (unsaved)</option>}
                                    {([['Upcoming', sortedMeetings.filter(m => !isMeetingPassed(m.date))], ['Past', sortedMeetings.filter(m => isMeetingPassed(m.date))]] as const).map(([label, list]) => list.length > 0 && (
                                        <optgroup key={label} label={label}>
                                            {list.map(m => <option key={m.id} value={m.id}>{m.type}, {m.date ? formatDateNZ(m.date) : 'TBC'}{isMeetingPassed(m.date) ? (m.minutesIssued ? ' (minutes sent)' : ' (minutes pending)') : ''}</option>)}
                                        </optgroup>
                                    ))}
                                </select>
                                <button onClick={() => guardedSwitch('new')} className="flex items-center gap-1 px-3 py-2.5 bg-pink-600 hover:bg-pink-700 text-white rounded-xl text-[13px] font-bold transition-colors"><Plus size={13} /> New</button>
                            </div>

                            {/* ── LEFT SIDEBAR ── */}
                            <div className="hidden sm:flex w-52 flex-shrink-0 border-r dark:border-slate-800 bg-white dark:bg-slate-900 flex-col overflow-hidden">
                                <div className="px-4 py-3 border-b dark:border-slate-800 flex justify-between items-center flex-shrink-0">
                                    <span className="text-[12px] font-bold text-slate-500 dark:text-slate-400">Meetings</span>
                                    <button onClick={() => guardedSwitch('new')} className="flex items-center gap-1 px-2.5 py-1.5 bg-pink-600 hover:bg-pink-700 text-white rounded-lg text-[12px] font-bold transition-colors">
                                        <Plus size={11} /> New
                                    </button>
                                </div>
                                <div className="flex-1 overflow-y-auto">
                                    {selectedMeetingId === 'new' && (
                                        <div className="p-3">
                                            <div className="p-2.5 rounded-xl border-2 border-pink-500 bg-pink-50 dark:bg-pink-950/20">
                                                <div className="text-[12px] font-bold text-pink-600 dark:text-pink-400">New Meeting</div>
                                                <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-0.5">Unsaved</div>
                                            </div>
                                        </div>
                                    )}
                                    {sortedMeetings.filter(m => !isMeetingPassed(m.date)).length > 0 && (
                                        <>
                                            <div className="px-3 py-2 text-[12px] font-bold text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/50">Upcoming</div>
                                            {sortedMeetings.filter(m => !isMeetingPassed(m.date)).map(m => {
                                                const isSelected = selectedMeetingId === m.id;
                                                return (
                                                    <div key={m.id} onClick={() => guardedSwitch(m.id)} className={`px-3 py-2.5 cursor-pointer transition-colors border-l-2 ${isSelected ? 'bg-pink-50 dark:bg-pink-950/10 border-pink-500' : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/50'}`}>
                                                        <div className="text-[12px] font-bold text-pink-600 dark:text-pink-400">{m.type}</div>
                                                        <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">{m.date ? formatDateNZ(m.date) : 'TBC'}</div>
                                                        <div className="text-[12px] text-slate-500 dark:text-slate-400 truncate mt-0.5">{m.venue || 'No venue set'}</div>
                                                    </div>
                                                );
                                            })}
                                        </>
                                    )}
                                    {sortedMeetings.filter(m => !isMeetingPassed(m.date)).length === 0 && selectedMeetingId !== 'new' && (
                                        <div className="px-3 py-8 text-center flex flex-col items-center gap-2">
                                            <Calendar size={24} className="text-slate-500 dark:text-slate-400" />
                                            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">No upcoming meetings</p>
                                            <p className="text-[12px] text-slate-500 dark:text-slate-400">Use the New button above to schedule one</p>
                                        </div>
                                    )}
                                    {sortedMeetings.filter(m => isMeetingPassed(m.date)).length > 0 && (
                                        <div className="border-t dark:border-slate-800">
                                            <div className="px-3 py-2 text-[12px] font-bold text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/50">Past</div>
                                            {sortedMeetings.filter(m => isMeetingPassed(m.date)).map(m => {
                                                const isSelected = selectedMeetingId === m.id;
                                                return (
                                                    <div key={m.id} onClick={() => guardedSwitch(m.id)} className={`px-3 py-2.5 cursor-pointer transition-colors border-l-2 ${isSelected ? 'bg-pink-50 dark:bg-pink-950/10 border-pink-500' : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/50 opacity-60'}`}>
                                                        <div className="text-[12px] font-bold text-slate-500 dark:text-slate-400">{m.type}</div>
                                                        <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">{m.date ? formatDateNZ(m.date) : 'TBC'}</div>
                                                        <div className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">{m.minutesIssued ? '✓ Minutes sent' : 'Minutes pending'}</div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                                {canEditAdminFields && selectedMeetingId && (
                                    <button onClick={() => guardedSwitch(null)} className="flex items-center gap-1.5 px-4 py-3 border-t dark:border-slate-800 text-[12px] font-bold text-slate-600 dark:text-slate-300 hover:text-pink-700 dark:hover:text-pink-400 text-left flex-shrink-0"><Settings2 size={13} /> Meeting date settings</button>
                                )}
                            </div>

                            {/* ── RIGHT PANEL ── */}
                            <div className="flex-1 min-h-0 overflow-y-auto bg-slate-50/30 dark:bg-slate-950/30">
                                {!selectedMeetingId ? (
                                    <div className="p-4 sm:p-6 space-y-6">
                                        <div className="flex flex-col items-center justify-center gap-4 p-8 text-center">
                                            <div className="w-14 h-14 rounded-2xl bg-pink-50 dark:bg-pink-900/20 flex items-center justify-center">
                                                <Calendar size={28} className="text-pink-600 dark:text-pink-400" />
                                            </div>
                                            <div>
                                                <h4 className="font-bold text-slate-600 dark:text-slate-300 mb-1">Select a meeting</h4>
                                                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs">Choose a meeting from the list, or schedule a new one.</p>
                                            </div>
                                        </div>
                                        {canEditAdminFields && (
                                        <FoldSection title="Meeting Date Settings" icon={<Calendar size={18} />}
                                            description={form.meetingDateSettings && Object.values(form.meetingDateSettings).some(v => v !== undefined) ? 'This complex has its own notice and minutes days.' : 'This complex uses the standard notice and minutes days.'}>
                                            <div className="space-y-4">
                                            <div className="flex justify-end">
                                                {form.meetingDateSettings && Object.values(form.meetingDateSettings).some(v => v !== undefined) && (
                                                    <button onClick={() => setForm(prev => ({ ...prev, meetingDateSettings: undefined }))} className="text-[12px] font-bold text-slate-500 dark:text-slate-400 hover:text-red-500 transition-colors">Reset to defaults</button>
                                                )}
                                            </div>
                                            <p className="text-xs text-slate-500 dark:text-slate-400">Override system defaults for this complex. Leave blank to use system defaults.</p>
                                            <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                                                {([
                                                    { key: 'noiPreferDays', label: 'NOI Preferred (days before)', hint: 'Notice of Intention — how many days before the meeting you aim to send the NOI. This sets your preferred send date.' },
                                                    { key: 'noiDeadlineDays', label: 'NOI Deadline (days before)', hint: 'Notice of Intention — the statutory minimum days before the meeting that the NOI must be sent. Used to calculate the legal deadline.' },
                                                    { key: 'nomPreferDays', label: 'NOM Preferred (days before)', hint: 'Notice of Meeting — how many days before the meeting you aim to send the NOM (agenda + papers).' },
                                                    { key: 'nomDeadlineDays', label: 'NOM Deadline (days before)', hint: 'Notice of Meeting — the statutory minimum days before the meeting that the NOM must be sent.' },
                                                    { key: 'minutesPreferDays', label: 'Minutes Preferred (days after)', hint: 'How many days after the meeting you aim to send the confirmed minutes to owners.' },
                                                    { key: 'minutesDeadlineDays', label: 'Minutes Deadline (days after)', hint: 'The maximum days after the meeting by which minutes must be distributed under the rules.' },
                                                ] as { key: keyof MeetingDateSettings; label: string; hint: string }[]).map(({ key, label, hint }) => {
                                                    const typeKey = form.type === 'Incorporated Society' ? 'rs' : 'bc';
                                                    const sysDefault = systemSettings.meetingDateSettings?.[typeKey]?.[key] ?? DEFAULT_MEETING_DATE_SETTINGS[typeKey][key];
                                                    return (
                                                        <div key={key}>
                                                            <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">{label}<FieldHint text={hint} /></label>
                                                            <input
                                                                type="number"
                                                                min={1}
                                                                placeholder={`${sysDefault} (default)`}
                                                                className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm"
                                                                value={form.meetingDateSettings?.[key] ?? ''}
                                                                onChange={e => {
                                                                    const val = e.target.value ? parseInt(e.target.value) : undefined;
                                                                    setForm(prev => {
                                                                        const updated = { ...(prev.meetingDateSettings || {}), [key]: val };
                                                                        const hasAny = Object.values(updated).some(v => v !== undefined);
                                                                        return { ...prev, meetingDateSettings: hasAny ? updated as Partial<MeetingDateSettings> : undefined };
                                                                    });
                                                                }}
                                                            />
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                            </div>
                                        </FoldSection>
                                        )}
                                    </div>
                                ) : (
                                    <div className="p-4 sm:p-6 space-y-4">
                                        {/* Header card: fields (no Back, no All Meetings) */}
                                        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border dark:border-slate-800 shadow-sm">
                                            <div className={`flex items-start justify-between gap-3 ${showDetails ? 'mb-4' : ''}`}>
                                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                                                    {showDetails ? <h3 className="font-bold text-sm text-slate-700 dark:text-white">{selectedMeetingId === 'new' ? 'Schedule New Meeting' : 'Meeting Details'}</h3> : (
                                                        <div className="min-w-0">
                                                            <h3 className="font-bold text-sm text-slate-800 dark:text-white">{meetingForm.type || 'AGM'}, {parseDate(meetingForm.date)?.toLocaleDateString('en-NZ', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}{meetingForm.time ? `, ${new Date(`2000-01-01T${meetingForm.time}`).toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase()}` : ', no time set'}</h3>
                                                            <p className="text-[13px] text-slate-500 dark:text-slate-400">{meetingForm.venue || 'No venue set'}</p>
                                                        </div>
                                                    )}
                                                    {effectiveLocked && <span className="text-[12px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 px-2 py-0.5 rounded flex items-center gap-1"><Lock size={10} /> Locked</span>}
                                                    {isMeetingLocked && !adminUnlocked && hasPermission('unlock_meeting_agenda') && (
                                                        <button onClick={() => setAdminUnlocked(true)} className="text-[12px] font-bold text-pink-600 dark:text-pink-400 hover:text-pink-700 px-2 py-0.5 rounded border border-pink-200 hover:border-pink-300 transition-colors">Unlock</button>
                                                    )}
                                                </div>
                                                {!showDetails && !effectiveLocked && (
                                                    <button onClick={() => setDetailsOpen(true)} className="flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg text-xs font-bold transition-colors flex-shrink-0">
                                                        <Pencil size={12} /> Edit details
                                                    </button>
                                                )}
                                            </div>

                                            {/* Type / Date / Time / Venue */}
                                            {showDetails && <fieldset className="grid grid-cols-2 md:grid-cols-4 gap-4" disabled={effectiveLocked}>
                                                <div><label className="text-[12px] font-bold text-slate-500 dark:text-slate-400 block mb-1">Type</label><select className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm" value={meetingForm.type || 'AGM'} onChange={e => handleMeetingType(e.target.value as Meeting['type'])}><option value="AGM">AGM</option><option value="EGM">EGM</option><option value="SGM">SGM</option><option value="Committee">Committee</option></select></div>
                                                <div><label className="text-[12px] font-bold text-slate-500 dark:text-slate-400 block mb-1">Date</label><input type="date" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm" value={meetingForm.date || ''} onChange={e => {
                                                        const newDate = e.target.value;
                                                        setMeetingForm({ ...meetingForm, date: newDate, ...(!needsNoi(meetingForm) ? {} : { noiResponseDueDate: getNoiResponseDue(form, systemSettings, newDate) }) });
                                                    }} /></div>
                                                <div><label className="text-[12px] font-bold text-slate-500 dark:text-slate-400 block mb-1">Time</label><input type="time" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm" value={meetingForm.time || ''} onChange={e => setMeetingForm({...meetingForm, time: e.target.value})} /></div>
                                                <div>
                                                    <label className="text-[12px] font-bold text-slate-500 dark:text-slate-400 block mb-1">Venue</label>
                                                    {(systemSettings.meetingVenues?.length ?? 0) > 0 ? (
                                                        <>
                                                            <select className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm" value={venueOther ? '__other__' : (meetingForm.venue || '')} onChange={e => { if (e.target.value === '__other__') { setVenueOther(true); setMeetingForm({...meetingForm, venue: ''}); } else { setVenueOther(false); setMeetingForm({...meetingForm, venue: e.target.value}); } }}>
                                                                <option value="">-- Select Venue --</option>
                                                                {systemSettings.meetingVenues!.map(v => <option key={v} value={v}>{v}</option>)}
                                                                <option value="__other__">Other...</option>
                                                            </select>
                                                            {venueOther && <input type="text" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm mt-2" placeholder="Enter venue..." value={meetingForm.venue || ''} onChange={e => setMeetingForm({...meetingForm, venue: e.target.value})} />}
                                                        </>
                                                    ) : (
                                                        <input type="text" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm" value={meetingForm.venue || ''} onChange={e => setMeetingForm({...meetingForm, venue: e.target.value})} />
                                                    )}
                                                </div>
                                            </fieldset>}
                                            {asksAboutNoi(meetingForm) && (
                                                <fieldset className="mt-4 pt-4 border-t dark:border-slate-800" disabled={effectiveLocked}>
                                                    <legend className="sr-only">Does this meeting need an NOI?</legend>
                                                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                                                        <span aria-hidden="true" className="text-sm font-semibold text-slate-700 dark:text-slate-200">Does this {meetingForm.type} need an NOI?</span>
                                                        <div className="flex gap-2">
                                                            {([[true, 'Yes'], [false, 'No']] as const).map(([needed, label]) => {
                                                                const chosen = meetingForm.noiNotApplicable !== undefined && !meetingForm.noiNotApplicable === needed;
                                                                return (
                                                                    <label key={label} className={`flex items-center gap-2 px-4 py-1.5 text-sm font-semibold rounded-lg border cursor-pointer transition-colors ${chosen ? 'border-pink-500 bg-pink-50 dark:bg-pink-900/20 text-pink-700 dark:text-pink-400' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'}`}>
                                                                        <input type="radio" name="needs-noi" className="accent-pink-600" checked={chosen} onChange={() => handleNoiAnswer(needed)} /> {label}
                                                                    </label>
                                                                );
                                                            })}
                                                        </div>
                                                        <span className="text-[13px] text-slate-500 dark:text-slate-400">{meetingForm.noiNotApplicable === undefined ? (selectedMeetingId === 'new' ? 'Choose before saving.' : 'Not answered yet, so NOI reminders stay on.') : meetingForm.noiNotApplicable ? 'The checklist starts at the notice of meeting.' : ''}</span>
                                                    </div>
                                                </fieldset>
                                            )}
                                            {meetingForm.prefilledFrom && (
                                                <div className="mt-3 flex items-center gap-2 rounded-xl px-3 py-2 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40 text-[13px] text-amber-800 dark:text-amber-300">
                                                    <AlertCircle size={14} className="flex-shrink-0" />
                                                    <span className="flex-1">Please check the time, venue and nominations due date. They were filled in from the AGM on {formatDateNZ(meetingForm.prefilledFrom)} and your meeting settings.</span>
                                                    <button onClick={() => setMeetingForm({ ...meetingForm, prefilledFrom: undefined })} className="font-bold hover:underline whitespace-nowrap">Checked</button>
                                                </div>
                                            )}
                                            {/* Draft email button — AGM / EGM / SGM only, existing meetings */}
                                            {selectedMeetingId !== 'new' && meetingForm.type !== 'Committee' && meetingForm.date && (
                                                <div className="mt-3 pt-3 border-t dark:border-slate-800 flex justify-end">
                                                    <button
                                                        onClick={() => {
                                                            const fmtDate = (d: string) => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
                                                            const fmtDay = (d: string) => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-NZ', { weekday: 'long' }) : '';
                                                            const fmtTime = (t: string) => t ? new Date(`2000-01-01T${t}`).toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase() : '';
                                                            const managerName = form.managerName || currentUser?.name || 'Body Corporate Manager';
                                                            const nomDue = meetingForm.noiResponseDueDate ? fmtDate(meetingForm.noiResponseDueDate) : '[date]';
                                                            const tags: Record<string, string> = {
                                                                MEETING_TYPE: meetingForm.type || '',
                                                                BC_NUMBER: form.bcNumber || '',
                                                                BC_NAME: form.name || '',
                                                                MANAGER_NAME: managerName,
                                                                MEETING_DAY: fmtDay(meetingForm.date!),
                                                                MEETING_DATE: fmtDate(meetingForm.date!),
                                                                MEETING_TIME: meetingForm.time ? fmtTime(meetingForm.time) : '[time]',
                                                                VENUE: meetingForm.venue || '[venue]',
                                                                NOI_RESPONSE_DUE_DATE: nomDue,
                                                            };
                                                            const applyTags = (text: string) => Object.entries(tags).reduce((t, [k, v]) => t.split(`{{${k}}}`).join(v), text);
                                                            const tpl = systemSettings.emailTemplates?.meetingNotice;
                                                            const body = tpl ? applyTags(tpl.body) : `Dear Owner,\n\nWe are pleased to advise that the ${meetingForm.type} for Body Corporate ${form.bcNumber}, ${form.name}, has been scheduled as follows:\n\n  Date:   ${fmtDay(meetingForm.date!)}, ${fmtDate(meetingForm.date!)}\n  Time:   ${meetingForm.time ? fmtTime(meetingForm.time) : '[time]'}\n  Venue:  ${meetingForm.venue || '[venue]'}\n\nNominations for the committee must be received no later than ${nomDue}.\n\nFurther documentation including the Notice of Intention, agenda, and financial reports will be sent to you in due course. If you are unable to attend in person, a proxy form will be included with the meeting pack.\n\nPlease do not hesitate to contact our office if you have any questions.\n\nKind regards,\n${managerName}\nBody Corporate Manager\nProperty 101 Group`;
                                                            const subject = tpl ? applyTags(tpl.subject) : `${meetingForm.type} Notice — BC ${form.bcNumber} / ${form.name}`;
                                                            setAgmEmailSubject(subject);
                                                            setAgmEmailBody(body);
                                                            setAgmEmailModal(true);
                                                        }}
                                                        className="flex items-center gap-1.5 px-3 py-2 bg-pink-50 dark:bg-pink-900/20 hover:bg-pink-600 hover:text-white border border-pink-200 dark:border-pink-800 text-pink-700 dark:text-pink-400 text-[12px] font-bold rounded-lg transition-colors"
                                                    >
                                                        <Mail size={11} /> Draft Meeting Email
                                                    </button>
                                                </div>
                                            )}
                                        </div>

                                        {/* An AGM entered after it was held: only the minutes matter */}
                                        {heldAlready && (
                                            <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50">
                                                <p className="text-sm text-slate-600 dark:text-slate-300">This AGM was entered after it was held, so only the minutes are tracked.{meetingForm.minutesIssued && ' The minutes have been sent.'}</p>
                                                {!meetingForm.minutesIssued && <button onClick={() => setMeetingForm({ ...meetingForm, minutesIssued: true })} className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg bg-pink-600 hover:bg-pink-700 text-white transition-colors"><Check size={14} /> Minutes have been sent</button>}
                                            </div>
                                        )}

                                        {/* Key deadlines strip */}
                                        {meetingForm.date && meetingForm.type !== 'Committee' && !heldAlready && (() => {
                                            const dates = computeMeetingDates(meetingForm.date);
                                            const today = new Date(); today.setHours(0,0,0,0);
                                            const isPast = (d: string) => parseDate(d)! < today;
                                            const fmt = (d: string) => new Date(d).toLocaleDateString('en-NZ');
                                            const daysUntil = (d: string) => daysBetween(today, parseDate(d)!);
                                            const deadlineTile = (label: string, deadline: string, issued: boolean, issuedDate?: string) => {
                                                const timing = issued ? noticeTiming(issuedDate, deadline) : null;
                                                const tone = issued ? (timing!.late ? 'amber' : 'emerald') : isPast(deadline) ? 'red' : 'amber';
                                                const box = { amber: 'bg-amber-50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800/50', emerald: 'bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/50', red: 'bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-800/50' }[tone];
                                                const ink = { amber: 'text-amber-700 dark:text-amber-400', emerald: 'text-emerald-700 dark:text-emerald-400', red: 'text-red-600 dark:text-red-400' }[tone];
                                                return (
                                                    <div className={`p-3 rounded-xl border ${box} ${ink}`}>
                                                        <div className="text-[12px] font-bold mb-1">{label}</div>
                                                        <div className="text-sm font-bold font-mono">{fmt(deadline)}</div>
                                                        <div className="text-[12px] mt-0.5">{timing ? `${timing.text === 'Met' ? '✓ ' : ''}${timing.text}` : isPast(deadline) ? 'Passed' : `${daysUntil(deadline)}d remaining`}</div>
                                                    </div>
                                                );
                                            };
                                            return (
                                                <div className="space-y-3">
                                                <div className={`grid grid-cols-2 gap-3 ${needsNoi(meetingForm) ? 'md:grid-cols-3 lg:grid-cols-5' : 'md:grid-cols-3'}`}>
                                                    {needsNoi(meetingForm) && <>
                                                    {/* NOI Preferred */}
                                                    <div className={`p-3 rounded-xl border ${meetingForm.noiIssued ? 'bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/50' : isPast(dates.noiPref) ? 'bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-800/50' : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'}`}>
                                                        <div className={`text-[12px] font-bold mb-1 ${meetingForm.noiIssued ? 'text-emerald-700 dark:text-emerald-400' : isPast(dates.noiPref) ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'}`}>NOI Preferred</div>
                                                        <div className={`text-sm font-bold font-mono ${meetingForm.noiIssued ? 'text-emerald-700 dark:text-emerald-400' : isPast(dates.noiPref) ? 'text-red-600 dark:text-red-400' : 'text-slate-700 dark:text-slate-200'}`}>{fmt(dates.noiPref)}</div>
                                                        <div className="text-[12px] mt-0.5">{meetingForm.noiIssued ? <span className="text-emerald-700 dark:text-emerald-400">✓ Issued {meetingForm.noiIssuedDate ? fmt(meetingForm.noiIssuedDate) : ''}</span> : isPast(dates.noiPref) ? <span className="text-red-600 dark:text-red-400">Passed</span> : <span className="text-slate-500 dark:text-slate-400">{daysUntil(dates.noiPref)}d away</span>}</div>
                                                    </div>
                                                    {/* NOI Statutory */}
                                                    {deadlineTile('NOI Deadline', dates.noiDead, !!meetingForm.noiIssued, meetingForm.noiIssuedDate)}
                                                    </>}
                                                    {/* NOM Preferred */}
                                                    <div className={`p-3 rounded-xl border ${meetingForm.nomIssued ? 'bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/50' : isPast(dates.nomPref) ? 'bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-800/50' : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'}`}>
                                                        <div className={`text-[12px] font-bold mb-1 ${meetingForm.nomIssued ? 'text-emerald-700 dark:text-emerald-400' : isPast(dates.nomPref) ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'}`}>NOM Preferred</div>
                                                        <div className={`text-sm font-bold font-mono ${meetingForm.nomIssued ? 'text-emerald-700 dark:text-emerald-400' : isPast(dates.nomPref) ? 'text-red-600 dark:text-red-400' : 'text-slate-700 dark:text-slate-200'}`}>{fmt(dates.nomPref)}</div>
                                                        <div className="text-[12px] mt-0.5">{meetingForm.nomIssued ? <span className="text-emerald-700 dark:text-emerald-400">✓ Issued {meetingForm.nomIssuedDate ? fmt(meetingForm.nomIssuedDate) : ''}</span> : isPast(dates.nomPref) ? <span className="text-red-600 dark:text-red-400">Passed</span> : <span className="text-slate-500 dark:text-slate-400">{daysUntil(dates.nomPref)}d away</span>}</div>
                                                    </div>
                                                    {/* NOM Statutory */}
                                                    {deadlineTile('NOM Deadline', dates.nomDead, !!meetingForm.nomIssued, meetingForm.nomIssuedDate)}
                                                    {/* Meeting Date */}
                                                    <div className="p-3 rounded-xl border bg-pink-50 dark:bg-pink-900/10 border-pink-200 dark:border-pink-900/30">
                                                        <div className="text-[12px] font-bold mb-1 text-pink-600 dark:text-pink-400">Meeting Date</div>
                                                        <div className="text-sm font-bold font-mono text-pink-700 dark:text-pink-400">{fmt(meetingForm.date)}</div>
                                                        <div className="text-[12px] mt-0.5">
                                                            {isPast(meetingForm.date)
                                                                ? meetingForm.minutesIssued
                                                                    ? <span className="text-emerald-700 dark:text-emerald-400">✓ Minutes issued</span>
                                                                    : <span className="text-amber-700 dark:text-amber-400">Minutes due {fmt(dates.minutesDead)}</span>
                                                                : <span className="text-pink-600 dark:text-pink-400">{daysUntil(meetingForm.date)}d away</span>}
                                                        </div>
                                                    </div>
                                                </div>
                                                    {/* NOI Response Due — editable */}
                                                    {needsNoi(meetingForm) && (() => {
                                                        const meetingPast = !!meetingForm.date && isPast(meetingForm.date);
                                                        const responseOverdue = !meetingPast && !meetingForm.nominationsChecked && !!meetingForm.noiResponseDueDate && isPast(meetingForm.noiResponseDueDate);
                                                        return (
                                                            <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 p-3 rounded-xl border ${meetingForm.nominationsChecked ? 'bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/50' : responseOverdue ? 'bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-800/50' : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'}`}>
                                                                <div className={`w-full sm:w-auto text-[13px] font-bold ${meetingForm.nominationsChecked ? 'text-emerald-700 dark:text-emerald-400' : responseOverdue ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'}`}>Nominations due</div>
                                                                <div className="flex items-center gap-2">
                                                                    <div>
                                                                        <input type="date" aria-label="Nominations due date" className={`border dark:border-slate-700 dark:bg-slate-800 rounded-lg px-1.5 py-1 text-xs font-mono ${meetingForm.nominationsChecked ? 'text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800' : responseOverdue ? 'text-red-600 dark:text-red-400 border-red-300 dark:border-red-800' : 'dark:text-white'}`} value={meetingForm.noiResponseDueDate || ''} onChange={e => setMeetingForm({...meetingForm, noiResponseDueDate: e.target.value})} />
                                                                    </div>
                                                                    <div>
                                                                        <input type="time" aria-label="Nominations due time" className="border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg px-1.5 py-1 text-xs font-mono" value={meetingForm.noiResponseDueTime || ''} onChange={e => setMeetingForm({...meetingForm, noiResponseDueTime: e.target.value})} />
                                                                    </div>
                                                                </div>
                                                                <div className="flex items-center gap-1">
                                                                    <span className="text-[12px] text-slate-500 dark:text-slate-400 whitespace-nowrap">Remind</span>
                                                                    <input type="number" aria-label="Working days before to remind" min={0} max={30} className="w-12 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded px-1 py-0.5 text-[12px] font-mono text-center" value={meetingForm.noiResponseReminderDays ?? 2} onChange={e => setMeetingForm({...meetingForm, noiResponseReminderDays: parseInt(e.target.value) || 0})} />
                                                                    <span className="text-[12px] text-slate-500 dark:text-slate-400 ">working days before</span>
                                                                </div>
                                                                {meetingForm.nominationsChecked ? (
                                                                    <div className="flex items-center gap-3 sm:ml-auto">
                                                                        <span className="text-[12px] text-emerald-700 dark:text-emerald-400 font-semibold">✓ Nominations checked {meetingForm.nominationsCheckedDate ? fmt(meetingForm.nominationsCheckedDate) : ''}</span>
                                                                        <button onClick={() => handleMarkIssued('NOMINATIONS', null)} className="text-[12px] text-slate-500 dark:text-slate-400 hover:text-red-500 underline">Undo</button>
                                                                    </div>
                                                                ) : (
                                                                    <button onClick={() => handleMarkIssued('NOMINATIONS', localToday())} className="w-full sm:w-auto sm:ml-auto text-[12px] font-semibold px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 text-slate-500 dark:text-slate-400 hover:bg-emerald-50 hover:border-emerald-400 hover:text-emerald-700 dark:hover:bg-emerald-950/30 dark:hover:text-emerald-400 transition-colors">
                                                                        Mark nominations as checked
                                                                    </button>
                                                                )}
                                                            </div>
                                                        );
                                                    })()}
                                                </div>
                                            );
                                        })()}

                                        {canEnterResults && !showPostMeetingCard && (
                                            <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-sm">
                                                <div>
                                                    <p className="text-sm font-bold text-slate-700 dark:text-slate-200">AGM results {meetingForm.postMeetingUpdateSaved && <span className="text-emerald-700 dark:text-emerald-400">✓ Entered</span>}</p>
                                                    <p className="text-[13px] text-slate-500 dark:text-slate-400">Levy dates, budget and fund balances approved at the AGM. Enter them any time.</p>
                                                </div>
                                                <button onClick={openResults} className={`px-4 py-2 text-xs font-bold rounded-lg transition-colors ${meetingForm.postMeetingUpdateSaved ? 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800' : 'bg-pink-600 hover:bg-pink-700 text-white'}`}>{meetingForm.postMeetingUpdateSaved ? 'Change results' : 'Enter AGM results'}</button>
                                            </div>
                                        )}

                                        {/* Full-width checklist */}
                                        <div className="bg-white dark:bg-slate-900 rounded-2xl border dark:border-slate-800 shadow-sm overflow-hidden">
                                            <div className="flex items-center gap-2 px-5 pt-5 pb-4">
                                                <ClipboardCheck size={16} className="text-pink-600 dark:text-pink-400" />
                                                <h3 className="text-xs font-bold dark:text-white">Meeting Checklist</h3>
                                                {allChecklistItems.length > 0 && (
                                                    <span className={`text-[12px] font-bold ${checkedCount === allChecklistItems.length ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}`}>
                                                        {checkedCount}/{allChecklistItems.length}
                                                    </span>
                                                )}
                                            </div>
                                            {allChecklistItems.length > 0 && (
                                                <div className="mx-5 mb-3 h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                                    <div
                                                        className={`h-full rounded-full transition-all duration-300 ${checkedCount === allChecklistItems.length ? 'bg-emerald-500' : 'bg-pink-500'}`}
                                                        style={{ width: `${(checkedCount / allChecklistItems.length) * 100}%` }}
                                                    />
                                                </div>
                                            )}

                                            <div className="space-y-3 px-5 pb-5">
                                                {meetingStages.map(stage => {
                                                    const stageLabel = { NOI: 'NOI', NOM: 'NOM', PRIOR_TO_MEETING: 'Prior to Meeting', AFTER_MEETING: 'After Meeting' }[stage];
                                                    const items = checklist[stage];
                                                    const doneCount = items.filter(isDoneItem).length;
                                                    const isIssued = stage === 'NOI' ? !!meetingForm.noiIssued : stage === 'NOM' ? !!meetingForm.nomIssued : stage === 'AFTER_MEETING' ? !!meetingForm.minutesIssued : false;
                                                    const issuedDate = stage === 'NOI' ? meetingForm.noiIssuedDate : stage === 'NOM' ? meetingForm.nomIssuedDate : stage === 'AFTER_MEETING' ? meetingForm.minutesIssuedDate : undefined;
                                                    const open = isStageOpen(stage);
                                                    const overdue = !getChasedStages(meetingForm).includes(stage) ? 0 : items.filter(i => { const d = isDoneItem(i) ? null : getItemDue(i, stage, form, meetingForm, systemSettings); return !!d && daysBetween(new Date(), d) < 0; }).length;
                                                    // Finished before this visit. Anything ticked now stays in view until it is saved.
                                                    const finished = savedMeeting && !items.every(i => isItemDone(i, savedMeeting, form)) ? items.filter(i => isDoneItem(i) && isItemDone(i, savedMeeting, form)) : [];
                                                    const visible = showFinished[stage] ? items : items.filter(i => !finished.includes(i));
                                                    const grouped = stage === 'AFTER_MEETING' && items.some(i => i.group);
                                                    const groups: { name: string; items: MeetingChecklistItem[] }[] = grouped
                                                        ? [...TASK_GROUPS.map(g => ({ name: g as string, items: visible.filter(i => i.group === g) })), { name: 'Other', items: visible.filter(i => !i.group || !TASK_GROUPS.includes(i.group)) }].filter(g => g.items.length)
                                                        : [{ name: '', items: visible }];
                                                    return (
                                                        <div key={stage} className="border dark:border-slate-700 rounded-xl overflow-hidden">
                                                            <div className={`flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-50 dark:bg-slate-800/50 ${open ? 'border-b dark:border-slate-700' : ''}`}>
                                                                <div className="flex flex-wrap items-center gap-2">
                                                                    <button type="button" onClick={() => setStageToggles(t => ({ ...t, [stage]: !open }))} aria-expanded={open} className="flex items-center gap-1.5 text-[13px] font-bold text-slate-700 dark:text-slate-200 hover:text-pink-700 dark:hover:text-pink-400">
                                                                        <ChevronDown size={15} className={`transition-transform ${open ? '' : '-rotate-90'}`} /> {stageLabel}
                                                                    </button>
                                                                    {items.length > 0 && (
                                                                        <span className={`text-[12px] font-bold px-2 py-0.5 rounded-full border ${doneCount === items.length ? 'bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/30 text-emerald-700 dark:text-emerald-400' : doneCount === 0 ? 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400' : 'bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800/50 text-amber-700 dark:text-amber-400'}`}>
                                                                            {doneCount}/{items.length}
                                                                        </span>
                                                                    )}
                                                                    {overdue > 0 && !effectiveLocked && <span className="text-[12px] font-bold text-red-700 dark:text-red-400">{overdue} overdue</span>}
                                                                    {stage === 'AFTER_MEETING' && open && canEditAdminFields && !effectiveLocked && items.some(i => !isDoneItem(i) && i.action !== 'minutes_issued') && (
                                                                        <button
                                                                            onClick={handleMarkAllAfterMeeting}
                                                                            className="text-[12px] font-bold text-slate-500 dark:text-slate-400 hover:text-pink-600 border border-slate-200 dark:border-slate-700 hover:border-pink-200 dark:hover:border-pink-700 px-2 py-0.5 rounded transition-colors"
                                                                        >
                                                                            Mark all complete
                                                                        </button>
                                                                    )}
                                                                </div>
                                                                {(stage === 'NOI' || stage === 'NOM' || stage === 'AFTER_MEETING') && (
                                                                    isIssued ? (
                                                                        <div className="flex items-center gap-1">
                                                                            <CheckCircle2 size={10} className="text-emerald-700 dark:text-emerald-400" />
                                                                            <span className="text-[12px] font-bold text-emerald-700 dark:text-emerald-400">Issued</span>
                                                                            <input type="date" aria-label={`Date ${stage === 'AFTER_MEETING' ? 'minutes' : stageLabel} issued`} title="Correct this if it went out on another day" max={localToday()} disabled={effectiveLocked}
                                                                                className="border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg px-1.5 py-0.5 text-[12px] font-mono disabled:opacity-70"
                                                                                value={issuedDate || ''} onChange={e => handleMarkIssued(stage, e.target.value)} />
                                                                            {!effectiveLocked && <button onClick={() => handleMarkIssued(stage, null)} className="ml-1 text-[12px] text-slate-500 dark:text-slate-400 hover:text-red-500 underline">Undo</button>}
                                                                        </div>
                                                                    ) : (
                                                                        <button onClick={() => handleMarkIssued(stage, localToday())} disabled={effectiveLocked} className="text-[12px] font-bold text-pink-600 dark:text-pink-400 hover:text-pink-700 border border-pink-200 hover:border-pink-300 px-2 py-0.5 rounded transition-colors disabled:opacity-40">{stage === 'AFTER_MEETING' ? 'Mark Minutes Issued' : 'Mark as Issued'}</button>
                                                                    )
                                                                )}
                                                            </div>
                                                            {open && <div>
                                                                {finished.length > 0 && (
                                                                    <button type="button" onClick={() => setShowFinished(s => ({ ...s, [stage]: !s[stage] }))} aria-expanded={!!showFinished[stage]} className="w-full text-left px-4 py-2 text-[12px] font-bold text-emerald-700 dark:text-emerald-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 border-b dark:border-slate-800 flex items-center gap-1.5">
                                                                        <CheckCircle2 size={13} /> {showFinished[stage] ? 'Hide' : 'Show'} {finished.length} finished task{finished.length !== 1 ? 's' : ''}
                                                                    </button>
                                                                )}
                                                                {groups.map(group => <React.Fragment key={group.name}>
                                                                {group.name && <h4 className="px-4 pt-3 pb-1 text-[12px] font-bold text-slate-500 dark:text-slate-400">{group.name}</h4>}
                                                                {group.items.map(item => {
                                                                    const isDone = isDoneItem(item);
                                                                    const due = getItemDue(item, stage, form, meetingForm, systemSettings);
                                                                    const daysLeft = due ? daysBetween(new Date(), due) : 0;
                                                                    const isOverdue = !isDone && !!due && daysLeft < 0;
                                                                    const doneOn = itemDoneDate(item, meetingForm);
                                                                    const request = item.action === 'accounts' ? getAccountsRequest(form, meetingForm) : null;
                                                                    const rowId = `task-${item.id}`;
                                                                    return (
                                                                        <div key={item.id} className={`flex items-center gap-3 px-3 border-b dark:border-slate-800 last:border-b-0 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors border-l-4 ${isDone ? 'border-l-emerald-300 dark:border-l-emerald-700' : isOverdue ? 'border-l-red-400 dark:border-l-red-600 bg-red-50/30 dark:bg-red-950/10' : 'border-l-transparent'}`}>
                                                                            <input id={rowId} type="checkbox" className="rounded text-pink-600 dark:text-pink-400 focus:ring-pink-500 w-4 h-4 shrink-0" checked={isDone} onChange={() => handleToggleChecklistItem(item)} disabled={effectiveLocked || !!request} title={request ? 'Ticks itself once accounts have been asked' : undefined} />
                                                                            <label htmlFor={rowId} className="flex-1 min-w-0 py-3 cursor-pointer">
                                                                                <span className={`text-[13px] ${isDone ? 'text-slate-500 dark:text-slate-400 line-through' : 'text-slate-700 dark:text-slate-300'}`}>{item.label}</span>
                                                                                {item.owner && <span className="ml-2 text-[12px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300">{item.owner}</span>}
                                                                                {item.help && !isDone && <span className="block text-[12px] text-slate-500 dark:text-slate-400 mt-0.5 whitespace-pre-line">{item.help}</span>}
                                                                                {request?.requested && <span className="block text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">{form.agmCycleFinancialsNeededBy ? `Needed by ${formatDateNZ(form.agmCycleFinancialsNeededBy)}. ` : ''}{form.agmCycleFinancialsStatus === 'done' ? 'Accounts have finished them.' : form.agmCycleFinancialsStatus === 'in_progress' ? 'Accounts are working on them.' : form.agmCycleFinancialsAltDate ? `Accounts suggest ${formatDateNZ(form.agmCycleFinancialsAltDate)} instead. Answer in Financial, FYE Schedule.` : form.agmCycleFinancialsConfirmedByAccounts ? 'Accounts have confirmed the date.' : 'Waiting for accounts to confirm.'}</span>}
                                                                            </label>
                                                                            {request && !request.started && hasPermission('create_edit_meetings') && !(complex.meetings || []).some(m => m.id === meetingForm.id && m.type === 'AGM' && m.date === meetingForm.date) && <span className="shrink-0 text-[12px] text-slate-500 dark:text-slate-400">Save the meeting first</span>}
                                                                            {request && !request.started && hasPermission('create_edit_meetings') && (complex.meetings || []).some(m => m.id === meetingForm.id && m.type === 'AGM' && m.date === meetingForm.date) && (
                                                                                <button onClick={() => openAskAccounts(form.id, meetingForm.id!)} className="shrink-0 text-[12px] font-bold text-pink-700 dark:text-pink-400 border border-pink-200 dark:border-pink-800 hover:bg-pink-50 dark:hover:bg-pink-900/20 px-2.5 py-1 rounded-lg transition-colors">{request.requested ? 'Change date' : 'Ask accounts'}</button>
                                                                            )}
                                                                            {item.action === 'results' && canEnterResults && !isDone && (
                                                                                <button onClick={openResults} className="shrink-0 text-[12px] font-bold text-pink-700 dark:text-pink-400 border border-pink-200 dark:border-pink-800 hover:bg-pink-50 dark:hover:bg-pink-900/20 px-2.5 py-1 rounded-lg transition-colors">Enter AGM results</button>
                                                                            )}
                                                                            {isDone ? (!request && doneOn && (
                                                                                <span className="text-[12px] font-bold px-1.5 py-0.5 rounded shrink-0 bg-emerald-50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/40 whitespace-nowrap">✓ {formatDateNZ(doneOn)}</span>
                                                                            )) : due && (
                                                                                <span className={`text-[12px] font-bold px-1.5 py-0.5 rounded shrink-0 ${daysLeft <= 1 ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400' : daysLeft <= 7 ? 'bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-400' : 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-400'}`}>{daysLeft < 0 ? `Overdue (${due.toLocaleDateString('en-NZ')})` : daysLeft === 0 ? 'Due today' : `Due ${due.toLocaleDateString('en-NZ')}`}</span>
                                                                            )}
                                                                        </div>
                                                                    );
                                                                })}
                                                                </React.Fragment>)}
                                                                {items.length === 0 && <div className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 italic">No items configured for this stage.</div>}
                                                            </div>}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>

                                        {/* Post-meeting update card */}
                                        {showPostMeetingCard && (
                                            <div ref={postMeetingCardRef} className="border-2 border-blue-500 dark:border-blue-600 rounded-2xl overflow-hidden bg-white dark:bg-slate-900 shadow-sm">
                                                <div className="flex items-center gap-2.5 px-5 py-3.5 bg-blue-50 dark:bg-blue-950/30 border-b border-blue-100 dark:border-blue-900/40">
                                                    <div className="w-2 h-2 rounded-full bg-blue-500 flex-shrink-0" />
                                                    <h3 className="text-xs font-bold text-blue-700 dark:text-blue-400 flex-1">AGM results</h3>
                                                    <span className="text-[12px] text-slate-500 dark:text-slate-400">These are the figures on record now. Change them to what the AGM approved.</span>
                                                </div>
                                                <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
                                                    {postMeetingFields.map(field => {
                                                        if (field.fieldKey === 'levyDueDates') return null;
                                                        if (field.fieldKey === 'levyInstalments') return (
                                                            <div key={field.id} className="col-span-full flex flex-col gap-3">
                                                                <div className="flex flex-col gap-1">
                                                                    <label className="text-[12px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                                                                        {field.label}
                                                                        {field.required && <span className="text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 px-1.5 py-0.5 rounded text-[12px] font-bold normal-case tracking-normal">Required</span>}
                                                                    </label>
                                                                    <select
                                                                        className="w-40 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                                                                        value={postMeetingFormData[field.id] || ''}
                                                                        onChange={e => {
                                                                            const count = e.target.value;
                                                                            const n = parseInt(count) || 0;
                                                                            setPostMeetingFormData(prev => ({ ...prev, [field.id]: count }));
                                                                            setPostMeetingSchedule(prev => {
                                                                                const baseYear = new Date().getFullYear() + 1;
                                                                                const first = prev[0] || { month: 1, day: 1, year: baseYear };
                                                                                const monthly = buildMonthlySchedule(n, first.month, first.day, first.year ?? baseYear);
                                                                                return Array.from({ length: n }, (_, i) => prev[i] || monthly[i]);
                                                                            });
                                                                        }}
                                                                    >
                                                                        <option value="">Select</option>
                                                                        {Array.from({ length: 12 }, (_, i) => i + 1).map(n => (
                                                                            <option key={n} value={String(n)}>{n}</option>
                                                                        ))}
                                                                    </select>
                                                                </div>
                                                                {postMeetingSchedule.length > 0 && (
                                                                    <div className="space-y-3">
                                                                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400">Levy Due Dates</label>
                                                                        <div className="flex items-end gap-2 flex-wrap bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5">
                                                                            <span className="text-[12px] font-bold text-slate-500 dark:text-slate-400 self-center">Quick fill:</span>
                                                                            <div>
                                                                                <label className="block text-[12px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">Day</label>
                                                                                <input type="number" min={1} max={31} value={pmQf.day} onChange={e => setPmQf(q => ({ ...q, day: parseInt(e.target.value) || 1 }))} className="w-12 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg p-1.5 text-sm outline-none focus:ring-1 focus:ring-blue-500 text-center" />
                                                                            </div>
                                                                            <div>
                                                                                <label className="block text-[12px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">Start month</label>
                                                                                <select value={pmQf.month} onChange={e => setPmQf(q => ({ ...q, month: parseInt(e.target.value) }))} className="border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg p-1.5 text-sm outline-none focus:ring-1 focus:ring-blue-500">
                                                                                    {['January','February','March','April','May','June','July','August','September','October','November','December'].map((m, mi) => <option key={mi + 1} value={mi + 1}>{m}</option>)}
                                                                                </select>
                                                                            </div>
                                                                            <div>
                                                                                <label className="block text-[12px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">Year</label>
                                                                                <input type="number" min={2024} max={2099} value={pmQf.year} onChange={e => setPmQf(q => ({ ...q, year: parseInt(e.target.value) || new Date().getFullYear() + 1 }))} className="w-20 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg p-1.5 text-sm outline-none focus:ring-1 focus:ring-blue-500 text-center" />
                                                                            </div>
                                                                            <button type="button" onClick={() => { const n = postMeetingSchedule.length; if (n > 0) setPostMeetingSchedule(buildMonthlySchedule(n, pmQf.month, pmQf.day, pmQf.year)); }} className="px-3 py-1.5 bg-blue-500 hover:bg-blue-600 text-white text-xs font-bold rounded-lg whitespace-nowrap">Fill Monthly →</button>
                                                                        </div>
                                                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                                                            {postMeetingSchedule.map((entry, idx) => (
                                                                                <div key={idx} className="flex items-center gap-2 border dark:border-slate-700 rounded-xl px-3 py-2">
                                                                                    <span className="text-[12px] font-bold text-slate-500 dark:text-slate-400 w-16 shrink-0">Instal. {idx + 1}</span>
                                                                                    <input
                                                                                        type="number"
                                                                                        min={1}
                                                                                        max={31}
                                                                                        title="Changing this day updates all instalments"
                                                                                        className="w-12 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg p-1.5 text-sm outline-none focus:ring-1 focus:ring-blue-500 text-center"
                                                                                        value={entry.day}
                                                                                        onChange={e => {
                                                                                            const day = parseInt(e.target.value) || 1;
                                                                                            setPostMeetingSchedule(postMeetingSchedule.map(en => ({ ...en, day })));
                                                                                        }}
                                                                                    />
                                                                                    <select
                                                                                        className="flex-1 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg p-1.5 text-sm outline-none focus:ring-1 focus:ring-blue-500"
                                                                                        value={entry.month}
                                                                                        onChange={e => {
                                                                                            const s = [...postMeetingSchedule];
                                                                                            s[idx] = { ...s[idx], month: parseInt(e.target.value) };
                                                                                            setPostMeetingSchedule(s);
                                                                                        }}
                                                                                    >
                                                                                        {['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].map((m, mi) => (
                                                                                            <option key={mi + 1} value={mi + 1}>{m}</option>
                                                                                        ))}
                                                                                    </select>
                                                                                    <input
                                                                                        type="number"
                                                                                        min={2020}
                                                                                        max={2099}
                                                                                        className="w-16 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg p-1.5 text-sm outline-none focus:ring-1 focus:ring-blue-500 text-center"
                                                                                        value={entry.year ?? new Date().getFullYear()}
                                                                                        onChange={e => {
                                                                                            const s = [...postMeetingSchedule];
                                                                                            const yr = parseInt(e.target.value);
                                                                                            s[idx] = { ...s[idx], year: yr >= 2020 ? yr : undefined };
                                                                                            setPostMeetingSchedule(s);
                                                                                        }}
                                                                                    />
                                                                                </div>
                                                                            ))}
                                                                        </div>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        );
                                                        return (
                                                            <div key={field.id} className="flex flex-col gap-1">
                                                                <label className="text-[12px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                                                                    {field.label}
                                                                    {field.required && <span className="text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 px-1.5 py-0.5 rounded text-[12px] font-bold normal-case tracking-normal">Required</span>}
                                                                </label>
                                                                <input
                                                                    type="text"
                                                                    className="border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-500 font-family-inherit"
                                                                    value={postMeetingFormData[field.id] ?? ''}
                                                                    onChange={e => setPostMeetingFormData(prev => ({ ...prev, [field.id]: e.target.value }))}
                                                                    placeholder={field.fieldKey.includes('Balance') || field.fieldKey.includes('Budget') ? 'e.g. $12,000' : ''}
                                                                />
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                                <div className="flex items-center justify-between px-5 py-3.5 border-t dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50">
                                                    <span className="text-[12px] text-slate-500 dark:text-slate-400">Required fields must be filled before saving</span>
                                                    <div className="flex gap-2">
                                                        <button
                                                            onClick={() => setResultsOpen(false)}
                                                            className="px-4 py-2 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 text-xs font-bold rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                                                        >
                                                            Cancel
                                                        </button>
                                                        <button
                                                            onClick={handleSavePostMeeting}
                                                            disabled={hasRequiredPostMeetingMissing || saving}
                                                            className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                                        >
                                                            Save AGM results
                                                        </button>
                                                    </div>
                                                </div>
                                            </div>
                                        )}

                                        {/* Delete row */}
                                        {selectedMeetingId !== 'new' && !effectiveLocked && (
                                            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border dark:border-slate-800 shadow-sm">
                                                {meetingDeleteConfirm === selectedMeetingId && (
                                                    <div className="flex items-center gap-3 p-3 bg-red-50 dark:bg-red-950/20 rounded-xl border border-red-100 dark:border-red-900/30 mb-3">
                                                        <span className="text-xs text-red-700 dark:text-red-400 font-medium flex-1">Remove this meeting permanently?</span>
                                                        <button onClick={() => confirmDeleteMeeting(selectedMeetingId!)} className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-lg transition-colors">Delete</button>
                                                        <button onClick={() => setMeetingDeleteConfirm(null)} className="px-3 py-1.5 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">Cancel</button>
                                                    </div>
                                                )}
                                                <button onClick={(e) => handleDeleteMeeting(e, selectedMeetingId!)} className="flex items-center gap-2 px-4 py-2.5 bg-red-50 dark:bg-red-950/20 text-red-700 dark:text-red-400 rounded-xl hover:bg-red-100 dark:hover:bg-red-900/30 border border-red-100 dark:border-red-900/30 transition-colors text-xs font-bold"><Trash2 size={14} /> Delete Meeting</button>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>
                        </>
                    )}

                    {askAccountsModal}

                    {/* AGM email draft modal */}
                    {agmEmailModal && (
                        <div
                            className="fixed inset-0 !mt-0 z-50 flex items-center justify-center bg-black/50 p-4"
                            onClick={e => { if (e.target === e.currentTarget) { setAgmEmailModal(false); } }}
                        >
                            <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-lg">
                                <div className="flex items-center justify-between p-5 border-b dark:border-slate-700">
                                    <div className="flex items-center gap-3">
                                        <div className="w-9 h-9 rounded-xl bg-pink-50 dark:bg-pink-900/30 flex items-center justify-center">
                                            <Mail size={16} className="text-pink-600 dark:text-pink-400" />
                                        </div>
                                        <div>
                                            <p className="font-bold text-slate-800 dark:text-white text-sm">Draft Email</p>
                                            <p className="text-xs text-slate-500 dark:text-slate-400">{meetingForm.type} Notification — {form.name}</p>
                                        </div>
                                    </div>
                                    <button onClick={() => { setAgmEmailModal(false); }} className="text-slate-500 dark:text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1">
                                        <X size={18} />
                                    </button>
                                </div>
                                <div className="p-5 space-y-4">
                                    <div>
                                        <p className="text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1.5">Subject</p>
                                        <div className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 select-all">
                                            {agmEmailSubject}
                                        </div>
                                    </div>
                                    <div>
                                        <p className="text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1.5">Body</p>
                                        <textarea
                                            className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2.5 text-sm text-slate-700 dark:text-slate-200 resize-y min-h-[220px] outline-none focus:ring-2 focus:ring-pink-500 leading-relaxed"
                                            value={agmEmailBody}
                                            onChange={e => setAgmEmailBody(e.target.value)}
                                        />
                                    </div>
                                    <p className="text-[12px] text-slate-500 dark:text-slate-400">Change the wording if needed, then copy it or open it in your email. Attach the documents and choose who to send it to there.</p>
                                </div>
                                <div className="flex items-center justify-between px-5 pb-5">
                                    <p className="text-[12px] text-slate-500 dark:text-slate-400">BC: <span className="font-semibold text-slate-500 dark:text-slate-400">{form.bcNumber} — {form.name}</span></p>
                                    <EmailButtons subject={agmEmailSubject} body={agmEmailBody} />
                                </div>
                            </div>
                        </div>
                    )}

                    {activeTab === 'compliance' && (
                        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-300">
                        {/* H&S Plan */}
                        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-sm border dark:border-slate-800 space-y-5">
                            <h3 className="text-[12px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-2 border-b dark:border-slate-800 pb-3">
                                <Shield size={16} className="text-pink-600 dark:text-pink-400" /> Health &amp; Safety Plan
                                {hsEditing ? (
                                    <button onClick={() => setHsEditing(false)} className="ml-auto flex items-center gap-1 text-[12px] font-bold text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300 transition-colors"><Check size={12} /> Done</button>
                                ) : (
                                    <button onClick={() => setHsEditing(true)} className="ml-auto flex items-center gap-1 text-[12px] font-bold text-pink-600 dark:text-pink-400 hover:text-pink-700 transition-colors"><Pencil size={12} /> Edit</button>
                                )}
                            </h3>
                            <div
                                className={`flex items-center justify-between p-3 rounded-2xl border dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/50 select-none ${hsEditing ? 'cursor-pointer' : 'cursor-default'}`}
                                onClick={() => hsEditing && setForm(f => ({ ...f, hasHsReport: !f.hasHsReport }))}
                            >
                                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">H&amp;S Plan in place</span>
                                <div className={`w-12 h-6 rounded-full p-1 transition-colors ${form.hasHsReport ? 'bg-pink-600' : 'bg-slate-300 dark:bg-slate-700'}`}>
                                    <div className={`w-4 h-4 bg-white rounded-full transition-transform ${form.hasHsReport ? 'translate-x-6' : 'translate-x-0'}`}></div>
                                </div>
                            </div>
                            {form.hasHsReport && (
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Plan Date</label>
                                        {hsEditing ? (
                                            <input type="date" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500" value={form.hsReportDate || ''} onChange={e => setForm({ ...form, hsReportDate: e.target.value })} />
                                        ) : (
                                            <p className="text-sm font-medium text-slate-700 dark:text-slate-200 px-1 py-1">{form.hsReportDate ? formatDateNZ(form.hsReportDate) : '—'}</p>
                                        )}
                                    </div>
                                    <div>
                                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Prepared By</label>
                                        {hsEditing ? (
                                            <input type="text" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500" value={form.hsReportBy || ''} onChange={e => setForm({ ...form, hsReportBy: e.target.value })} placeholder="Name or company" />
                                        ) : (
                                            <p className="text-sm font-medium text-slate-700 dark:text-slate-200 px-1 py-1">{form.hsReportBy || '—'}</p>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                        {/* BWOF & Compliance */}
                        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-sm border dark:border-slate-800 space-y-5">
                            <h3 className="text-[12px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-2 border-b dark:border-slate-800 pb-3">
                                <Shield size={16} className="text-pink-600 dark:text-pink-400" /> BWOF &amp; Compliance
                                {complianceEditing ? (
                                    <button onClick={() => setComplianceEditing(false)} className="ml-auto flex items-center gap-1 text-[12px] font-bold text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300 transition-colors"><Check size={12} /> Done</button>
                                ) : (
                                    <button onClick={() => setComplianceEditing(true)} className="ml-auto flex items-center gap-1 text-[12px] font-bold text-pink-600 dark:text-pink-400 hover:text-pink-700 transition-colors"><Pencil size={12} /> Edit</button>
                                )}
                            </h3>
                            <div className="space-y-4">
                                <div>
                                    <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Has BWOF</label>
                                    {complianceEditing ? (
                                        <>
                                            <div className="flex gap-2">
                                                {([['Yes', true], ['No', false]] as const).map(([label, value]) => (
                                                    <button key={label} type="button"
                                                        disabled={!value && !!form.bwofExpiry}
                                                        onClick={() => setForm(f => ({ ...f, hasBwof: value }))}
                                                        className={`px-4 py-2 rounded-xl text-sm font-bold border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${form.hasBwof === value ? 'bg-pink-600 border-pink-600 text-white' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'}`}>{label}</button>
                                                ))}
                                            </div>
                                            {form.bwofExpiry && <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">To choose No, first remove the expiry date (admin only).</p>}
                                        </>
                                    ) : (
                                        <p className="text-sm font-medium text-slate-700 dark:text-slate-200 px-1 py-1">{form.bwofExpiry || form.hasBwof ? 'Yes' : form.hasBwof === false ? 'No' : 'Not recorded'}</p>
                                    )}
                                </div>
                                <div>
                                    <div className="flex items-center justify-between mb-1">
                                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400">BWOF Expiry Date</label>
                                        {complianceEditing && canEditAdminFields && form.bwofExpiry && (
                                            <button type="button" onClick={handleBwofRemove} className="text-[12px] font-bold text-pink-600 dark:text-pink-400 hover:text-pink-700 dark:hover:text-pink-300 transition-colors">Remove</button>
                                        )}
                                    </div>
                                    {complianceEditing ? (
                                        <div className="relative">
                                            <Calendar className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" size={16} />
                                            <input type="date" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm cursor-pointer" value={bwofDraft} onChange={e => { setBwofDraft(e.target.value); bwofDraftRef.current = e.target.value; }} onBlur={() => handleBwofDateChange(bwofDraftRef.current)} />
                                        </div>
                                    ) : (
                                        <p className="text-sm font-medium text-slate-700 dark:text-slate-200 px-1 py-1">{form.bwofExpiry ? formatDateNZ(form.bwofExpiry) : 'Not set'}</p>
                                    )}
                                </div>
                                <div>
                                    <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Compliance Company</label>
                                    {complianceEditing ? (
                                        <select className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500" value={form.complianceCompany || ''} onChange={e => setForm({...form, complianceCompany: e.target.value})}>
                                            <option value="">-- Choose Contractor --</option>
                                            {bwofCos.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                                        </select>
                                    ) : (
                                        <p className="text-sm font-medium text-slate-700 dark:text-slate-200 px-1 py-1">{form.complianceCompany || '—'}</p>
                                    )}
                                </div>
                            </div>
                        </div>
                        {/* Conflict of Interest Register */}
                        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 min-h-[500px]">
                            <div className="lg:col-span-3">
                                {selectedConflictId ? (
                                    <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border dark:border-slate-800 shadow-xl space-y-5">
                                        <div className="flex justify-between items-center border-b dark:border-slate-800 pb-3">
                                            <h3 className="font-bold text-xs dark:text-white text-slate-500">
                                                {selectedConflictId === 'new' ? 'New Entry' : 'Edit Entry'}
                                            </h3>
                                            <button onClick={() => { setSelectedConflictId(null); setConflictForm({}); }} aria-label="Close" className="p-1 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition-colors"><X size={18}/></button>
                                        </div>

                                        <div className="space-y-4">
                                            <div>
                                                <label className="text-[12px] font-bold text-slate-500 dark:text-slate-400 block mb-1">Col 1 — Name of Committee Member</label>
                                                <input type="text" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500" value={conflictForm.memberName || ''} onChange={e => setConflictForm({...conflictForm, memberName: e.target.value})} placeholder="Full name" />
                                            </div>
                                            <div>
                                                <label className="text-[12px] font-bold text-slate-500 dark:text-slate-400 block mb-1">Col 2 — Body Corporate Matter</label>
                                                <textarea rows={2} className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500 resize-none" value={conflictForm.matter || ''} onChange={e => setConflictForm({...conflictForm, matter: e.target.value})} placeholder="Matter being considered by the Committee" />
                                            </div>
                                            <div>
                                                <label className="text-[12px] font-bold text-slate-500 dark:text-slate-400 block mb-1">Col 3 — Nature & Extent of Financial Conflict</label>
                                                <textarea rows={3} className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500 resize-none" value={conflictForm.conflictNature || ''} onChange={e => setConflictForm({...conflictForm, conflictNature: e.target.value})} placeholder="Nature and extent of the conflict of interest" />
                                            </div>
                                            <div className="grid grid-cols-2 gap-4">
                                                <div>
                                                    <label className="text-[12px] font-bold text-slate-500 dark:text-slate-400 block mb-1">Col 4 — Date Disclosed</label>
                                                    <input type="date" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500" value={conflictForm.dateDisclosed || ''} onChange={e => setConflictForm({...conflictForm, dateDisclosed: e.target.value})} />
                                                </div>
                                                <div>
                                                    <label className="text-[12px] font-bold text-slate-500 dark:text-slate-400 block mb-1">Col 5 — Breach? (s114C / s114D)</label>
                                                    <select className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500" value={conflictForm.breachOccurred || ''} onChange={e => setConflictForm({...conflictForm, breachOccurred: e.target.value as any})}>
                                                        <option value="">-- Select --</option>
                                                        <option value="NO">NO</option>
                                                        <option value="YES">YES</option>
                                                    </select>
                                                </div>
                                            </div>
                                            {conflictForm.breachOccurred === 'YES' && (
                                                <div>
                                                    <label className="text-[12px] font-bold text-slate-500 dark:text-slate-400 block mb-1">Col 6 — Date Committee Notified Body Corporate (s114E)</label>
                                                    <input type="date" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500" value={conflictForm.breachNotifiedDate || ''} onChange={e => setConflictForm({...conflictForm, breachNotifiedDate: e.target.value})} />
                                                </div>
                                            )}
                                        </div>

                                        <div className="flex gap-3 pt-2 border-t dark:border-slate-800">
                                            {selectedConflictId !== 'new' && (
                                                <button onClick={() => handleDeleteConflictEntry(selectedConflictId!)} className="p-4 bg-red-50 dark:bg-red-950/20 text-red-700 dark:text-red-400 rounded-2xl hover:bg-red-100 dark:hover:bg-red-900/30 border border-red-100 dark:border-red-900/30 transition-colors"><Trash2 size={18}/></button>
                                            )}
                                            <button onClick={handleSaveConflictEntry} className="flex-1 bg-pink-600 hover:bg-pink-700 text-white py-4 rounded-2xl font-bold shadow-lg flex items-center justify-center gap-2"><Save size={18} /> Save Entry</button>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="flex flex-col items-center justify-center h-full text-slate-500 dark:text-slate-400 border-2 border-dashed dark:border-slate-800 rounded-3xl p-10 bg-white/40 dark:bg-slate-900/40">
                                        <ClipboardCheck size={48} className="opacity-20 mb-4 text-pink-600 dark:text-pink-400"/>
                                        <h4 className="font-bold text-slate-500 dark:text-slate-400 mb-1">Conflict of Interest Register</h4>
                                        <p className="text-xs italic text-center max-w-[240px]">Select an entry to edit, or add a new committee member conflict disclosure.</p>
                                    </div>
                                )}
                            </div>

                            <div className="lg:col-span-1 bg-slate-100 dark:bg-slate-800/40 rounded-3xl p-5 border dark:border-slate-700/50 flex flex-col shadow-inner overflow-hidden">
                                <div className="flex justify-between items-center mb-4">
                                    <h3 className="text-[12px] font-bold text-slate-600 dark:text-slate-400">Entries</h3>
                                    <button onClick={() => { setConflictForm({}); setSelectedConflictId('new'); }} className="flex items-center gap-1.5 px-3 py-1.5 bg-pink-600 hover:bg-pink-700 text-white rounded-lg text-xs font-bold transition-all shadow-sm">
                                        <Plus size={13} /> Add
                                    </button>
                                </div>
                                <div className="flex-1 space-y-2 overflow-y-auto pr-1 custom-scrollbar mb-4">
                                    {(form.conflictRegister || []).length === 0 ? (
                                        <div className="py-8 text-center flex flex-col items-center gap-2">
                                            <UserCircle size={24} className="text-slate-500 dark:text-slate-400" />
                                            <p className="text-xs font-medium text-slate-600 dark:text-slate-400">No entries yet</p>
                                            <p className="text-[12px] text-slate-500 dark:text-slate-400">Add an entry using the button below</p>
                                        </div>
                                    ) : (form.conflictRegister || []).map(entry => (
                                        <div key={entry.id} onClick={() => { setConflictForm({...entry}); setSelectedConflictId(entry.id); }} className={`p-3 bg-white dark:bg-slate-900 rounded-xl border-2 transition-all cursor-pointer hover:shadow-md ${selectedConflictId === entry.id ? 'border-pink-500' : 'border-transparent dark:border-slate-800 hover:border-pink-200'}`}>
                                            <p className="text-xs font-bold dark:text-white truncate">{entry.memberName || 'Unnamed'}</p>
                                            <p className="text-[12px] text-slate-500 dark:text-slate-400 truncate mt-0.5">{entry.matter || '—'}</p>
                                            <div className="flex items-center justify-between mt-1.5">
                                                <span className="text-[12px] font-mono text-slate-500 dark:text-slate-400">{entry.dateDisclosed ? formatDateNZ(entry.dateDisclosed) : 'No date'}</span>
                                                {entry.breachOccurred && (
                                                    <span className={`text-[12px] font-bold px-1.5 py-0.5 rounded ${entry.breachOccurred === 'YES' ? 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400' : 'bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400'}`}>{entry.breachOccurred}</span>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                                <div className="flex gap-2">
                                    <button onClick={downloadConflictRegisterWord} className="flex-1 flex items-center justify-center gap-2 px-3 py-3 bg-slate-700 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 text-white rounded-xl text-xs font-bold transition-colors shadow-sm">
                                        <Download size={14} /> Word
                                    </button>
                                    <button onClick={downloadConflictRegisterPdf} className="flex-1 flex items-center justify-center gap-2 px-3 py-3 bg-pink-600 hover:bg-pink-700 text-white rounded-xl text-xs font-bold transition-colors shadow-sm">
                                        <Download size={14} /> PDF
                                    </button>
                                </div>
                            </div>
                        </div>
                        </div>
                    )}

                    {activeTab === 'disclosure' && (
                        <div className="max-w-5xl mx-auto space-y-4 animate-in fade-in slide-in-from-bottom-4 duration-300 pb-20">

                            {/* Generation Readiness */}
                            <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl shadow-sm border dark:border-slate-800">
                                <h4 className="text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-3 flex items-center gap-2">
                                    <CheckCircle2 size={14} className="text-pink-600 dark:text-pink-400" /> Generation Readiness
                                </h4>
                                <div className="flex flex-wrap gap-3">
                                    {[
                                        { label: 'Operating Fund Balance', ready: !MISSING.operating(form) },
                                        { label: 'Reserve Fund Balance', ready: !MISSING.reserve(form) },
                                        { label: 'LTMP Date', ready: !MISSING.ltmp(form) },
                                        ...(isSociety ? [] : [{ label: 'Water Option', ready: !MISSING.water(form) && !MISSING.waterAgent(form, contractors) }]),
                                    ].map(item => (
                                        <div key={item.label} className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold ${item.ready ? 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400' : 'bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400'}`}>
                                            {item.ready ? <CheckCircle2 size={12} /> : <AlertCircle size={12} />}
                                            {item.label}
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Financial Balances */}
                            <FoldSection title="Financial Balances" icon={<DollarSign size={18} />} description="Used in the S146. Update them from each year's financial statements."
                                warning={balancesWarning}
                                missing={isSociety ? undefined : [MISSING.operating(form) && 'operating fund balance', MISSING.reserve(form) && 'reserve fund balance'].filter((x): x is string => !!x)} defaultOpen={!isSociety && (MISSING.operating(form) || MISSING.reserve(form) || !!balancesWarning)}
                                action={<>
                                    {!balanceEditing && (
                                        <button onClick={() => setBalanceEditing(true)} className="flex items-center gap-1.5 text-[12px] font-bold text-pink-600 dark:text-pink-400 hover:text-pink-700 transition-colors">
                                            <Pencil size={12} /> Edit
                                        </button>
                                    )}
                                    {balanceEditing && (
                                        <button onClick={() => setBalanceEditing(false)} className="flex items-center gap-1.5 text-[12px] font-bold text-slate-500 dark:text-slate-400 hover:text-slate-700 transition-colors">
                                            <Check size={12} /> Done
                                        </button>
                                    )}
                                </>}>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <div>
                                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Operating Fund Balance</label>
                                        {balanceEditing ? (
                                            <input type="text" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500" value={form.operatingFundBalance || ''} onChange={e => setForm(f => ({ ...f, operatingFundBalance: e.target.value }))} placeholder="e.g. $12,345.67" />
                                        ) : (
                                            <p className="text-sm font-medium text-slate-700 dark:text-slate-200 px-1 py-1">{form.operatingFundBalance || '—'}</p>
                                        )}
                                    </div>
                                    <div>
                                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Reserve Fund Balance</label>
                                        {balanceEditing ? (
                                            <input type="text" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500" value={form.reserveFundBalance || ''} onChange={e => setForm(f => ({ ...f, reserveFundBalance: e.target.value }))} placeholder="e.g. $45,678.90" />
                                        ) : (
                                            <p className="text-sm font-medium text-slate-700 dark:text-slate-200 px-1 py-1">{form.reserveFundBalance || '—'}</p>
                                        )}
                                    </div>
                                    <div>
                                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Balances As At</label>
                                        {balanceEditing ? (
                                            <input type="date" aria-label="Balances as at" max={localToday()} className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500" value={form.fundBalancesAsAt || ''} onChange={e => setForm(f => ({ ...f, fundBalancesAsAt: e.target.value }))} />
                                        ) : (
                                            <p className="text-sm font-medium text-slate-700 dark:text-slate-200 px-1 py-1">{form.fundBalancesAsAt ? formatDateNZ(form.fundBalancesAsAt) : 'Not recorded'}</p>
                                        )}
                                    </div>
                                </div>
                                <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-4">{updatedText(form.fundBalancesUpdated)}</p>
                            </FoldSection>

                            {/* AIG Association Liability */}
                            <FoldSection title="AIG Association Liability" icon={<Briefcase size={18} />} description="Used to pre-fill the AIG Association Liability proposal form."
                                action={<>
                                    {!aigEditing && (
                                        <button onClick={() => setAigEditing(true)} className="flex items-center gap-1.5 text-[12px] font-bold text-pink-600 dark:text-pink-400 hover:text-pink-700 transition-colors">
                                            <Pencil size={12} /> Edit
                                        </button>
                                    )}
                                    {aigEditing && (
                                        <button onClick={() => setAigEditing(false)} className="flex items-center gap-1.5 text-[12px] font-bold text-slate-500 dark:text-slate-400 hover:text-slate-700 transition-colors">
                                            <Check size={12} /> Done
                                        </button>
                                    )}
                                </>}>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <div>
                                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Approved Budget</label>
                                        {aigEditing ? (
                                            <input type="text" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500" value={form.approvedBudget || ''} onChange={e => setForm(f => ({ ...f, approvedBudget: e.target.value }))} placeholder="e.g. $120,000" />
                                        ) : (
                                            <p className="text-sm font-medium text-slate-700 dark:text-slate-200 px-1 py-1">{form.approvedBudget || '—'}</p>
                                        )}
                                    </div>
                                    <div>
                                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Number of Committee Members</label>
                                        {aigEditing ? (
                                            <input type="number" min={0} className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500" value={form.numberOfCommitteeMembers ?? ''} onChange={e => setForm(f => ({ ...f, numberOfCommitteeMembers: parseInt(e.target.value) || 0 }))} placeholder="e.g. 5" />
                                        ) : (
                                            <p className="text-sm font-medium text-slate-700 dark:text-slate-200 px-1 py-1">{form.numberOfCommitteeMembers ?? '—'}</p>
                                        )}
                                    </div>
                                </div>
                            </FoldSection>

                            {/* Long Term Maintenance Plan */}
                            <FoldSection title="Long Term Maintenance Plan" icon={<ClipboardCheck size={18} />} description="LTMP dates used in disclosure documents. Next review is auto-calculated."
                                warning={ltmpWarning}
                                missing={isSociety ? undefined : MISSING.ltmp(form) ? ['last renewal date'] : []} defaultOpen={!!ltmpWarning || (!isSociety && MISSING.ltmp(form))}
                                action={<>
                                    {!ltmpEditing && (
                                        <button onClick={() => setLtmpEditing(true)} className="flex items-center gap-1.5 text-[12px] font-bold text-pink-600 dark:text-pink-400 hover:text-pink-700 transition-colors">
                                            <Pencil size={12} /> Edit
                                        </button>
                                    )}
                                    {ltmpEditing && (
                                        <button onClick={() => setLtmpEditing(false)} className="flex items-center gap-1.5 text-[12px] font-bold text-slate-500 dark:text-slate-400 hover:text-slate-700 transition-colors">
                                            <Check size={12} /> Done
                                        </button>
                                    )}
                                </>}>
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                                    <div>
                                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Last Renewal Date</label>
                                        {ltmpEditing ? (
                                            <input type="date" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500" value={form.ltmpLastRenewalDate || ''} onChange={e => setForm(f => ({ ...f, ltmpLastRenewalDate: e.target.value }))} />
                                        ) : (
                                            <p className="text-sm font-medium text-slate-700 dark:text-slate-200 px-1 py-1">{form.ltmpLastRenewalDate ? new Date(form.ltmpLastRenewalDate).toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' }) : '—'}</p>
                                        )}
                                    </div>
                                    <div>
                                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Prepared By</label>
                                        {ltmpEditing ? (
                                            <select className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500" value={form.ltmpCompletedBy || ''} onChange={e => setForm(f => ({ ...f, ltmpCompletedBy: e.target.value }))}>
                                                <option value="">— Select consultant —</option>
                                                {contractors.filter(c => c.category === 'Consultant').map(c => (
                                                    <option key={c.id} value={c.name}>{c.name}</option>
                                                ))}
                                            </select>
                                        ) : (
                                            <p className="text-sm font-medium text-slate-700 dark:text-slate-200 px-1 py-1">{form.ltmpCompletedBy || '—'}</p>
                                        )}
                                    </div>
                                    <div>
                                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Next Review Date <span className="text-pink-600 dark:text-pink-400 normal-case font-normal">(auto)</span></label>
                                        <p className="text-sm font-medium text-slate-700 dark:text-slate-200 px-1 py-1">
                                            {form.ltmpLastRenewalDate ? (() => {
                                                const d = parseDate(form.ltmpLastRenewalDate);
                                                if (!d) return form.ltmpLastRenewalDate;
                                                d.setFullYear(d.getFullYear() + 3);
                                                return d.toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' });
                                            })() : '—'}
                                        </p>
                                    </div>
                                </div>
                            </FoldSection>

                            {/* Water Rate */}
                            <FoldSection title="Water Rate" icon={<Droplets size={18} />} description="How water is charged for this complex. Used in the S146 and S147 disclosures."
                                missing={isSociety ? undefined : [MISSING.water(form) && 'water option', MISSING.waterAgent(form, contractors) && 'utility agent'].filter((x): x is string => !!x)} defaultOpen={!isSociety && (MISSING.water(form) || MISSING.waterAgent(form, contractors))}>
                                <select
                                    className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-pink-500"
                                    value={form.waterRateDescription || ''}
                                    onChange={e => setForm(f => ({ ...f, waterRateDescription: e.target.value, waterRateContractorId: '' }))}
                                >
                                    <option value="">— Not set —</option>
                                    {(() => {
                                        const opts = systemSettings.waterRateOptions ?? ['Water rate not included in levy — unit has its own meter'];
                                        const current = form.waterRateDescription;
                                        return (current && !opts.includes(current) ? [current, ...opts] : opts).filter(Boolean).map((opt, i) => (
                                            <option key={i} value={opt}>{opt}</option>
                                        ));
                                    })()}
                                </select>
                                {!form.waterRateDescription && (
                                    <p className="mt-2 text-xs text-amber-700 dark:text-amber-400 flex items-center gap-1.5"><AlertCircle size={12} /> Not set. An S147 can't be downloaded for this complex until an option is chosen and saved.</p>
                                )}
                                {isWaterOnCharged(form.waterRateDescription) && (
                                    <div className="mt-4 max-w-xs">
                                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Last Water Reading Date</label>
                                        <input
                                            type="date"
                                            max={localToday()}
                                            className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-pink-500"
                                            value={form.waterLastReadingDate || ''}
                                            onChange={e => setForm(f => ({ ...f, waterLastReadingDate: e.target.value }))}
                                        />
                                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Update after each reading. The S147 fills this date in for you.</p>
                                    </div>
                                )}
                                {(['third party', 'utility agent'].some(kw => (form.waterRateDescription || '').toLowerCase().includes(kw))) && (
                                    <div className="mt-3 space-y-2">
                                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Utility Agent</label>
                                        <select
                                            className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-pink-500"
                                            value={form.waterRateContractorId || ''}
                                            onChange={e => setForm(f => ({ ...f, waterRateContractorId: e.target.value }))}
                                        >
                                            <option value="">— Select utility agent —</option>
                                            {contractors.filter(c => c.category === 'Utility').map(c => (
                                                <option key={c.id} value={c.id}>{c.name}</option>
                                            ))}
                                        </select>
                                        {form.waterRateContractorId && (() => {
                                            const agent = contractors.find(c => c.id === form.waterRateContractorId);
                                            return agent ? (
                                                <div className="text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800 rounded-lg px-3 py-2 space-y-0.5">
                                                    {agent.phone && <div>Phone: {agent.phone}</div>}
                                                    {agent.email && <div>Email: {agent.email}</div>}
                                                </div>
                                            ) : null;
                                        })()}
                                    </div>
                                )}
                            </FoldSection>

                            {/* Statutory Disclosure Settings */}
                            <FoldSection title="Statutory Disclosure Settings" icon={<FileSignature size={18} />} description={`Configure property-wide legal status for automated disclosure statements. ${statutoryYes.length ? `${statutoryYes.length} set to Yes.` : 'All set to No.'}`}
                                warning={statutoryBlank ? `${statutoryBlank} set to Yes with no details` : undefined} defaultOpen={statutoryBlank > 0}>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-12 gap-y-10">
                                    {/* Weathertightness Section */}
                                    <div className="space-y-6">
                                        <h4 className="text-[12px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-2">
                                            <Activity size={14} className="text-pink-600 dark:text-pink-400" /> Weathertightness Status
                                        </h4>
                                        <div className="space-y-6">
                                            {[
                                                { field: 'weathertightnessClaimMade', detailField: 'weathertightnessClaimDetails', label: 'Claim made under UTA 2006' },
                                                { field: 'weathertightnessRemediatedWithoutClaim', detailField: 'weathertightnessRemediatedDetails', label: 'Remediated without claim/proceedings' },
                                                { field: 'weathertightnessNotRemediated', detailField: 'weathertightnessNotRemediatedDetails', label: 'Known issues - NOT remediated' }
                                            ].map(item => (
                                                <div key={item.field} className="space-y-2">
                                                    <div className="flex items-center justify-between p-3 rounded-2xl border dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 hover:bg-white dark:hover:bg-slate-900 transition-all cursor-pointer group" onClick={() => toggleStatutoryField(item.field as any)}>
                                                        <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{item.label}</span>
                                                        <div className={`w-12 h-6 rounded-full p-1 transition-colors ${form[item.field as keyof BodyCorporate] ? 'bg-pink-600' : 'bg-slate-300 dark:bg-slate-700'}`}>
                                                            <div className={`w-4 h-4 bg-white rounded-full transition-transform ${form[item.field as keyof BodyCorporate] ? 'translate-x-6' : 'translate-x-0'}`}></div>
                                                        </div>
                                                    </div>
                                                    {form[item.field as keyof BodyCorporate] && (
                                                        <div className="animate-in slide-in-from-top-2 duration-200">
                                                            <textarea
                                                                placeholder={`Provide details for: ${item.label}...`}
                                                                className="w-full p-3 text-xs border-2 border-pink-100 dark:border-pink-900/30 rounded-xl focus:ring-2 focus:ring-pink-500 outline-none dark:bg-slate-800 dark:text-white min-h-[80px]"
                                                                value={(form[item.detailField as keyof BodyCorporate] as string) || ''}
                                                                onChange={(e) => handleDetailChange(item.detailField as any, e.target.value)}
                                                            />
                                                        </div>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    </div>

                                    {/* Other Defects Section */}
                                    <div className="space-y-6">
                                        <h4 className="text-[12px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-2">
                                            <AlertOctagon size={14} className="text-amber-700 dark:text-amber-400" /> Defects & Legal
                                        </h4>
                                        <div className="space-y-6">
                                            {[
                                                { field: 'earthquakeProneIssues', detailField: 'earthquakeProneDetails', label: 'Earthquake-prone issues' },
                                                { field: 'anyOtherSignificantDefects', detailField: 'anyOtherSignificantDefectsDetails', label: 'Other significant land/building defects' },
                                                { field: 'involvedInProceedings', detailField: 'proceedingsInCourt', label: 'Involved in active court/tribunal proceedings' },
                                                { field: 'proceedingsPendingAgainst', label: 'Proceedings pending against the body corporate in any court or tribunal' },
                                                { field: 'proceedingsInitiatedBy', label: 'Proceedings initiated by the body corporate pending in any court or tribunal' },
                                                { field: 'proceedingsIntendedToInitiate', label: 'Proceedings intended to be initiated by the body corporate in any court or tribunal' },
                                                { field: 'writtenClaimByBC', label: 'Written claim by the body corporate against a third party yet to be resolved' },
                                            ].map(item => (
                                                <div key={item.field} className="space-y-2">
                                                    <div className="flex items-center justify-between p-3 rounded-2xl border dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 hover:bg-white dark:hover:bg-slate-900 transition-all cursor-pointer group" onClick={() => toggleStatutoryField(item.field as any)}>
                                                        <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{item.label}</span>
                                                        <div className={`w-12 h-6 rounded-full p-1 transition-colors ${form[item.field as keyof BodyCorporate] ? 'bg-pink-600' : 'bg-slate-300 dark:bg-slate-700'}`}>
                                                            <div className={`w-4 h-4 bg-white rounded-full transition-transform ${form[item.field as keyof BodyCorporate] ? 'translate-x-6' : 'translate-x-0'}`}></div>
                                                        </div>
                                                    </div>
                                                    {'detailField' in item && item.detailField && form[item.field as keyof BodyCorporate] && (
                                                        <div className="animate-in slide-in-from-top-2 duration-200">
                                                            <textarea
                                                                placeholder={`Provide details for: ${item.label}...`}
                                                                className="w-full p-3 text-xs border-2 border-pink-100 dark:border-pink-900/30 rounded-xl focus:ring-2 focus:ring-pink-500 outline-none dark:bg-slate-800 dark:text-white min-h-[80px]"
                                                                value={(form[item.detailField as keyof BodyCorporate] as string) || ''}
                                                                onChange={(e) => handleDetailChange(item.detailField as any, e.target.value)}
                                                            />
                                                        </div>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                </div>

                                <div className="mt-12 p-4 bg-slate-100 dark:bg-slate-800/50 rounded-2xl text-[12px] text-slate-600 dark:text-slate-400 italic leading-relaxed flex gap-3">
                                    <Info size={16} className="text-blue-600 dark:text-blue-400 flex-shrink-0" />
                                    <span>These settings provide the default "Yes/No" values for your PCDS/Disclosure packages. Details entered here will be appended to the "Yes" response in generated documents.</span>
                                </div>
                            </FoldSection>

                            {/* Cover Letter Template */}
                            <FoldSection title="Cover Letter Template" icon={<FileSignature size={18} />} description="Choose which closing paragraph appears in the generated S146 cover letter.">
                                <div
                                    className="flex items-center justify-between p-3 rounded-2xl border dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 hover:bg-white dark:hover:bg-slate-900 transition-all cursor-pointer mb-4"
                                    onClick={() => setForm(f => ({ ...f, remedialWorkDone: !f.remedialWorkDone }))}
                                >
                                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Include remediation paragraph</span>
                                    <div className={`w-12 h-6 rounded-full p-1 transition-colors ${form.remedialWorkDone ? 'bg-pink-600' : 'bg-slate-300 dark:bg-slate-700'}`}>
                                        <div className={`w-4 h-4 bg-white rounded-full transition-transform ${form.remedialWorkDone ? 'translate-x-6' : 'translate-x-0'}`}></div>
                                    </div>
                                </div>
                                <div className="p-4 bg-slate-50 dark:bg-slate-800 rounded-xl border dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 leading-relaxed italic">
                                    {form.remedialWorkDone
                                        ? (systemSettings.disclosureRemediationParagraph || 'Remediation paragraph not configured. Set it in Admin Panel → Compliance/Settings.')
                                        : (systemSettings.disclosureStandardParagraph || 'Standard paragraph not configured. Set it in Admin Panel → Compliance/Settings.')
                                    }
                                </div>
                            </FoldSection>

                            {/* Generation Log */}
                            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-sm border dark:border-slate-800">
                                <h3 className="text-[12px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-2 border-b dark:border-slate-800 pb-3 mb-4">
                                    <FileSignature size={14} className="text-pink-600 dark:text-pink-400" /> Generation Log
                                </h3>
                                {(form.disclosureLog || []).length === 0 ? (
                                    <p className="text-xs text-slate-500 dark:text-slate-400 italic text-center py-4">No documents generated yet.</p>
                                ) : (
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-xs border-collapse">
                                            <thead>
                                                <tr className="border-b dark:border-slate-800">
                                                    <th className="px-3 py-2 text-left text-[12px] font-bold text-slate-500 dark:text-slate-400 whitespace-nowrap">Date</th>
                                                    <th className="px-3 py-2 text-left text-[12px] font-bold text-slate-500 dark:text-slate-400 whitespace-nowrap">Document</th>
                                                    <th className="px-3 py-2 text-left text-[12px] font-bold text-slate-500 dark:text-slate-400 whitespace-nowrap">Unit</th>
                                                    <th className="px-3 py-2 text-left text-[12px] font-bold text-slate-500 dark:text-slate-400">Generated By</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {[...(form.disclosureLog || [])].reverse().map((entry, idx) => (
                                                    <tr key={idx} className="border-b dark:border-slate-800 last:border-0 hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                                        <td className="px-3 py-2 text-slate-600 dark:text-slate-300 whitespace-nowrap tabular-nums">{new Date(entry.date).toLocaleDateString('en-NZ')}</td>
                                                        <td className="px-3 py-2"><span className="inline-block px-2 py-0.5 rounded-full text-[12px] font-bold bg-pink-50 dark:bg-pink-900/20 text-pink-700 dark:text-pink-400">{entry.docType.toUpperCase()}</span></td>
                                                        <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{entry.unit || '—'}</td>
                                                        <td className="px-3 py-2 text-slate-500 dark:text-slate-400">{entry.generatedBy || '—'}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {activeTab === 'logs' && (
                        <div className="bg-white dark:bg-slate-900 rounded-xl border dark:border-slate-800 shadow-sm divide-y dark:divide-slate-800 transition-colors">
                             {relevantComments.length === 0 ? <div className="p-12 text-center text-slate-500 dark:text-slate-400 italic">No historical logs found.</div> : relevantComments.map(c => (
                                 <div key={c.id} className="p-4"><div className="flex justify-between text-[12px] mb-1 font-bold"><span>{c.userName}</span><span className="text-slate-500 dark:text-slate-400">{new Date(c.timestamp).toLocaleString('en-NZ')}</span></div><p className="text-sm dark:text-slate-300">{c.text}</p></div>
                             ))}
                        </div>
                    )}

                    {/* BWOF Confirmation Overlay */}
                    {bwofRenewalPrompt.show && (
                        <div className="absolute inset-0 z-50 bg-slate-900/80 flex flex-col items-center justify-center p-8 text-center backdrop-blur-sm animate-in fade-in duration-300">
                            <div className="bg-white dark:bg-slate-900 rounded-3xl p-8 w-full max-w-md shadow-2xl border dark:border-slate-800 space-y-6 animate-in zoom-in duration-300">
                                <div className="w-16 h-16 bg-pink-100 dark:bg-pink-900/30 rounded-full flex items-center justify-center text-pink-700 dark:text-pink-400 mx-auto">
                                    <ShieldAlert size={32} />
                                </div>
                                <h3 className="text-xl font-bold dark:text-white">Confirm BWOF Renewal</h3>
                                <p className="text-slate-600 dark:text-slate-400 text-sm leading-relaxed">
                                    {systemSettings.bwofConfirmationMessage || "Please confirm that the BWOF renewal has been processed correctly."}
                                </p>
                                <div className="bg-slate-50 dark:bg-slate-800 p-4 rounded-2xl border dark:border-slate-700 text-left">
                                    <p className="text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">New Expiry Date</p>
                                    <p className="text-sm font-bold text-pink-600 dark:text-pink-400 font-mono">{formatDateNZ(bwofRenewalPrompt.pendingDate)}</p>
                                </div>
                                <div className="flex gap-3 pt-2">
                                    <button onClick={() => setBwofRenewalPrompt({ show: false, pendingDate: '' })} className="flex-1 py-3 text-slate-500 dark:text-slate-400 font-bold text-xs hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors">Cancel</button>
                                    <button onClick={confirmBwofRenewal} className="flex-1 bg-pink-600 hover:bg-pink-700 text-white py-3 rounded-xl font-bold text-xs shadow-lg transition-all flex items-center justify-center gap-2">
                                        <Check size={16} /> Confirm Update
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}
                </div>

                <div className="p-3 sm:p-5 border-t dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap gap-2 justify-between items-center transition-colors flex-shrink-0">
                    {isDirty ? (
                        <div className="text-[12px] font-bold text-amber-700 dark:text-amber-400 flex items-center gap-2"><AlertCircle size={14} /> You have unsaved changes.</div>
                    ) : (
                        <div className="text-[12px] font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-2"><CheckCircle2 size={14} /> No unsaved changes.</div>
                    )}
                    <div className="flex gap-3 ml-auto">
                        <button onClick={isDirty ? () => setShowDiscardConfirm(true) : onClose} className="px-6 py-2.5 text-slate-600 dark:text-slate-300 font-bold text-sm border border-slate-200 dark:border-slate-700 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">Discard</button>
                        <button onClick={handleSaveWithLogs} disabled={saving || !isDirty} className={`px-5 sm:px-8 py-2.5 rounded-xl font-bold text-sm shadow-lg flex items-center gap-2 whitespace-nowrap transition-all ${isDirty ? 'bg-pink-600 hover:bg-pink-700 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 cursor-not-allowed shadow-none'}`}><Save size={18} /> Save Changes</button>
                    </div>
                </div>

                {showDiscardConfirm && (
                    <div className="absolute inset-0 bg-black/50 z-50 flex items-center justify-center rounded-2xl">
                        <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 shadow-2xl max-w-sm mx-4 border dark:border-slate-800">
                            <h3 className="text-base font-bold text-slate-800 dark:text-white mb-2">Discard changes?</h3>
                            <p className="text-sm text-slate-500 dark:text-slate-400 mb-5">You have unsaved changes. Closing now will discard them.</p>
                            <div className="flex gap-3 justify-end">
                                <button onClick={() => setShowDiscardConfirm(false)} className="px-4 py-2 text-sm border dark:border-slate-700 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">Keep editing</button>
                                <button onClick={onClose} className="px-4 py-2 text-sm bg-red-600 hover:bg-red-700 text-white rounded-xl font-bold transition-colors">Discard</button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default ComplexList;
