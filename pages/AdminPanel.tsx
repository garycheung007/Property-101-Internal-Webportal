
import React, { useState, useEffect, useRef } from 'react';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, createUserWithEmailAndPassword, sendPasswordResetEmail } from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { DEFAULT_CONFLICT_REGISTER_TEMPLATE } from '../constants/defaultTemplates';
import { DEFAULT_MEETING_CHECKLIST, DEFAULT_MEETING_DATE_SETTINGS, DEFAULT_POST_MEETING_FIELDS } from '../constants/defaults';
import { db, auth, storage, firebaseConfig } from '../firebase';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { useData } from '../contexts/DataContext';
import { useAuth } from '../contexts/AuthContext';
import { BodyCorporate, User, UserRole, ComplexType, SystemSettings, Contractor, ContractorCategory, InsuranceSettings, WorkflowStepConfig, MeetingChecklistItem, ReminderType, TemplateFileRecord, MeetingDateSettings, InvoicePricingTier, PostMeetingField, Role, Permission } from '../types';
import { PERMISSION_CATEGORIES, PERMISSION_LABELS } from '../constants/permissions';
import {
    Users, Building, Plus, Upload, Search, Settings,
    UserPlus, Archive, Edit2, ArchiveRestore, Save, X, Trash2, Database, ShieldCheck, Terminal,
    LayoutGrid, Loader2, HardHat, ClipboardCheck, PlusCircle, AlertTriangle, FileText,
    Activity, CheckCircle2, MinusCircle, AlertCircle, FileSignature, Droplets, Download, GripVertical, Calendar, DollarSign, Bell, Wrench, Mail, Shield, Lock, KeyRound
} from 'lucide-react';
import { Navigate, useNavigate } from 'react-router-dom';
import FieldHint from '../components/FieldHint';
import { useToast } from '../contexts/ToastContext';
import { parseDate, localToday, daysBetween } from '../utils/dates';
import { useDialog } from '../contexts/DialogContext';

const COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#6366f1', '#ec4899'];

const UserEditModal: React.FC<{ user: User | null; onClose: () => void; onSave: (u: User) => Promise<void>; allUsers: User[] }> = ({ user, onClose, onSave, allUsers }) => {
    const isCreating = !user;
    const { roles, rolesLoaded, managers } = useData();
    const defaultRole = roles.length > 0 ? roles[0].id : 'account_manager';
    const [form, setForm] = useState<Partial<User>>(user || { role: defaultRole });
    const [isSaving, setIsSaving] = useState(false);
    const [password, setPassword] = useState('');
    const [authError, setAuthError] = useState('');
    const [pendingSignatureFile, setPendingSignatureFile] = useState<File | null>(null);
    const [resetSent, setResetSent] = useState(false);
    const [resetError, setResetError] = useState('');
    const [isSendingReset, setIsSendingReset] = useState(false);

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            setPendingSignatureFile(file);
            const reader = new FileReader();
            reader.onloadend = () => setForm({ ...form, signatureUrl: reader.result as string });
            reader.readAsDataURL(file);
        }
    };

    const handleSave = async () => {
        setIsSaving(true);
        setAuthError('');
        try {
            let userId = user?.id || `user_${Date.now()}`;
            if (isCreating) {
                const secondaryApp = initializeApp(firebaseConfig, `secondary_${Date.now()}`);
                try {
                    const cred = await createUserWithEmailAndPassword(getAuth(secondaryApp), form.email!, password);
                    userId = cred.user.uid;
                } catch (err: any) {
                    const msg = err?.code === 'auth/email-already-in-use' ? 'An account with this email already exists.'
                        : err?.code === 'auth/weak-password' ? 'Password must be at least 6 characters.'
                        : err?.code === 'auth/invalid-email' ? 'Invalid email address.'
                        : `Failed to create login account: ${err?.message || 'unknown error'}`;
                    setAuthError(msg);
                    return;
                } finally {
                    await deleteApp(secondaryApp);
                }
            }
            await onSave({ ...form as User, id: userId, signatureUrl: form.signatureUrl });
        } finally {
            setIsSaving(false);
        }
    };

    const handleSendReset = async () => {
        setIsSendingReset(true);
        setResetError('');
        setResetSent(false);
        try {
            await sendPasswordResetEmail(auth, form.email!);
            setResetSent(true);
        } catch (err: any) {
            setResetError(err?.message || 'Failed to send reset email.');
        } finally {
            setIsSendingReset(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
            <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-md shadow-2xl border dark:border-slate-800 flex flex-col overflow-hidden max-h-[90vh]">
                <div className="p-4 border-b dark:border-slate-800 flex justify-between items-center bg-slate-50 dark:bg-slate-950 flex-shrink-0"><h3 className="font-bold text-xs dark:text-white">{user ? 'Edit Staff Profile' : 'New Staff Member'}</h3><button onClick={onClose} aria-label="Close" className="p-1 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-full transition-colors"><X size={18}/></button></div>
                <div className="p-6 space-y-4 overflow-y-auto">
                    <div><label className="text-[12px] font-bold text-slate-500 dark:text-slate-400 block mb-1">Full Name</label><input type="text" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-3 text-sm" value={form.name || ''} onChange={e => setForm({...form, name: e.target.value})} /></div>
                    <div><label className="text-[12px] font-bold text-slate-500 dark:text-slate-400 block mb-1">Job Title</label><input type="text" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-3 text-sm" placeholder="e.g. Portfolio Manager" value={form.title || ''} onChange={e => setForm({...form, title: e.target.value})} /></div>
                    <div><label className="text-[12px] font-bold text-slate-500 dark:text-slate-400 block mb-1">Phone</label><input type="tel" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-3 text-sm" value={form.phone || ''} onChange={e => setForm({...form, phone: e.target.value})} /></div>
                    <div>
                        <label className="text-[12px] font-bold text-slate-500 dark:text-slate-400 block mb-1">Email</label>
                        {isCreating
                            ? <input type="email" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-3 text-sm" value={form.email || ''} onChange={e => setForm({...form, email: e.target.value})} />
                            : <div className="w-full border dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3 text-sm text-slate-500 dark:text-slate-400 cursor-default select-all">{form.email}</div>
                        }
                        {!isCreating && <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-1">Email cannot be changed here — use Firebase Console → Authentication to update login email.</p>}
                    </div>
                    {!isCreating && (
                        <div className="border dark:border-slate-700 rounded-xl p-4 bg-slate-50 dark:bg-slate-800/50">
                            <div className="flex items-center justify-between gap-3">
                                <div className="min-w-0">
                                    <p className="text-[12px] font-bold text-slate-500 dark:text-slate-400">Password Reset</p>
                                    <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">Sends a reset link to <span className="font-medium">{form.email}</span></p>
                                </div>
                                <button type="button" onClick={handleSendReset} disabled={isSendingReset || resetSent} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold border dark:border-slate-600 rounded-lg hover:border-pink-500 hover:text-pink-600 dark:text-slate-300 transition-colors disabled:opacity-50 flex-shrink-0">
                                    {isSendingReset ? <Loader2 size={12} className="animate-spin" /> : <KeyRound size={12} />}
                                    {resetSent ? 'Sent!' : 'Send Reset Email'}
                                </button>
                            </div>
                            {resetError && <p className="text-xs text-red-600 dark:text-red-400 mt-2">{resetError}</p>}
                            {resetSent && <p className="text-xs text-emerald-700 dark:text-emerald-400 mt-2">Reset link sent — check their inbox.</p>}
                        </div>
                    )}
                    <div><label className="text-[12px] font-bold text-slate-500 dark:text-slate-400 block mb-1">Role</label><select className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-3 text-sm bg-white dark:bg-slate-800" value={form.role || defaultRole} onChange={e => setForm({...form, role: e.target.value as any, supportedManagerName: undefined})}>{rolesLoaded ? roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>) : <option value={form.role || ''}>{form.role || 'Loading...'}</option>}</select></div>
                    {rolesLoaded && (() => { const selectedRole = roles.find(r => r.id === form.role); return !selectedRole?.isManager; })() && (
                        <div>
                            <label className="text-[12px] font-bold text-slate-500 dark:text-slate-400 block mb-1">Assigned Manager</label>
                            <select className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-3 text-sm bg-white dark:bg-slate-800" value={form.supportedManagerName || ''} onChange={e => setForm({...form, supportedManagerName: e.target.value || undefined})}>
                                <option value="">— Not assigned —</option>
                                {managers.map(m => <option key={m.id} value={m.name}>{m.name}</option>)}
                            </select>
                            <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-1">Staff will default to this manager's portfolio filter when they log in.</p>
                        </div>
                    )}
                    {rolesLoaded && (() => { const selectedRole = roles.find(r => r.id === form.role); return selectedRole?.isManager; })() && (
                        <div className="flex items-center justify-between py-1">
                            <div>
                                <label className="text-[12px] font-bold text-slate-500 dark:text-slate-400 block">Email Digest</label>
                                <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">Receive daily summary of high-priority alerts</p>
                            </div>
                            <button type="button" onClick={() => setForm({...form, emailDigestEnabled: !form.emailDigestEnabled})} className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors flex-shrink-0 ${form.emailDigestEnabled ? 'bg-pink-600' : 'bg-slate-200 dark:bg-slate-700'}`}>
                                <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${form.emailDigestEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
                            </button>
                        </div>
                    )}
                    {isCreating && (
                        <div>
                            <label className="text-[12px] font-bold text-slate-500 dark:text-slate-400 block mb-1">Password</label>
                            <input type="password" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-3 text-sm" value={password} onChange={e => { setPassword(e.target.value); setAuthError(''); }} placeholder="Minimum 6 characters" />
                            {authError && <p className="mt-1.5 text-xs text-red-600 dark:text-red-400 font-medium">{authError}</p>}
                        </div>
                    )}
                    <div className="pt-2 border-t dark:border-slate-800">
                        <label className="text-[12px] font-bold text-pink-600 dark:text-pink-400 block mb-2">Electronic Signature</label>
                        <div className="flex flex-col gap-3">
                            {form.signatureUrl && (
                                <div className="relative bg-slate-50 dark:bg-slate-950 p-3 rounded-xl border flex justify-center">
                                    <img src={form.signatureUrl} alt="Signature" className="max-h-16 w-auto object-contain" style={{ maxWidth: '200px' }} />
                                    <button type="button" onClick={() => setForm({...form, signatureUrl: undefined})} className="absolute top-2 right-2 p-1 bg-white dark:bg-slate-800 border dark:border-slate-700 rounded-full hover:text-red-500 transition-colors" title="Remove signature"><X size={12} /></button>
                                </div>
                            )}
                            <label className="flex items-center justify-center gap-2 w-full p-3 border-2 border-dashed rounded-xl cursor-pointer hover:border-pink-500 hover:bg-pink-50 dark:hover:bg-pink-900/10 transition-all"><Upload size={16} className="text-slate-500 dark:text-slate-400" /><span className="text-xs font-bold text-slate-500 dark:text-slate-400">Upload Signature</span><input type="file" className="hidden" accept="image/*" onChange={handleFileChange} /></label>
                        </div>
                    </div>
                    <button onClick={handleSave} disabled={isSaving || !form.name || !form.email || (isCreating && !password)} className="w-full bg-pink-600 hover:bg-pink-700 text-white py-4 rounded-2xl font-bold text-xs shadow-lg flex items-center justify-center gap-2 disabled:opacity-50">{isSaving ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}{user ? 'Update Profile' : 'Create Staff Member'}</button>
                </div>
            </div>
        </div>
    );
};

// ── CSV Import/Export ──────────────────────────────────────────────────────

interface CsvColumnDef { key: keyof BodyCorporate; header: string; type?: 'number' | 'boolean' | 'date'; }
interface CsvChange { field: string; oldValue: string; newValue: string; }
interface CsvPreviewRow { id: string; bcNumber: string; name: string; changes: CsvChange[]; updates: Partial<BodyCorporate>; }
interface CsvNewRow { tempId: string; bcNumber: string; name: string; address: string; newData: Partial<BodyCorporate>; }
interface CsvDuplicateWarning { rowNum: number; csvName: string; csvBcNumber: string; matchField: string; matchedName: string; matchedBcNumber: string; }

const CSV_COLUMNS: CsvColumnDef[] = [
    { key: 'bcNumber',                   header: 'BC Number' },
    { key: 'name',                       header: 'Name' },
    { key: 'address',                    header: 'Address' },
    { key: 'units',                      header: 'Units',                        type: 'number' },
    { key: 'type',                       header: 'Type' },
    { key: 'managerName',                header: 'Manager Name' },
    { key: 'managementFee',              header: 'Management Fee',               type: 'number' },
    { key: 'managementStartDate',        header: 'Management Start Date',        type: 'date' },
    { key: 'onboardingType',             header: 'Onboarding Type' },
    { key: 'financialYearStart',         header: 'FY Start' },
    { key: 'financialYearEnd',           header: 'FY End' },
    { key: 'isGstRegistered',            header: 'GST Registered',               type: 'boolean' },
    { key: 'insuranceExpiry',            header: 'Insurance Expiry',             type: 'date' },
    { key: 'insuranceBroker',            header: 'Insurance Broker' },
    { key: 'insuranceUnderwriter',       header: 'Insurance Underwriter' },
    { key: 'lastInsuranceValuationDate', header: 'Last Valuation Date',          type: 'date' },
    { key: 'insuranceValuer',             header: 'Last Valuer' },
    { key: 'hasBwof',                    header: 'Has BWOF',                     type: 'boolean' },
    { key: 'bwofExpiry',                 header: 'BWOF Expiry',                  type: 'date' },
    { key: 'bwofLastCompletionDate',     header: 'BWOF Last Completion',         type: 'date' },
    { key: 'bwofNextRenewalDate',        header: 'BWOF Next Renewal',            type: 'date' },
    { key: 'complianceCompany',          header: 'BWOF Compliance Company' },
    { key: 'complianceContactEmail',     header: 'BWOF Compliance Email' },
    { key: 'hasLtmp',                    header: 'Has LTMP',                     type: 'boolean' },
    { key: 'ltmpCompletedDate',          header: 'LTMP Completed Date',          type: 'date' },
    { key: 'ltmpLastRenewalDate',        header: 'LTMP Last Renewal',            type: 'date' },
    { key: 'ltmpNextRenewalDate',        header: 'LTMP Next Renewal',            type: 'date' },
    { key: 'hasHsReport',               header: 'Has H&S Report',               type: 'boolean' },
    { key: 'hsReportDate',              header: 'H&S Report Date',              type: 'date' },
    { key: 'hasBuildingManager',         header: 'Has Building Manager',         type: 'boolean' },
    { key: 'buildingManagerCompany',     header: 'BM Company' },
    { key: 'buildingManagerName',        header: 'BM Name' },
    { key: 'buildingManagerPhone',       header: 'BM Phone' },
    { key: 'buildingManagerEmail',       header: 'BM Email' },
    { key: 'bcAccountName',              header: 'BC Account Name' },
    { key: 'bcAccountNumber',            header: 'BC Account Number' },
    { key: 'levyInstalments',            header: 'Levy Instalments Per Year' },
    { key: 'levyDueDates',              header: 'Levy Due Dates' },
    { key: 'waterRateDescription',       header: 'Water Rate Description' },
    { key: 'operatingFundBalance',       header: 'Operating Fund Balance' },
    { key: 'reserveFundBalance',         header: 'Reserve Fund Balance' },
    { key: 'fundBalancesAsAt',           header: 'Fund Balances As At',          type: 'date' },
    { key: 'numberOfCommitteeMeetings',  header: 'Committee Meetings Per Year',  type: 'number' },
    { key: 'notes',                      header: 'Notes' },
];

const parseCsvLine = (line: string): string[] => {
    const result: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
            if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
            else inQuotes = !inQuotes;
        } else if (ch === ',' && !inQuotes) { result.push(current); current = ''; }
        else current += ch;
    }
    result.push(current);
    return result;
};

const escapeCsvValue = (val: string): string => {
    if (val.includes(',') || val.includes('"') || val.includes('\n')) return `"${val.replace(/"/g, '""')}"`;
    return val;
};

const formatDateForCsv = (dateStr: string): string => {
    const parts = dateStr.split('-');
    if (parts.length === 3 && parts[0].length === 4) return `${parts[2]}/${parts[1]}/${parts[0]}`;
    return dateStr;
};

const parseDateFromCsv = (val: string): string => {
    const parts = val.split('/');
    if (parts.length === 3 && parts[2].length === 4) return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
    return val;
};

const formatValueForCsv = (value: any, type?: string): string => {
    if (value === undefined || value === null || value === '') return '';
    if (type === 'boolean') return value ? 'Yes' : 'No';
    if (type === 'date') return formatDateForCsv(String(value));
    return String(value);
};

const parseValueFromCsv = (val: string, type?: string): any => {
    if (type === 'boolean') return val.toLowerCase() === 'yes' || val.toLowerCase() === 'true';
    if (type === 'date') return parseDateFromCsv(val);
    if (type === 'number') { const n = Number(val); return isNaN(n) ? val : n; }
    return val;
};

// ──────────────────────────────────────────────────────────────────────────────

const InsuranceExpiryRow: React.FC<{ bc: BodyCorporate; onSave: (bc: BodyCorporate, changes: Partial<BodyCorporate>) => Promise<void> }> = ({ bc, onSave }) => {
    const [value, setValue] = useState(bc.insuranceExpiry || '');
    const [isSaving, setIsSaving] = useState(false);
    const [saved, setSaved] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);

    useEffect(() => { setValue(bc.insuranceExpiry || ''); }, [bc.insuranceExpiry]);

    const isDirty = value !== (bc.insuranceExpiry || '');

    const handleSave = async () => {
        setIsSaving(true);
        setSaveError(null);
        try {
            await onSave(bc, { insuranceExpiry: value, insuranceWorkflowProgress: {}, insuranceCycleComplete: false });
            setSaved(true);
            setTimeout(() => setSaved(false), 2000);
        } catch (err: any) {
            setSaveError(err?.message || 'Save failed — check your connection and try again.');
        } finally {
            setIsSaving(false);
        }
    };

    const expiry = parseDate(value);
    const daysLeft = expiry ? daysBetween(new Date(), expiry) : null;
    const isExpired = daysLeft !== null && daysLeft < 0;
    const isSoon = daysLeft !== null && !isExpired && daysLeft <= 60;

    return (
        <div className="px-6 py-3 hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
            <div className="flex items-center gap-4">
                <div className="w-24 font-mono text-xs text-slate-500 dark:text-slate-400 shrink-0">{bc.bcNumber}</div>
                <div className="flex-1 text-sm font-medium text-slate-800 dark:text-white truncate min-w-0">{bc.name}</div>
                <div className="flex items-center gap-2 shrink-0">
                    {!isDirty && value && (
                        <span className={`text-[12px] font-bold px-2 py-0.5 rounded-full ${
                            isExpired ? 'bg-red-100 text-red-700 dark:bg-red-950/30 dark:text-red-400' :
                            isSoon ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/30 dark:text-amber-400' :
                            'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-400'
                        }`}>
                            {isExpired ? 'Expired' : isSoon ? 'Expiring soon' : 'Active'}
                        </span>
                    )}
                    <input
                        type="date"
                        className="border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg px-3 py-1.5 text-sm focus:ring-2 focus:ring-pink-500 outline-none transition-all"
                        value={value}
                        onChange={e => { setValue(e.target.value); setSaveError(null); }}
                    />
                    {isDirty && (
                        <button
                            onClick={handleSave}
                            disabled={isSaving}
                            className="px-3 py-1.5 bg-pink-600 hover:bg-pink-700 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 transition-colors disabled:opacity-50"
                        >
                            {isSaving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                            {isSaving ? 'Saving…' : 'Save'}
                        </button>
                    )}
                    {saved && !isDirty && (
                        <span className="text-emerald-700 dark:text-emerald-400 text-xs font-bold flex items-center gap-1">
                            <CheckCircle2 size={12} /> Saved
                        </span>
                    )}
                </div>
            </div>
            {saveError && (
                <p className="mt-1.5 ml-28 text-[12px] text-red-600 dark:text-red-400 font-medium">{saveError}</p>
            )}
        </div>
    );
};

const POST_MEETING_FIELD_OPTIONS: Array<{ fieldKey: string; label: string }> = [
    { fieldKey: 'levyInstalments',           label: 'No. of Levy Instalments' },
    { fieldKey: 'levyDueDates',              label: 'Levy Due Dates' },
    { fieldKey: 'managementFee',             label: 'Management Fee Incl GST' },
    { fieldKey: 'approvedBudget',            label: 'Annual Levy Budget' },
    { fieldKey: 'operatingFundBalance',      label: 'Operating Fund Balance' },
    { fieldKey: 'reserveFundBalance',        label: 'Reserve Fund Balance' },
    { fieldKey: 'lastFinancialStatementBalance', label: 'Financial Statement Balance' },
    { fieldKey: 'bcAccountName',             label: 'BC Account Name' },
    { fieldKey: 'bcAccountNumber',           label: 'BC Account Number' },
    { fieldKey: 'notes',                     label: 'Meeting Notes' },
    { fieldKey: 'numberOfCommitteeMembers',  label: 'No. of Committee Members' },
];

const DEFAULT_EMAIL_TEMPLATES = {
    noticeOfDelegation: {
        subject: 'Notice of Delegation — BC {{BC_NUMBER}} / {{BC_NAME}}',
        body: 'Dear [Recipient],\n\nPlease find attached the Notice of Delegation for Body Corporate {{BC_NUMBER}}, {{BC_NAME}}, situated at {{ADDRESS}}.\n\nThis document delegates authority to the committee to act on behalf of the body corporate for the matters specified. Please review the attached form and arrange for the required signatures before returning a signed copy to our office.\n\nShould you have any questions, please don\'t hesitate to get in touch.\n\nKind regards,\n{{MANAGER_NAME}}\nBody Corporate Manager\nProperty 101 Group',
    },
    aigAssociationLiabilityBc: {
        subject: 'AIG Association Liability Proposal — BC {{BC_NUMBER}} / {{BC_NAME}}',
        body: 'Dear [Broker / AIG Contact],\n\nPlease find attached the completed AIG Association Liability proposal form for Body Corporate {{BC_NUMBER}}, {{BC_NAME}}.\n\nKey details:\n  • Gross Income (Approved Budget): {{APPROVED_BUDGET}}\n  • Number of Committee Members: {{COMMITTEE_MEMBERS}}\n  • Activities: Body Corporate\n\nPlease process this renewal at your earliest convenience and confirm receipt. If any additional information is required, feel free to contact me directly.\n\nKind regards,\n{{MANAGER_NAME}}\nBody Corporate Manager\nProperty 101 Group',
    },
    aigAssociationLiabilityIsoc: {
        subject: 'AIG Association Liability Proposal — ISOC {{BC_NUMBER}} / {{BC_NAME}}',
        body: 'Dear [Broker / AIG Contact],\n\nPlease find attached the completed AIG Association Liability proposal form for Incorporated Society {{BC_NUMBER}}, {{BC_NAME}}.\n\nKey details:\n  • Gross Income (Approved Budget): {{APPROVED_BUDGET}}\n  • Number of Committee Members: {{COMMITTEE_MEMBERS}}\n  • Activities: Incorporated Society\n\nPlease process this renewal at your earliest convenience and confirm receipt. If any additional information is required, feel free to contact me directly.\n\nKind regards,\n{{MANAGER_NAME}}\nBody Corporate Manager\nProperty 101 Group',
    },
    meetingNotice: {
        subject: '{{MEETING_TYPE}} Notice — BC {{BC_NUMBER}} / {{BC_NAME}}',
        body: 'Dear Owner,\n\nWe are pleased to advise that the {{MEETING_TYPE}} for Body Corporate {{BC_NUMBER}}, {{BC_NAME}}, has been scheduled as follows:\n\n  Date:   {{MEETING_DAY}}, {{MEETING_DATE}}\n  Time:   {{MEETING_TIME}}\n  Venue:  {{VENUE}}\n\nNominations for the committee must be received no later than {{NOI_RESPONSE_DUE_DATE}}.\n\nFurther documentation including the Notice of Intention, agenda, and financial reports will be sent to you in due course. If you are unable to attend in person, a proxy form will be included with the meeting pack.\n\nPlease do not hesitate to contact our office if you have any questions.\n\nKind regards,\n{{MANAGER_NAME}}\nBody Corporate Manager\nProperty 101 Group',
    },
};

const AdminPanel: React.FC = () => {
    const navigate = useNavigate();
    const { user: currentUser, hasPermission } = useAuth();
    const {
        complexes, managers, users, contractors, systemSettings, loading: dataLoading,
        roles, rolesLoaded, addRole, updateRole, deleteRole, seedDefaultRoles,
        addUser, updateUser, deleteUser, updateSystemSettings, initializeDummyData, toggleArchiveComplex, patchComplex,
        restoreData, bulkUpdateComplexes, addComplexes,
        pricingTiers, updateInvoicePricingTiers,
    } = useData();

    const { showToast } = useToast();
    const { confirm } = useDialog();
    const [activeTab, setActiveTab] = useState<'properties' | 'contractors' | 'users' | 'roles' | 'settings' | 'meetings' | 'templates' | 'diagnostics' | 'data'>('properties');
    const [templateSubTab, setTemplateSubTab] = useState<'bc' | 'isoc' | 'disclosure' | 'conflict' | 'invoicePricing' | 'emailTemplates'>('bc');
    const [searchTerm, setSearchTerm] = useState('');
    const [editingUser, setEditingUser] = useState<User | null>(null);
    const [isUserModalOpen, setIsUserModalOpen] = useState(false);
    const [deletingUser, setDeletingUser] = useState<User | null>(null);

    // Roles tab state
    const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null);
    const [localRolePerms, setLocalRolePerms] = useState<Set<Permission>>(new Set());
    const [localRoleIsManager, setLocalRoleIsManager] = useState(false);
    const [isNewRole, setIsNewRole] = useState(false);
    const [newRoleNameInput, setNewRoleNameInput] = useState('');
    const [roleSaving, setRoleSaving] = useState(false);

    const [bwofMessage, setBwofMessage] = useState(systemSettings.bwofConfirmationMessage || '');
    const [localEmailDigestEnabled, setLocalEmailDigestEnabled] = useState(systemSettings.emailDigestEnabled ?? false);
    const [localHeaderImageUrl, setLocalHeaderImageUrl] = useState(systemSettings.headerImageUrl || '');
    const [localFooterImageUrl, setLocalFooterImageUrl] = useState(systemSettings.footerImageUrl || '');
    const [localParagraphSpacing, setLocalParagraphSpacing] = useState<number>(systemSettings.paragraphSpacing ?? 1);
    const [isUploadingHeader, setIsUploadingHeader] = useState(false);
    const [isUploadingFooter, setIsUploadingFooter] = useState(false);
    const headerFileRef = useRef<HTMLInputElement>(null);
    const footerFileRef = useRef<HTMLInputElement>(null);

    const handleImageUpload = async (file: File, slot: 'header' | 'footer') => {
        const setter = slot === 'header' ? setLocalHeaderImageUrl : setLocalFooterImageUrl;
        const setUploading = slot === 'header' ? setIsUploadingHeader : setIsUploadingFooter;
        setUploading(true);
        try {
            const storageRef = ref(storage, `doc-images/${slot}/${Date.now()}_${file.name}`);
            await uploadBytes(storageRef, file);
            const url = await getDownloadURL(storageRef);
            setter(url);
            showToast(`${slot === 'header' ? 'Header' : 'Footer'} image uploaded. Click Save to apply.`, 'success');
        } catch {
            showToast('Upload failed. Check Firebase Storage permissions.', 'error');
        } finally {
            setUploading(false);
        }
    };

    // Local configuration states for granular tabs
    const [localInsurance, setLocalInsurance] = useState<InsuranceSettings>(systemSettings.insuranceSettings || { valuationValidityYears: 2, workflowSteps: [] });
    const [localCategories, setLocalCategories] = useState<string[]>(systemSettings.contractorCategories || []);
    const emptyStages = { NOI: [] as any[], NOM: [] as any[], PRIOR_TO_MEETING: [] as any[], AFTER_MEETING: [] as any[] };
    const [localChecklists, setLocalChecklists] = useState({
        bc: { ...emptyStages, ...(systemSettings.meetingChecklistTemplates?.bc || DEFAULT_MEETING_CHECKLIST.bc) },
        rs: { ...emptyStages, ...(systemSettings.meetingChecklistTemplates?.rs || DEFAULT_MEETING_CHECKLIST.rs) },
    });
    const [checklistType, setChecklistType] = useState<'bc' | 'rs'>('bc');
    const [checklistDrag, setChecklistDrag] = useState<{ stage: string; fromIdx: number; overIdx: number } | null>(null);
    const [workflowDrag, setWorkflowDrag] = useState<{ fromIdx: number; overIdx: number } | null>(null);
    const [localMeetingDateSettings, setLocalMeetingDateSettings] = useState({
        bc: { ...(systemSettings.meetingDateSettings?.bc || DEFAULT_MEETING_DATE_SETTINGS.bc) },
        rs: { ...(systemSettings.meetingDateSettings?.rs || DEFAULT_MEETING_DATE_SETTINGS.rs) },
    });
    const [localPostMeetingFields, setLocalPostMeetingFields] = useState<PostMeetingField[]>(
        systemSettings.postMeetingFields || DEFAULT_POST_MEETING_FIELDS
    );
    const [newPmfFieldKey, setNewPmfFieldKey] = useState('');
    const [meetingDateTab, setMeetingDateTab] = useState<'bc' | 'rs'>('bc');
    const [localFinancialLeadWeeks, setLocalFinancialLeadWeeks] = useState<number>(systemSettings.financialStatementLeadTimeWeeks ?? 3);
    const [localVenues, setLocalVenues] = useState<string[]>(systemSettings.meetingVenues || []);
    const [newVenueInput, setNewVenueInput] = useState('');
    const [localStandardParagraph, setLocalStandardParagraph] = useState(systemSettings.disclosureStandardParagraph ?? 'You will need to arrange for the statement to be signed before providing it to any interested parties. The responsibility for disclosure rests with the vendor, therefore, please ensure all documents are checked for accuracy prior to signing.');
    const [localRemediationParagraph, setLocalRemediationParagraph] = useState(systemSettings.disclosureRemediationParagraph ?? 'You will need to arrange for the statement to be signed before providing it to any interested parties. The responsibility for disclosure rests with the vendor, therefore, please ensure all documents are checked for accuracy prior to signing. Especially with regard to item (1)(a) & disclosing information on the levies & remedial project as per updates provided to owners by the Body Corporate.');
    const [localWaterRateOptions, setLocalWaterRateOptions] = useState<string[]>(
        systemSettings.waterRateOptions ?? ['Water rate not included in levy — unit has its own meter']
    );
    const [localConflictRegisterTemplate, setLocalConflictRegisterTemplate] = useState<string>(
        systemSettings.conflictRegisterTemplate ?? DEFAULT_CONFLICT_REGISTER_TEMPLATE
    );
    const [localPricingTiers, setLocalPricingTiers] = useState<InvoicePricingTier[]>(pricingTiers);
    const [newTierName, setNewTierName] = useState('');
    const [localEmailTemplates, setLocalEmailTemplates] = useState({ ...DEFAULT_EMAIL_TEMPLATES });
    const [savingEmailTemplates, setSavingEmailTemplates] = useState(false);
    const [newTierAmount, setNewTierAmount] = useState('');
    const [savingTiers, setSavingTiers] = useState(false);
    const [tierAddError, setTierAddError] = useState('');

    // Data tab — CSV
    const [csvPreview, setCsvPreview] = useState<CsvPreviewRow[] | null>(null);
    const [csvSelectedIds, setCsvSelectedIds] = useState<Set<string>>(new Set());
    const [csvNewRows, setCsvNewRows] = useState<CsvNewRow[]>([]);
    const [csvSelectedNewIds, setCsvSelectedNewIds] = useState<Set<string>>(new Set());
    const [csvDuplicates, setCsvDuplicates] = useState<CsvDuplicateWarning[]>([]);
    const [csvErrors, setCsvErrors] = useState<string[]>([]);
    const [csvImporting, setCsvImporting] = useState(false);
    const [csvSuccess, setCsvSuccess] = useState('');
    // Data tab — JSON backup
    const [jsonPreview, setJsonPreview] = useState<{ complexes: number; users: number; contractors: number; hasSettings: boolean; exportedAt: string } | null>(null);
    const [jsonParsed, setJsonParsed] = useState<any>(null);
    const [jsonRestoring, setJsonRestoring] = useState(false);
    const [jsonError, setJsonError] = useState('');
    const [jsonSuccess, setJsonSuccess] = useState('');

    // Docx template management
    const [docxTemplates, setDocxTemplates] = useState<Partial<Record<string, TemplateFileRecord>>>({});
    const [uploadingDocx, setUploadingDocx] = useState<string | null>(null);
    const docxInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

    // Properties tab — bulk reassignment
    const [bulkFrom, setBulkFrom] = useState('');
    const [bulkTo, setBulkTo] = useState('');
    const [bulkConfirm, setBulkConfirm] = useState(false);
    const [bulkLoading, setBulkLoading] = useState(false);
    const [bulkResult, setBulkResult] = useState('');

    useEffect(() => {
        if (systemSettings.bwofConfirmationMessage) setBwofMessage(systemSettings.bwofConfirmationMessage);
        if (systemSettings.headerImageUrl !== undefined) setLocalHeaderImageUrl(systemSettings.headerImageUrl || '');
        if (systemSettings.footerImageUrl !== undefined) setLocalFooterImageUrl(systemSettings.footerImageUrl || '');
        if (systemSettings.paragraphSpacing !== undefined) setLocalParagraphSpacing(systemSettings.paragraphSpacing);
        if (systemSettings.insuranceSettings) setLocalInsurance(systemSettings.insuranceSettings);
        if (systemSettings.contractorCategories) setLocalCategories(systemSettings.contractorCategories);
        if (systemSettings.meetingChecklistTemplates) {
            const tpl = systemSettings.meetingChecklistTemplates;
            const empty = { NOI: [] as any[], NOM: [] as any[], PRIOR_TO_MEETING: [] as any[], AFTER_MEETING: [] as any[] };
            setLocalChecklists({
                bc: { ...empty, ...(tpl.bc || DEFAULT_MEETING_CHECKLIST.bc) },
                rs: { ...empty, ...(tpl.rs || DEFAULT_MEETING_CHECKLIST.rs) },
            });
        }
        if (systemSettings.meetingDateSettings) {
            setLocalMeetingDateSettings({
                bc: { ...DEFAULT_MEETING_DATE_SETTINGS.bc, ...systemSettings.meetingDateSettings.bc },
                rs: { ...DEFAULT_MEETING_DATE_SETTINGS.rs, ...systemSettings.meetingDateSettings.rs },
            });
        }
        if (systemSettings.meetingVenues) setLocalVenues(systemSettings.meetingVenues);
        if (systemSettings.waterRateOptions) setLocalWaterRateOptions(systemSettings.waterRateOptions);
        if (systemSettings.conflictRegisterTemplate) setLocalConflictRegisterTemplate(systemSettings.conflictRegisterTemplate);
        if (systemSettings.invoicePricingTiers) setLocalPricingTiers(systemSettings.invoicePricingTiers);
        if (systemSettings.postMeetingFields) setLocalPostMeetingFields(
            systemSettings.postMeetingFields.map(f => {
                const opt = POST_MEETING_FIELD_OPTIONS.find(o => o.fieldKey === f.fieldKey);
                return opt ? { ...f, label: opt.label } : f;
            })
        );
        if (systemSettings.emailDigestEnabled !== undefined) setLocalEmailDigestEnabled(systemSettings.emailDigestEnabled);
        if (systemSettings.emailTemplates) setLocalEmailTemplates({ ...DEFAULT_EMAIL_TEMPLATES, ...systemSettings.emailTemplates });
    }, [systemSettings]);

    useEffect(() => {
        const keys = ['noiCoverLetter', 'responseForm', 'debtCollectionFlowchart', 'noticeOfDelegation', 'aigAssociationLiabilityBc', 'noiCoverLetterIsoc', 'responseFormIsoc', 'debtCollectionFlowchartIsoc', 'declarationFormIsoc', 'aigAssociationLiabilityIsoc', 's146', 's147', 'cpl', 'conflictRegister'];
        Promise.all(keys.map(k => getDoc(doc(db, 'templates_v2', k)))).then(snaps => {
            const loaded: Partial<Record<string, TemplateFileRecord>> = {};
            snaps.forEach((snap, i) => { if (snap.exists()) loaded[keys[i]] = snap.data() as TemplateFileRecord; });
            setDocxTemplates(loaded);
        });
    }, []);

    // Seed default roles once on Admin Panel mount (only if collection is empty)
    useEffect(() => { if (rolesLoaded) seedDefaultRoles(); }, [rolesLoaded]); // eslint-disable-line react-hooks/exhaustive-deps

    // Sync local role editing state when selected role changes
    useEffect(() => {
        if (!selectedRoleId || isNewRole) return;
        const role = roles.find(r => r.id === selectedRoleId);
        if (role) {
            setLocalRolePerms(new Set(role.permissions));
            setLocalRoleIsManager(role.isManager);
        }
    }, [selectedRoleId, roles, isNewRole]);

    const handleSaveRole = async () => {
        setRoleSaving(true);
        try {
            if (isNewRole) {
                const id = newRoleNameInput.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
                if (!id || !newRoleNameInput.trim()) { showToast('Role name is required.', 'error'); return; }
                if (roles.some(r => r.id === id)) { showToast(`A role with ID "${id}" already exists.`, 'error'); return; }
                await addRole({ id, name: newRoleNameInput.trim(), isSystem: false, isManager: localRoleIsManager, permissions: Array.from(localRolePerms) });
                setIsNewRole(false);
                setSelectedRoleId(id);
                setNewRoleNameInput('');
                showToast('Role created. Users will see it on next login.', 'success');
            } else if (selectedRoleId) {
                const role = roles.find(r => r.id === selectedRoleId);
                if (!role) return;
                await updateRole({ ...role, isManager: localRoleIsManager, permissions: Array.from(localRolePerms) });
                showToast('Role saved. Changes take effect on next login.', 'success');
            }
        } finally {
            setRoleSaving(false);
        }
    };

    const handleDeleteRole = async (roleId: string) => {
        const assignedCount = users.filter(u => u.role === roleId).length;
        if (assignedCount > 0) { showToast(`Cannot delete — ${assignedCount} user${assignedCount !== 1 ? 's are' : ' is'} assigned to this role.`, 'error'); return; }
        await deleteRole(roleId);
        if (selectedRoleId === roleId) { setSelectedRoleId(null); setLocalRolePerms(new Set()); }
        showToast('Role deleted.', 'success');
    };

    const handleDocxUpload = async (key: string, file: File) => {
        // Firestore documents are capped at 1 MB and base64 adds a third to the file size
        if (file.size > 750 * 1024) {
            showToast(`This template is ${Math.ceil(file.size / 1024)} KB. The limit is 750 KB — try compressing the images in Word, then upload again.`, 'error');
            return;
        }
        setUploadingDocx(key);
        try {
            const arrayBuffer = await file.arrayBuffer();
            const bytes = new Uint8Array(arrayBuffer);
            const chunks: string[] = [];
            for (let i = 0; i < bytes.length; i += 8192) {
                chunks.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
            }
            const data = btoa(chunks.join(''));
            const record: TemplateFileRecord = { name: file.name, uploadedAt: new Date().toISOString(), data };
            await setDoc(doc(db, 'templates_v2', key), record);
            setDocxTemplates(prev => ({ ...prev, [key]: record }));
            showToast('Template uploaded.', 'success');
        } catch (err: any) {
            showToast(`Upload failed: ${err?.message || 'Unknown error'}`, 'error');
        } finally {
            setUploadingDocx(null);
        }
    };

    const renderDocxCard = (key: string, label: string) => {
        const tpl = docxTemplates[key];
        return (
            <div key={key} className="bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
                <div className="flex items-start gap-3">
                    <div className="flex-1 min-w-0">
                        <p className="text-[12px] font-bold text-slate-500 dark:text-slate-400">{label}</p>
                        {tpl ? (
                            <>
                                <div className="flex items-center gap-1.5 mt-1">
                                    <CheckCircle2 size={13} className="text-emerald-700 dark:text-emerald-400 shrink-0" />
                                    <p className="text-sm text-slate-700 dark:text-slate-300 truncate">{tpl.name}</p>
                                </div>
                                <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">Uploaded {new Date(tpl.uploadedAt).toLocaleDateString('en-NZ')}</p>
                            </>
                        ) : (
                            <p className="text-sm text-slate-500 dark:text-slate-400 italic mt-1">No template uploaded</p>
                        )}
                    </div>
                    <>
                        <input
                            ref={el => { docxInputRefs.current[key] = el; }}
                            type="file"
                            accept=".docx"
                            className="hidden"
                            onChange={e => { if (e.target.files?.[0]) handleDocxUpload(key, e.target.files[0]); e.target.value = ''; }}
                        />
                        <button
                            onClick={() => docxInputRefs.current[key]?.click()}
                            disabled={uploadingDocx === key}
                            className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 bg-pink-600 hover:bg-pink-700 text-white text-xs font-bold rounded-lg transition-colors disabled:opacity-50"
                        >
                            {uploadingDocx === key ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
                            {tpl ? 'Replace' : 'Upload'}
                        </button>
                    </>
                </div>
            </div>
        );
    };

    // ── CSV handlers ────────────────────────────────────────────────────────
    const handleCsvExport = () => {
        const headers = ['ID', ...CSV_COLUMNS.map(c => c.header)];
        const rows = complexes.map(bc =>
            [escapeCsvValue(bc.id), ...CSV_COLUMNS.map(col => escapeCsvValue(formatValueForCsv((bc as any)[col.key], col.type)))]
        );
        const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
        const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `complexes-${localToday()}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    };

    const handleCsvImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        e.target.value = '';
        setCsvPreview(null); setCsvNewRows([]); setCsvDuplicates([]);
        setCsvErrors([]); setCsvSuccess(''); setCsvSelectedIds(new Set()); setCsvSelectedNewIds(new Set());
        const reader = new FileReader();
        reader.onload = (ev) => {
            const raw = ev.target?.result as string;
            const text = raw.charCodeAt(0) === 0xFEFF ? raw.slice(1) : raw;
            const rows: string[] = [];
            let cur = '', inQ = false;
            for (let i = 0; i < text.length; i++) {
                const ch = text[i];
                if (ch === '"') { inQ = !inQ; cur += ch; }
                else if (!inQ && (ch === '\n' || ch === '\r')) {
                    if (ch === '\r' && text[i + 1] === '\n') i++;
                    const t = cur.trim(); if (t) rows.push(t); cur = '';
                } else { cur += ch; }
            }
            const last = cur.trim(); if (last) rows.push(last);

            if (rows.length < 2) { setCsvErrors(['CSV has no data rows.']); return; }
            const headers = parseCsvLine(rows[0]);
            const errors: string[] = [];
            const updates: CsvPreviewRow[] = [];
            const newRows: CsvNewRow[] = [];
            const duplicates: CsvDuplicateWarning[] = [];

            for (let i = 1; i < rows.length; i++) {
                const vals = parseCsvLine(rows[i]);
                const row: Record<string, string> = {};
                headers.forEach((h, idx) => { row[h] = vals[idx] ?? ''; });

                const rowId = row['ID']?.trim();
                const bcNum = row['BC Number']?.trim();
                const rowName = row['Name']?.trim();
                const rowAddress = row['Address']?.trim();

                // Match existing: by ID first, then by BC Number
                let existing = rowId ? complexes.find(c => c.id === rowId) : null;
                if (!existing && bcNum) existing = complexes.find(c => c.bcNumber === bcNum);

                if (existing) {
                    // UPDATE — all fields including BC Number are now editable
                    const changes: CsvChange[] = [];
                    const fieldUpdates: Partial<BodyCorporate> = {};
                    for (const col of CSV_COLUMNS) {
                        const csvVal = row[col.header]?.trim();
                        if (!csvVal) continue;
                        const currentDisplay = formatValueForCsv((existing as any)[col.key], col.type);
                        if (csvVal === currentDisplay) continue;
                        const newVal = parseValueFromCsv(csvVal, col.type);
                        (fieldUpdates as any)[col.key] = newVal;
                        changes.push({ field: col.header, oldValue: currentDisplay || '(blank)', newValue: csvVal });
                    }
                    if (changes.length > 0) updates.push({ id: existing.id, bcNumber: existing.bcNumber, name: existing.name, changes, updates: fieldUpdates });
                } else {
                    // CREATE — validate required fields
                    if (!bcNum && !rowName) { errors.push(`Row ${i + 1}: Missing BC Number and Name — skipped.`); continue; }

                    // Duplicate checks: BC Number, Name, Address
                    const dupByBc = bcNum ? complexes.find(c => c.bcNumber.toLowerCase() === bcNum.toLowerCase()) : null;
                    const dupByName = rowName ? complexes.find(c => c.name.toLowerCase() === rowName.toLowerCase()) : null;
                    const dupByAddress = rowAddress ? complexes.find(c => c.address.toLowerCase().trim() === rowAddress.toLowerCase().trim()) : null;

                    if (dupByBc || dupByName || dupByAddress) {
                        const matched = (dupByBc || dupByName || dupByAddress)!;
                        const matchField = dupByBc ? 'BC Number' : dupByName ? 'Name' : 'Address';
                        duplicates.push({ rowNum: i + 1, csvName: rowName || '(no name)', csvBcNumber: bcNum || '(no number)', matchField, matchedName: matched.name, matchedBcNumber: matched.bcNumber });
                        continue;
                    }

                    // Build new complex data from all CSV columns
                    const newData: Partial<BodyCorporate> = {};
                    for (const col of CSV_COLUMNS) {
                        const csvVal = row[col.header]?.trim();
                        if (!csvVal) continue;
                        (newData as any)[col.key] = parseValueFromCsv(csvVal, col.type);
                    }
                    newRows.push({ tempId: `new_${i}_${Date.now()}`, bcNumber: bcNum || '', name: rowName || '', address: rowAddress || '', newData });
                }
            }

            setCsvErrors(errors);
            setCsvPreview(updates);
            setCsvNewRows(newRows);
            setCsvDuplicates(duplicates);
            setCsvSelectedIds(new Set(updates.map(r => r.id)));
            setCsvSelectedNewIds(new Set(newRows.map(r => r.tempId)));
        };
        reader.readAsText(file, 'utf-8');
    };

    const handleApplyCsvChanges = async () => {
        const toUpdate = (csvPreview || []).filter(row => csvSelectedIds.has(row.id));
        const toCreate = csvNewRows.filter(row => csvSelectedNewIds.has(row.tempId));
        if (toUpdate.length === 0 && toCreate.length === 0) return;
        const msg = [
            toUpdate.length > 0 ? `update ${toUpdate.length} complex${toUpdate.length !== 1 ? 'es' : ''}` : '',
            toCreate.length > 0 ? `create ${toCreate.length} new complex${toCreate.length !== 1 ? 'es' : ''}` : '',
        ].filter(Boolean).join(' and ');
        if (!await confirm({ title: 'Import this file?', message: `This will ${msg}.`, confirmLabel: 'Import' })) return;
        setCsvImporting(true);
        try {
            if (toUpdate.length > 0) await bulkUpdateComplexes(toUpdate.map(row => ({
                id: row.id,
                // New balances without their own date must not keep the old one.
                ...(row.updates.operatingFundBalance || row.updates.reserveFundBalance ? { fundBalancesAsAt: '' } : {}),
                ...row.updates,
            })));
            if (toCreate.length > 0) {
                const newComplexes: BodyCorporate[] = toCreate.map((row, idx) => ({
                    id: `bc_${Date.now()}_${idx}`,
                    bcNumber: row.bcNumber,
                    name: row.name,
                    address: row.address,
                    units: 0,
                    managerName: '',
                    managementFee: 0,
                    financialYearEnd: '',
                    insuranceExpiry: '',
                    meetings: [],
                    ...row.newData,
                }));
                await addComplexes(newComplexes);
            }
            const parts = [
                toUpdate.length > 0 ? `${toUpdate.length} complex${toUpdate.length !== 1 ? 'es' : ''} updated` : '',
                toCreate.length > 0 ? `${toCreate.length} new complex${toCreate.length !== 1 ? 'es' : ''} created` : '',
            ].filter(Boolean).join(', ');
            setCsvSuccess(`${parts} successfully.`);
            setCsvPreview(null); setCsvNewRows([]); setCsvDuplicates([]);
            setCsvSelectedIds(new Set()); setCsvSelectedNewIds(new Set());
        } catch {
            setCsvErrors(['Failed to apply changes. Please try again.']);
        } finally {
            setCsvImporting(false);
        }
    };

    // ── Bulk reassignment ────────────────────────────────────────────────────
    const handleBulkReassign = async () => {
        const targets = complexes.filter(c => !c.isArchived && c.managerName === bulkFrom);
        if (!targets.length) return;
        setBulkLoading(true);
        try {
            await Promise.all(targets.map(bc => patchComplex(bc, { managerName: bulkTo })));
            setBulkResult(`${targets.length} complex${targets.length !== 1 ? 'es' : ''} reassigned to ${bulkTo}.`);
            setBulkFrom(''); setBulkTo(''); setBulkConfirm(false);
        } finally {
            setBulkLoading(false);
        }
    };

    // ── JSON backup handlers ─────────────────────────────────────────────────
    const handleJsonExport = () => {
        const backup = {
            version: 2,
            exportedAt: new Date().toISOString(),
            complexes,
            users,
            contractors,
            systemSettings,
        };
        const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `property101-backup-${localToday()}.json`;
        a.click();
        URL.revokeObjectURL(url);
    };

    const handleJsonRestoreFile = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        e.target.value = '';
        setJsonPreview(null); setJsonParsed(null); setJsonError(''); setJsonSuccess('');
        const reader = new FileReader();
        reader.onload = (ev) => {
            try {
                const data = JSON.parse(ev.target?.result as string);
                if (!data.complexes && !data.users && !data.systemSettings) {
                    setJsonError('Invalid backup file — no recognised data found.'); return;
                }
                setJsonParsed(data);
                setJsonPreview({
                    complexes: data.complexes?.length ?? 0,
                    users: data.users?.length ?? 0,
                    contractors: data.contractors?.length ?? 0,
                    hasSettings: !!data.systemSettings,
                    exportedAt: data.exportedAt || 'Unknown',
                });
            } catch {
                setJsonError('Invalid JSON file. Please upload a valid backup file.');
            }
        };
        reader.readAsText(file);
    };

    const handleConfirmJsonRestore = async () => {
        if (!jsonParsed) return;
        if (!await confirm({ title: 'Restore from backup?', message: 'Records in the backup will replace the matching records in the portal. This cannot be undone.', confirmLabel: 'Restore', danger: true })) return;
        setJsonRestoring(true);
        try {
            await restoreData(jsonParsed);
            setJsonSuccess('Backup restored successfully.');
            setJsonPreview(null); setJsonParsed(null);
        } catch {
            setJsonError('Restore failed. Please try again.');
        } finally {
            setJsonRestoring(false);
        }
    };
    // ────────────────────────────────────────────────────────────────────────

    if (!hasPermission('admin_panel')) return <Navigate to="/" replace />;

    const handleSaveSettings = async () => {
        await updateSystemSettings({
            ...systemSettings,
            bwofConfirmationMessage: bwofMessage,
            headerImageUrl: localHeaderImageUrl,
            footerImageUrl: localFooterImageUrl,
            paragraphSpacing: localParagraphSpacing,
            insuranceSettings: localInsurance,
            contractorCategories: localCategories,
            meetingChecklistTemplates: localChecklists,
            meetingVenues: localVenues,
            disclosureStandardParagraph: localStandardParagraph,
            disclosureRemediationParagraph: localRemediationParagraph,
            waterRateOptions: localWaterRateOptions,
            conflictRegisterTemplate: localConflictRegisterTemplate,
            meetingDateSettings: localMeetingDateSettings,
            financialStatementLeadTimeWeeks: localFinancialLeadWeeks,
            postMeetingFields: localPostMeetingFields,
            emailDigestEnabled: localEmailDigestEnabled,
        });
        showToast('System settings saved.', 'success');
    };

    const handleSaveEmailTemplates = async () => {
        setSavingEmailTemplates(true);
        await updateSystemSettings({ ...systemSettings, emailTemplates: localEmailTemplates });
        setSavingEmailTemplates(false);
        showToast('Email templates saved.', 'success');
    };

    const filteredUsers = users.filter(u => u.name.toLowerCase().includes(searchTerm.toLowerCase()) || u.email.toLowerCase().includes(searchTerm.toLowerCase()));
    
    const filteredComplexes = complexes.filter(c => 
        c.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
        c.bcNumber.toLowerCase().includes(searchTerm.toLowerCase())
    );

    return (
        <div className="space-y-6">
            <div className="flex justify-between items-center">
                <h1 className="text-2xl font-bold text-slate-800 dark:text-white">Admin Panel</h1>
                <div className="flex gap-2">
                    <button onClick={handleSaveSettings} className="border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 px-5 py-2.5 rounded-xl font-bold text-sm flex items-center gap-2 transition-all"><Save size={16} /> Save</button>
                </div>
            </div>

            <div className="flex border-b border-slate-200 dark:border-slate-800 overflow-x-auto whitespace-nowrap bg-white dark:bg-slate-900 rounded-t-xl items-stretch">
                {([
                    { id: 'properties', label: 'Properties', icon: <Building size={16}/> },
                    { id: 'contractors', label: 'Contractors', icon: <HardHat size={16}/> },
                    { id: 'users', label: 'Users', icon: <Users size={16}/> },
                    { id: 'roles', label: 'Roles', icon: <Shield size={16}/> },
                    null,
                    { id: 'settings', label: 'Compliance', icon: <Settings size={16}/> },
                    { id: 'templates', label: 'Templates', icon: <FileText size={16}/> },
                    { id: 'meetings', label: 'Meetings', icon: <ClipboardCheck size={16}/> },
                    null,
                    { id: 'diagnostics', label: 'Diagnostics', icon: <Terminal size={16}/> },
                    { id: 'data', label: 'Data', icon: <Database size={16}/> }
                ] as const).map((tab, i) => tab === null ? (
                    <div key={`div-${i}`} className="w-px bg-slate-200 dark:bg-slate-700 mx-1 my-3 flex-shrink-0" />
                ) : (
                    <button
                        key={tab.id}
                        onClick={() => { setActiveTab(tab.id as any); setSearchTerm(''); }}
                        className={`px-4 py-4 text-xs font-bold transition-colors border-b-2 flex items-center gap-2 flex-shrink-0 ${activeTab === tab.id ? 'border-pink-600 text-pink-600 dark:text-pink-400' : 'text-slate-500 dark:text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 border-transparent'}`}
                    >
                        {tab.icon}{tab.label}
                    </button>
                ))}
            </div>

            {!dataLoading && (
                <div className="animate-in fade-in duration-300">
                    {activeTab === 'properties' && (
                        <div className="space-y-4">
                            <div className="flex justify-between items-center">
                                <div className="relative w-full max-w-md">
                                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" size={16} />
                                    <input type="text" placeholder="Filter property database..." className="w-full pl-10 pr-4 py-2 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg text-sm" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
                                </div>
                            </div>
                            <div className="bg-white dark:bg-slate-900 rounded-xl shadow-sm border dark:border-slate-800 overflow-hidden">
                                <table className="w-full text-left text-sm">
                                    <thead className="bg-slate-50 dark:bg-slate-800/50 text-xs font-bold text-slate-500 dark:text-slate-400">
                                        <tr>
                                            <th className="px-6 py-4">ID / BC Number</th>
                                            <th className="px-6 py-4">Name</th>
                                            <th className="px-6 py-4">Manager</th>
                                            <th className="px-6 py-4">Status</th>
                                            <th className="px-6 py-4 text-right">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y dark:divide-slate-800">
                                        {filteredComplexes.map((bc) => (
                                            <tr key={bc.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/50 transition-colors">
                                                <td className="px-6 py-4 font-mono text-xs">{bc.bcNumber}</td>
                                                <td className="px-6 py-4 font-bold text-slate-800 dark:text-white">{bc.name}</td>
                                                <td className="px-6 py-4">{bc.managerName}</td>
                                                <td className="px-6 py-4">
                                                    <span className={`px-2 py-0.5 rounded-full text-[12px] font-bold ${bc.isArchived ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400' : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400'}`}>
                                                        {bc.isArchived ? 'Archived' : 'Active'}
                                                    </span>
                                                </td>
                                                <td className="px-6 py-4 text-right">
                                                    <div className="flex justify-end gap-2">
                                                        <button onClick={() => navigate(`/complexes?id=${bc.id}`)} className="p-1.5 hover:text-pink-600 transition-colors" title="Edit complex">
                                                            <Edit2 size={18} />
                                                        </button>
                                                        <button onClick={() => toggleArchiveComplex(bc.id)} className="p-1.5 hover:text-pink-600 transition-colors" title={bc.isArchived ? 'Restore' : 'Archive'}>
                                                            {bc.isArchived ? <ArchiveRestore size={18} /> : <Archive size={18} />}
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>

                            <div className="bg-white dark:bg-slate-900 rounded-xl shadow-sm border dark:border-slate-800 p-6 space-y-4">
                                <h2 className="text-sm font-bold flex items-center gap-2">
                                    <Users size={16} className="text-pink-600 dark:text-pink-400" /> Bulk Manager Reassignment
                                </h2>
                                <p className="text-xs text-slate-500 dark:text-slate-400">Move all active complexes from one manager to another in a single operation.</p>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div>
                                        <label className="text-[12px] font-bold text-slate-500 dark:text-slate-400 block mb-1">From Manager</label>
                                        <select value={bulkFrom} onChange={e => { setBulkFrom(e.target.value); setBulkConfirm(false); setBulkResult(''); }}
                                            className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg px-3 py-2 text-sm">
                                            <option value="">Select source manager</option>
                                            {managers.map(m => <option key={m.id} value={m.name}>{m.name}</option>)}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="text-[12px] font-bold text-slate-500 dark:text-slate-400 block mb-1">To Manager</label>
                                        <select value={bulkTo} onChange={e => { setBulkTo(e.target.value); setBulkConfirm(false); setBulkResult(''); }}
                                            className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg px-3 py-2 text-sm" disabled={!bulkFrom}>
                                            <option value="">Select destination manager</option>
                                            {managers.filter(m => m.name !== bulkFrom).map(m => <option key={m.id} value={m.name}>{m.name}</option>)}
                                        </select>
                                    </div>
                                </div>
                                {bulkFrom && bulkTo && (() => {
                                    const count = complexes.filter(c => !c.isArchived && c.managerName === bulkFrom).length;
                                    return count > 0 ? (
                                        <p className="text-xs text-slate-600 dark:text-slate-300">This will reassign <strong>{count}</strong> active complex{count !== 1 ? 'es' : ''} from <strong>{bulkFrom}</strong> to <strong>{bulkTo}</strong>.</p>
                                    ) : (
                                        <p className="text-xs text-amber-700 dark:text-amber-400">No active complexes assigned to {bulkFrom}.</p>
                                    );
                                })()}
                                {bulkFrom && bulkTo && complexes.filter(c => !c.isArchived && c.managerName === bulkFrom).length > 0 && (
                                    <label className="flex items-center gap-2 cursor-pointer">
                                        <input type="checkbox" checked={bulkConfirm} onChange={e => setBulkConfirm(e.target.checked)} className="rounded text-pink-600 dark:text-pink-400" />
                                        <span className="text-xs text-slate-600 dark:text-slate-300">I confirm this bulk update</span>
                                    </label>
                                )}
                                {bulkResult && <p className="text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5"><CheckCircle2 size={14} /> {bulkResult}</p>}
                                <div className="flex justify-end">
                                    <button onClick={handleBulkReassign}
                                        disabled={!bulkFrom || !bulkTo || !bulkConfirm || bulkLoading || complexes.filter(c => !c.isArchived && c.managerName === bulkFrom).length === 0}
                                        className="flex items-center gap-2 px-5 py-2.5 bg-pink-600 hover:bg-pink-700 text-white text-xs font-bold rounded-xl shadow-sm transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                                        {bulkLoading ? <Loader2 size={14} className="animate-spin" /> : <Users size={14} />}
                                        {bulkLoading ? 'Reassigning...' : 'Reassign Complexes'}
                                    </button>
                                </div>
                            </div>

                            <div className="bg-white dark:bg-slate-900 rounded-xl shadow-sm border dark:border-slate-800 overflow-hidden">
                                <div className="px-6 py-4 border-b dark:border-slate-800 flex items-center gap-2">
                                    <ShieldCheck size={16} className="text-pink-600 dark:text-pink-400" />
                                    <h2 className="text-sm font-bold text-slate-700 dark:text-white">Insurance Expiry Dates</h2>
                                    <span className="ml-auto text-[12px] text-slate-500 dark:text-slate-400">Active complexes · sorted soonest first</span>
                                </div>
                                <div className="divide-y dark:divide-slate-800">
                                    {[...filteredComplexes]
                                        .filter(bc => !bc.isArchived)
                                        .sort((a, b) => (a.insuranceExpiry || '9999').localeCompare(b.insuranceExpiry || '9999'))
                                        .map(bc => (
                                            <InsuranceExpiryRow key={bc.id} bc={bc} onSave={patchComplex} />
                                        ))
                                    }
                                </div>
                            </div>
                        </div>
                    )}

                    {activeTab === 'contractors' && (
                        <div className="max-w-lg">
                            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border dark:border-slate-800 shadow-sm space-y-6">
                                <h2 className="text-sm font-bold flex items-center gap-2">
                                    <LayoutGrid size={18} className="text-pink-600 dark:text-pink-400" /> Contractor Categories
                                </h2>
                                <p className="text-xs text-slate-500 dark:text-slate-400">Configure the company types available in the contractor directory.</p>
                                
                                <div className="space-y-2">
                                    {localCategories.map((cat, idx) => (
                                        <div key={idx} className="flex items-center gap-2 group">
                                            <input 
                                                type="text" 
                                                className="flex-1 bg-slate-50 dark:bg-slate-800 border dark:border-slate-700 rounded-lg p-2 text-sm"
                                                value={cat}
                                                onChange={(e) => {
                                                    const next = [...localCategories];
                                                    next[idx] = e.target.value;
                                                    setLocalCategories(next);
                                                }}
                                            />
                                            <button 
                                                onClick={() => setLocalCategories(localCategories.filter((_, i) => i !== idx))}
                                                className="p-2 text-slate-500 dark:text-slate-400 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-all"
                                            >
                                                <Trash2 size={16} />
                                            </button>
                                        </div>
                                    ))}
                                    <button
                                        onClick={() => setLocalCategories([...localCategories, ''])}
                                        className="w-full flex items-center justify-center gap-2 p-2 border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-lg text-slate-500 dark:text-slate-400 hover:text-pink-600 hover:border-pink-300 transition-all text-sm font-bold"
                                    >
                                        <Plus size={16} /> Add New Category
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}


                    {activeTab === 'settings' && (
                        <div className="space-y-8 pb-24">
                            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border dark:border-slate-800 shadow-sm">
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-3">
                                        <Bell size={18} className="text-pink-600 dark:text-pink-400" />
                                        <div>
                                            <h2 className="text-sm font-bold dark:text-white">Daily Email Digest</h2>
                                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">When enabled, a daily summary of high-priority alerts is sent to each account manager. Requires the Cloud Function to be deployed separately.</p>
                                        </div>
                                    </div>
                                    <button
                                        onClick={() => setLocalEmailDigestEnabled(!localEmailDigestEnabled)}
                                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors flex-shrink-0 ${localEmailDigestEnabled ? 'bg-pink-600' : 'bg-slate-200 dark:bg-slate-700'}`}
                                    >
                                        <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${localEmailDigestEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
                                    </button>
                                </div>
                            </div>
                            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border dark:border-slate-800 shadow-sm space-y-6">
                                <h2 className="text-sm font-bold flex items-center gap-2">
                                    <ShieldCheck size={18} className="text-pink-600 dark:text-pink-400" /> Insurance Configuration
                                </h2>
                                
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                                    <div className="space-y-1">
                                        <label className="text-[12px] font-bold text-slate-500 dark:text-slate-400">Valuation Validity (Years)</label>
                                        <input 
                                            type="number" 
                                            className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-3 text-sm"
                                            value={localInsurance.valuationValidityYears}
                                            onChange={(e) => setLocalInsurance({...localInsurance, valuationValidityYears: parseInt(e.target.value) || 0})}
                                        />
                                    </div>
                                </div>

                                <div className="space-y-4">
                                    <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400">Global Renewal Workflow</h3>
                                    <div className="space-y-2">
                                        {localInsurance.workflowSteps.map((step, idx) => (
                                            <div key={step.id || idx}
                                                draggable
                                                onDragStart={() => setWorkflowDrag({ fromIdx: idx, overIdx: idx })}
                                                onDragOver={(e) => { e.preventDefault(); setWorkflowDrag(prev => prev ? { ...prev, overIdx: idx } : null); }}
                                                onDrop={() => {
                                                    if (!workflowDrag) return;
                                                    const { fromIdx, overIdx } = workflowDrag;
                                                    if (fromIdx === overIdx) { setWorkflowDrag(null); return; }
                                                    const next = [...localInsurance.workflowSteps];
                                                    const [moved] = next.splice(fromIdx, 1);
                                                    next.splice(overIdx, 0, moved);
                                                    setLocalInsurance({ ...localInsurance, workflowSteps: next });
                                                    setWorkflowDrag(null);
                                                }}
                                                onDragEnd={() => setWorkflowDrag(null)}
                                                className={`flex items-center gap-2 p-4 bg-slate-50 dark:bg-slate-800 rounded-xl border dark:border-slate-700 transition-all ${workflowDrag?.fromIdx === idx ? 'opacity-40' : ''} ${workflowDrag?.overIdx === idx && workflowDrag.fromIdx !== idx ? 'border-pink-400 ring-1 ring-pink-300' : ''}`}
                                            >
                                            <span className="cursor-grab text-slate-500 dark:text-slate-400 hover:text-slate-400 shrink-0 active:cursor-grabbing"><GripVertical size={16} /></span>
                                            <div className="flex-1 grid grid-cols-12 gap-3 items-center">
                                                <div className="col-span-4">
                                                    <input 
                                                        type="text" 
                                                        className="w-full bg-white dark:bg-slate-900 border dark:border-slate-700 rounded-lg p-2 text-sm"
                                                        value={step.label}
                                                        placeholder="Step Label"
                                                        onChange={(e) => {
                                                            const next = [...localInsurance.workflowSteps];
                                                            next[idx].label = e.target.value;
                                                            setLocalInsurance({...localInsurance, workflowSteps: next});
                                                        }}
                                                    />
                                                </div>
                                                <div className="col-span-2">
                                                    <input 
                                                        type="number" 
                                                        className="w-full bg-white dark:bg-slate-900 border dark:border-slate-700 rounded-lg p-2 text-sm"
                                                        value={step.offsetDays}
                                                        onChange={(e) => {
                                                            const next = [...localInsurance.workflowSteps];
                                                            next[idx].offsetDays = parseInt(e.target.value) || 0;
                                                            setLocalInsurance({...localInsurance, workflowSteps: next});
                                                        }}
                                                    />
                                                </div>
                                                <div className="col-span-2">
                                                    <select 
                                                        className="w-full bg-white dark:bg-slate-900 border dark:border-slate-700 rounded-lg p-2 text-sm"
                                                        value={step.type}
                                                        onChange={(e) => {
                                                            const next = [...localInsurance.workflowSteps];
                                                            next[idx].type = e.target.value as 'prior' | 'after';
                                                            setLocalInsurance({...localInsurance, workflowSteps: next});
                                                        }}
                                                    >
                                                        <option value="prior">Days Prior</option>
                                                        <option value="after">Days After</option>
                                                    </select>
                                                </div>
                                                <div className="col-span-3 flex gap-2 justify-center">
                                                    <label className="flex items-center gap-2 text-[12px] font-bold cursor-pointer">
                                                        <input 
                                                            type="checkbox" 
                                                            checked={step.isBcOnly}
                                                            onChange={(e) => {
                                                                const next = [...localInsurance.workflowSteps];
                                                                next[idx].isBcOnly = e.target.checked;
                                                                setLocalInsurance({...localInsurance, workflowSteps: next});
                                                            }}
                                                        />
                                                        BC ONLY
                                                    </label>
                                                    <label className="flex items-center gap-2 text-[12px] font-bold cursor-pointer">
                                                        <input 
                                                            type="checkbox" 
                                                            checked={step.isValuationCheck}
                                                            onChange={(e) => {
                                                                const next = [...localInsurance.workflowSteps];
                                                                next[idx].isValuationCheck = e.target.checked;
                                                                setLocalInsurance({...localInsurance, workflowSteps: next});
                                                            }}
                                                        />
                                                        VAL CHECK
                                                    </label>
                                                </div>
                                                <div className="col-span-1 flex justify-end">
                                                    <button
                                                        onClick={() => {
                                                            const next = localInsurance.workflowSteps.filter((_, i) => i !== idx);
                                                            setLocalInsurance({...localInsurance, workflowSteps: next});
                                                        }}
                                                        className="p-2 text-slate-500 dark:text-slate-400 hover:text-red-500 transition-colors"
                                                    >
                                                        <Trash2 size={16} />
                                                    </button>
                                                </div>
                                            </div>
                                            </div>
                                        ))}
                                        <button 
                                            onClick={() => {
                                                const newStep: WorkflowStepConfig = { id: `wf_${Date.now()}`, label: 'New Step', offsetDays: 30, type: 'prior' };
                                                setLocalInsurance({...localInsurance, workflowSteps: [...localInsurance.workflowSteps, newStep]});
                                            }}
                                            className="w-full py-3 border-2 border-dashed rounded-xl text-slate-500 dark:text-slate-400 hover:text-pink-600 transition-all font-bold text-xs"
                                        >
                                            <Plus size={16} className="inline mr-1" /> Add Workflow Step
                                        </button>
                                    </div>
                                </div>
                            </div>
                            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border dark:border-slate-800 shadow-sm space-y-6">
                                <h2 className="text-sm font-bold flex items-center gap-2">
                                    <FileSignature size={18} className="text-pink-600 dark:text-pink-400" /> Disclosure Closing Paragraphs
                                </h2>
                                <p className="text-xs text-slate-500 dark:text-slate-400">These paragraphs appear at the end of the S146 cover letter. Select which one to use per-property in the complex's Disclosure tab.</p>
                                <div className="space-y-4">
                                    <div>
                                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-2">Standard (No Remediation)</label>
                                        <textarea
                                            className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-3 text-sm resize-none outline-none focus:ring-2 focus:ring-pink-500"
                                            rows={4}
                                            value={localStandardParagraph}
                                            onChange={e => setLocalStandardParagraph(e.target.value)}
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-2">Remediation Works Applies</label>
                                        <textarea
                                            className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-3 text-sm resize-none outline-none focus:ring-2 focus:ring-pink-500"
                                            rows={4}
                                            value={localRemediationParagraph}
                                            onChange={e => setLocalRemediationParagraph(e.target.value)}
                                        />
                                    </div>
                                </div>
                            </div>

                            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border dark:border-slate-800 shadow-sm space-y-6">
                                <h2 className="text-sm font-bold flex items-center gap-2">
                                    <Droplets size={18} className="text-pink-600 dark:text-pink-400" /> Water Rate Options
                                </h2>
                                <p className="text-xs text-slate-500 dark:text-slate-400">Configure the water rate descriptions available for each complex. Complexes with no selection show as "Not set". Keep the words "on-charged", "utility agent", "own meter" or "included in" in the wording, because the S147 uses them to tell how water is charged.</p>
                                <div className="space-y-2">
                                    {localWaterRateOptions.map((opt, idx) => (
                                        <div key={idx} className="flex items-center gap-2 group">
                                            <input
                                                type="text"
                                                className="flex-1 bg-slate-50 dark:bg-slate-800 border dark:border-slate-700 rounded-lg p-2 text-sm dark:text-white"
                                                value={opt}
                                                onChange={e => {
                                                    const next = [...localWaterRateOptions];
                                                    next[idx] = e.target.value;
                                                    setLocalWaterRateOptions(next);
                                                }}
                                            />
                                            {idx > 0 && (
                                                <button
                                                    onClick={() => setLocalWaterRateOptions(localWaterRateOptions.filter((_, i) => i !== idx))}
                                                    className="p-2 text-slate-500 dark:text-slate-400 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-all"
                                                >
                                                    <Trash2 size={16} />
                                                </button>
                                            )}
                                        </div>
                                    ))}
                                    <button
                                        onClick={() => setLocalWaterRateOptions([...localWaterRateOptions, ''])}
                                        className="w-full flex items-center justify-center gap-2 p-2 border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-lg text-slate-500 dark:text-slate-400 hover:text-pink-600 hover:border-pink-300 transition-all text-sm font-bold"
                                    >
                                        <Plus size={16} /> Add Option
                                    </button>
                                </div>
                            </div>

                            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border dark:border-slate-800 shadow-sm space-y-6">
                                <h2 className="text-sm font-bold flex items-center gap-2 dark:text-white">
                                    <FileText size={18} className="text-pink-600 dark:text-pink-400" /> Document Generator Settings
                                </h2>
                                <p className="text-xs text-slate-500 dark:text-slate-400 -mt-4">These settings control the header image, footer image, and line spacing in generated NOI letters.</p>
                                <div className="space-y-4">
                                    <div className="space-y-1">
                                        <label className="text-[12px] font-bold text-slate-500 dark:text-slate-400">Header Image</label>
                                        <div className="flex gap-2 items-center">
                                            <input
                                                type="text"
                                                className="flex-1 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-3 text-sm font-mono"
                                                placeholder="https://..."
                                                value={localHeaderImageUrl}
                                                onChange={e => setLocalHeaderImageUrl(e.target.value)}
                                            />
                                            <button
                                                type="button"
                                                onClick={() => headerFileRef.current?.click()}
                                                disabled={isUploadingHeader}
                                                className="flex items-center gap-2 px-4 py-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border dark:border-slate-700 rounded-xl text-sm font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap disabled:opacity-50"
                                            >
                                                {isUploadingHeader ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                                                Upload
                                            </button>
                                            <input ref={headerFileRef} type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) handleImageUpload(f, 'header'); e.target.value = ''; }} />
                                        </div>
                                        {localHeaderImageUrl && <img src={localHeaderImageUrl} alt="Header preview" className="mt-2 h-16 object-contain rounded-lg border dark:border-slate-700" />}
                                    </div>
                                    <div className="space-y-1">
                                        <label className="text-[12px] font-bold text-slate-500 dark:text-slate-400">Footer Image</label>
                                        <div className="flex gap-2 items-center">
                                            <input
                                                type="text"
                                                className="flex-1 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-3 text-sm font-mono"
                                                placeholder="https://..."
                                                value={localFooterImageUrl}
                                                onChange={e => setLocalFooterImageUrl(e.target.value)}
                                            />
                                            <button
                                                type="button"
                                                onClick={() => footerFileRef.current?.click()}
                                                disabled={isUploadingFooter}
                                                className="flex items-center gap-2 px-4 py-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border dark:border-slate-700 rounded-xl text-sm font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap disabled:opacity-50"
                                            >
                                                {isUploadingFooter ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                                                Upload
                                            </button>
                                            <input ref={footerFileRef} type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) handleImageUpload(f, 'footer'); e.target.value = ''; }} />
                                        </div>
                                        {localFooterImageUrl && <img src={localFooterImageUrl} alt="Footer preview" className="mt-2 h-16 object-contain rounded-lg border dark:border-slate-700" />}
                                    </div>
                                    <div className="space-y-1 max-w-xs">
                                        <label className="text-[12px] font-bold text-slate-500 dark:text-slate-400">Paragraph Spacing (em)</label>
                                        <input
                                            type="number"
                                            step="0.1"
                                            min="0"
                                            className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-3 text-sm"
                                            value={localParagraphSpacing}
                                            onChange={e => setLocalParagraphSpacing(parseFloat(e.target.value) || 0)}
                                        />
                                    </div>
                                </div>
                            </div>

                            <div className="sticky bottom-0 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-t dark:border-slate-800 py-4 flex justify-end gap-3 -mx-6 px-6 mt-6 rounded-b-xl">
                                <p className="text-[12px] font-bold text-amber-700 dark:text-amber-400 flex items-center gap-1.5 flex-1"><AlertCircle size={13} /> Remember to save your compliance configuration changes.</p>
                                <button onClick={handleSaveSettings} className="bg-pink-600 hover:bg-pink-700 text-white px-6 py-2.5 rounded-xl font-bold text-sm flex items-center gap-2 shadow-lg transition-all"><Save size={16} /> Save Compliance Config</button>
                            </div>
                        </div>
                    )}

                    {activeTab === 'templates' && (
                        <div className="space-y-6">
                            <div className="flex flex-col md:flex-row justify-between items-start md:items-center bg-white dark:bg-slate-900 p-4 rounded-xl border dark:border-slate-800 shadow-sm gap-4">
                                <div className="flex items-center gap-3">
                                    <FileText size={20} className="text-pink-600 dark:text-pink-400" />
                                    <h2 className="text-sm font-bold dark:text-white">Word Templates (.docx)</h2>
                                </div>
                                <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-lg w-full md:w-auto">
                                    <button onClick={() => setTemplateSubTab('bc')} className={`flex-1 md:flex-none px-4 py-1.5 text-[12px] font-bold rounded-md transition-all ${templateSubTab === 'bc' ? 'bg-white dark:bg-slate-700 shadow-sm text-pink-600 dark:text-pink-400' : 'text-slate-500 dark:text-slate-400'}`}>Body Corporate</button>
                                    <button onClick={() => setTemplateSubTab('isoc')} className={`flex-1 md:flex-none px-4 py-1.5 text-[12px] font-bold rounded-md transition-all ${templateSubTab === 'isoc' ? 'bg-white dark:bg-slate-700 shadow-sm text-pink-600 dark:text-pink-400' : 'text-slate-500 dark:text-slate-400'}`}>Inc Society</button>
                                    <button onClick={() => setTemplateSubTab('disclosure')} className={`flex-1 md:flex-none px-4 py-1.5 text-[12px] font-bold rounded-md transition-all ${templateSubTab === 'disclosure' ? 'bg-white dark:bg-slate-700 shadow-sm text-pink-600 dark:text-pink-400' : 'text-slate-500 dark:text-slate-400'}`}>Disclosure & CPL</button>
                                    <button onClick={() => setTemplateSubTab('conflict')} className={`flex-1 md:flex-none px-4 py-1.5 text-[12px] font-bold rounded-md transition-all ${templateSubTab === 'conflict' ? 'bg-white dark:bg-slate-700 shadow-sm text-pink-600 dark:text-pink-400' : 'text-slate-500 dark:text-slate-400'}`}>Conflict Register</button>
                                    <button onClick={() => setTemplateSubTab('invoicePricing')} className={`flex-1 md:flex-none px-4 py-1.5 text-[12px] font-bold rounded-md transition-all ${templateSubTab === 'invoicePricing' ? 'bg-white dark:bg-slate-700 shadow-sm text-pink-600 dark:text-pink-400' : 'text-slate-500 dark:text-slate-400'}`}>Invoice Pricing</button>
                                    <button onClick={() => setTemplateSubTab('emailTemplates')} className={`flex-1 md:flex-none px-4 py-1.5 text-[12px] font-bold rounded-md transition-all ${templateSubTab === 'emailTemplates' ? 'bg-white dark:bg-slate-700 shadow-sm text-pink-600 dark:text-pink-400' : 'text-slate-500 dark:text-slate-400'}`}>Email Templates</button>
                                </div>
                            </div>

                            {templateSubTab === 'bc' && (
                                <div className="space-y-2 animate-in fade-in duration-300">
                                    {renderDocxCard('noiCoverLetter', 'NOI Cover Letter')}
                                    {renderDocxCard('responseForm', 'Response Form')}
                                    {renderDocxCard('debtCollectionFlowchart', 'Debt Collection Flowchart')}
                                    {renderDocxCard('noticeOfDelegation', 'Notice of Delegation')}
                                    {renderDocxCard('aigAssociationLiabilityBc', 'AIG Association Liability Form')}
                                </div>
                            )}

                            {templateSubTab === 'isoc' && (
                                <div className="space-y-2 animate-in fade-in duration-300">
                                    {renderDocxCard('noiCoverLetterIsoc', 'NOI Cover Letter')}
                                    {renderDocxCard('responseFormIsoc', 'Response Form')}
                                    {renderDocxCard('debtCollectionFlowchartIsoc', 'Debt Collection Flowchart')}
                                    {renderDocxCard('declarationFormIsoc', 'Declaration Form - Financial Statement')}
                                    {renderDocxCard('aigAssociationLiabilityIsoc', 'AIG Association Liability Form')}
                                </div>
                            )}

                            {templateSubTab === 'disclosure' && (
                                <div className="space-y-2 animate-in fade-in duration-300">
                                    {renderDocxCard('s146', 'S146 Disclosure')}
                                    {renderDocxCard('s147', 'S147 Disclosure')}
                                    {renderDocxCard('cpl', 'CPL Template')}
                                </div>
                            )}

                            {templateSubTab === 'conflict' && (
                                <div className="space-y-4 animate-in fade-in duration-300">
                                    <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border dark:border-slate-800 shadow-sm space-y-4">
                                        <div className="flex items-start gap-3 border-b dark:border-slate-800 pb-4">
                                            <FileText size={20} className="text-pink-600 dark:text-pink-400 mt-0.5 shrink-0" />
                                            <div>
                                                <h3 className="font-bold text-sm dark:text-white">Conflict Register HTML Template</h3>
                                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">This HTML template is used when downloading the Conflict Register from a complex. Use <code className="bg-slate-100 dark:bg-slate-800 px-1 rounded text-pink-700 dark:text-pink-400">{'{{BC_NAME}}'}</code>, <code className="bg-slate-100 dark:bg-slate-800 px-1 rounded text-pink-700 dark:text-pink-400">{'{{BC_NUMBER}}'}</code>, <code className="bg-slate-100 dark:bg-slate-800 px-1 rounded text-pink-700 dark:text-pink-400">{'{{GENERATED_DATE}}'}</code>, and <code className="bg-slate-100 dark:bg-slate-800 px-1 rounded text-pink-700 dark:text-pink-400">{'{{CONFLICT_REGISTER_ROWS}}'}</code> merge tags.</p>
                                            </div>
                                        </div>
                                        <textarea
                                            className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-3 text-xs font-mono resize-y outline-none focus:ring-2 focus:ring-pink-500"
                                            rows={20}
                                            value={localConflictRegisterTemplate}
                                            onChange={e => setLocalConflictRegisterTemplate(e.target.value)}
                                        />
                                        <div className="flex justify-between items-center pt-2">
                                            <button
                                                onClick={() => setLocalConflictRegisterTemplate(DEFAULT_CONFLICT_REGISTER_TEMPLATE)}
                                                className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 underline transition-colors"
                                            >
                                                Reset to default
                                            </button>
                                            <button
                                                onClick={handleSaveSettings}
                                                className="bg-pink-600 hover:bg-pink-700 text-white px-6 py-2.5 rounded-xl font-bold text-sm flex items-center gap-2 shadow-lg transition-all"
                                            >
                                                <Save size={16} /> Save Template
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {templateSubTab === 'emailTemplates' && (
                                <div className="space-y-4 animate-in fade-in duration-300">
                                    <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border dark:border-slate-800 shadow-sm space-y-6">
                                        <div className="flex items-start gap-3 border-b dark:border-slate-800 pb-4">
                                            <Mail size={20} className="text-pink-600 dark:text-pink-400 mt-0.5 shrink-0" />
                                            <div>
                                                <h3 className="font-bold text-sm dark:text-white">Email Draft Templates</h3>
                                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Customise the default subject and body text for each email draft. Use merge tags like <code className="bg-slate-100 dark:bg-slate-800 px-1 rounded text-pink-700 dark:text-pink-400">{'{{BC_NAME}}'}</code> to insert live values — staff can still edit the text before copying.</p>
                                            </div>
                                        </div>
                                        {([
                                            {
                                                key: 'noticeOfDelegation' as const,
                                                label: 'Notice of Delegation',
                                                context: 'Document Preparation → Notice of Delegation → Email button',
                                                tags: ['{{BC_NUMBER}}', '{{BC_NAME}}', '{{ADDRESS}}', '{{MANAGER_NAME}}'],
                                            },
                                            {
                                                key: 'aigAssociationLiabilityBc' as const,
                                                label: 'AIG Association Liability — Body Corporate',
                                                context: 'Document Preparation → AIG Association Liability Form (BC) → Email button',
                                                tags: ['{{BC_NUMBER}}', '{{BC_NAME}}', '{{ADDRESS}}', '{{MANAGER_NAME}}', '{{APPROVED_BUDGET}}', '{{COMMITTEE_MEMBERS}}'],
                                            },
                                            {
                                                key: 'aigAssociationLiabilityIsoc' as const,
                                                label: 'AIG Association Liability — Incorporated Society',
                                                context: 'Document Preparation → AIG Association Liability Form (ISOC) → Email button',
                                                tags: ['{{BC_NUMBER}}', '{{BC_NAME}}', '{{ADDRESS}}', '{{MANAGER_NAME}}', '{{APPROVED_BUDGET}}', '{{COMMITTEE_MEMBERS}}'],
                                            },
                                            {
                                                key: 'meetingNotice' as const,
                                                label: 'Meeting Notice (AGM / EGM / SGM)',
                                                context: 'Complex → Meetings tab → Draft Meeting Email button',
                                                tags: ['{{BC_NUMBER}}', '{{BC_NAME}}', '{{MANAGER_NAME}}', '{{MEETING_TYPE}}', '{{MEETING_DATE}}', '{{MEETING_DAY}}', '{{MEETING_TIME}}', '{{VENUE}}', '{{NOI_RESPONSE_DUE_DATE}}'],
                                            },
                                        ] as const).map(({ key, label, context, tags }) => (
                                            <div key={key} className="border dark:border-slate-700 rounded-xl p-4 space-y-3">
                                                <div>
                                                    <p className="font-semibold text-sm dark:text-white">{label}</p>
                                                    <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">{context}</p>
                                                </div>
                                                <div className="space-y-1">
                                                    <p className="text-[12px] font-bold text-slate-500 dark:text-slate-400">Subject</p>
                                                    <input
                                                        type="text"
                                                        className="w-full bg-slate-50 dark:bg-slate-800 border dark:border-slate-700 rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-pink-500"
                                                        value={localEmailTemplates[key].subject}
                                                        onChange={e => setLocalEmailTemplates(prev => ({ ...prev, [key]: { ...prev[key], subject: e.target.value } }))}
                                                    />
                                                </div>
                                                <div className="space-y-1">
                                                    <p className="text-[12px] font-bold text-slate-500 dark:text-slate-400">Body</p>
                                                    <textarea
                                                        className="w-full bg-slate-50 dark:bg-slate-800 border dark:border-slate-700 rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-pink-500 resize-y min-h-[140px] leading-relaxed"
                                                        value={localEmailTemplates[key].body}
                                                        onChange={e => setLocalEmailTemplates(prev => ({ ...prev, [key]: { ...prev[key], body: e.target.value } }))}
                                                    />
                                                </div>
                                                <div className="flex flex-wrap gap-1.5 pt-1">
                                                    <span className="text-[12px] text-slate-500 dark:text-slate-400 font-semibold self-center">Tags:</span>
                                                    {tags.map(tag => (
                                                        <code key={tag} className="bg-slate-100 dark:bg-slate-800 text-pink-700 dark:text-pink-400 text-[12px] font-mono px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700">{tag}</code>
                                                    ))}
                                                </div>
                                                <div className="pt-1 flex justify-end gap-2">
                                                    <button
                                                        onClick={() => setLocalEmailTemplates(prev => ({ ...prev, [key]: DEFAULT_EMAIL_TEMPLATES[key] }))}
                                                        className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 underline transition-colors"
                                                    >
                                                        Reset to default
                                                    </button>
                                                </div>
                                            </div>
                                        ))}
                                        <button
                                            onClick={handleSaveEmailTemplates}
                                            disabled={savingEmailTemplates}
                                            className="w-full flex items-center justify-center gap-2 py-3 bg-pink-600 hover:bg-pink-700 text-white rounded-xl font-bold text-xs transition-all disabled:opacity-50"
                                        >
                                            {savingEmailTemplates ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                                            Save Email Templates
                                        </button>
                                    </div>
                                </div>
                            )}

                            {templateSubTab === 'invoicePricing' && (
                                <div className="animate-in fade-in duration-300">
                                    <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border dark:border-slate-800 shadow-sm space-y-6">
                                        <div className="flex items-start gap-3 border-b dark:border-slate-800 pb-4">
                                            <DollarSign size={20} className="text-pink-600 dark:text-pink-400 mt-0.5 shrink-0" />
                                            <div>
                                                <h3 className="font-bold text-sm dark:text-white">On-charge Invoice Pricing</h3>
                                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Configure the pricing tiers available when generating on-charge invoices for S146, S147, and CPL documents.</p>
                                            </div>
                                        </div>
                                        <div className="space-y-2">
                                            {localPricingTiers.map((tier, idx) => (
                                                <div key={tier.id} className="flex items-center gap-2 group">
                                                    <input
                                                        type="text"
                                                        className="flex-1 bg-slate-50 dark:bg-slate-800 border dark:border-slate-700 rounded-lg p-2 text-sm"
                                                        placeholder="Name (e.g. Standard S146)"
                                                        value={tier.name}
                                                        onChange={e => {
                                                            const next = [...localPricingTiers];
                                                            next[idx] = { ...next[idx], name: e.target.value };
                                                            setLocalPricingTiers(next);
                                                        }}
                                                    />
                                                    <div className="relative">
                                                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 text-sm">$</span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            step="0.01"
                                                            className="w-28 pl-7 bg-slate-50 dark:bg-slate-800 border dark:border-slate-700 rounded-lg p-2 text-sm"
                                                            placeholder="0.00"
                                                            value={tier.amountExclGst}
                                                            onChange={e => {
                                                                const next = [...localPricingTiers];
                                                                next[idx] = { ...next[idx], amountExclGst: parseFloat(e.target.value) || 0 };
                                                                setLocalPricingTiers(next);
                                                            }}
                                                        />
                                                    </div>
                                                    <span className="text-[12px] text-slate-500 dark:text-slate-400 font-bold whitespace-nowrap">+ GST</span>
                                                    <button
                                                        onClick={() => setLocalPricingTiers(localPricingTiers.filter((_, i) => i !== idx))}
                                                        className="p-2 text-slate-500 dark:text-slate-400 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-all"
                                                    >
                                                        <Trash2 size={16} />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                        <div className="flex gap-2">
                                            <input
                                                type="text"
                                                className="flex-1 bg-slate-50 dark:bg-slate-800 border dark:border-slate-700 rounded-lg p-2 text-sm"
                                                placeholder="New tier name (e.g. Standard S146)"
                                                value={newTierName}
                                                onChange={e => { setNewTierName(e.target.value); setTierAddError(''); }}
                                            />
                                            <div className="relative">
                                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 text-sm">$</span>
                                                <input
                                                    type="number"
                                                    min="0"
                                                    step="0.01"
                                                    className="w-28 pl-7 bg-slate-50 dark:bg-slate-800 border dark:border-slate-700 rounded-lg p-2 text-sm"
                                                    placeholder="0.00"
                                                    value={newTierAmount}
                                                    onChange={e => { setNewTierAmount(e.target.value); setTierAddError(''); }}
                                                />
                                            </div>
                                            <button
                                                onClick={() => {
                                                    if (!newTierName.trim()) { setTierAddError('Please enter a tier name.'); return; }
                                                    if (!newTierAmount || parseFloat(newTierAmount) <= 0) { setTierAddError('Please enter a valid amount greater than $0.'); return; }
                                                    setLocalPricingTiers([...localPricingTiers, { id: `tier_${Date.now()}`, name: newTierName.trim(), amountExclGst: parseFloat(newTierAmount) }]);
                                                    setNewTierName('');
                                                    setNewTierAmount('');
                                                    setTierAddError('');
                                                }}
                                                className="px-3 py-2 bg-pink-600 hover:bg-pink-700 text-white rounded-lg text-xs font-bold transition-all"
                                            >
                                                <Plus size={14} />
                                            </button>
                                        </div>
                                        {tierAddError && <p className="text-xs text-red-600 dark:text-red-400 font-medium">{tierAddError}</p>}
                                        <button
                                            onClick={async () => { setSavingTiers(true); await updateInvoicePricingTiers(localPricingTiers); setSavingTiers(false); }}
                                            disabled={savingTiers}
                                            className="w-full flex items-center justify-center gap-2 py-3 bg-pink-600 hover:bg-pink-700 text-white rounded-xl font-bold text-xs transition-all disabled:opacity-50"
                                        >
                                            {savingTiers ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                                            Save Pricing Tiers
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {activeTab === 'users' && (
                        <div className="space-y-4">
                            <div className="flex justify-between items-center">
                                <div className="relative w-full max-w-md"><Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" size={16} /><input type="text" placeholder="Search staff..." className="w-full pl-10 pr-4 py-2 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg text-sm" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} /></div>
                                <button onClick={() => {setEditingUser(null); setIsUserModalOpen(true);}} className="bg-pink-600 hover:bg-pink-700 text-white px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2"><UserPlus size={16} /> Add Staff</button>
                            </div>
                            <div className="bg-white dark:bg-slate-900 rounded-xl shadow-sm border dark:border-slate-800 overflow-hidden">
                                <table className="w-full text-left text-sm"><thead className="bg-slate-50 dark:bg-slate-800/50 text-xs font-bold text-slate-500 dark:text-slate-400"><tr><th className="px-6 py-4">Name</th><th className="px-6 py-4">Email</th><th className="px-6 py-4">Role</th><th className="px-6 py-4">Digest</th><th className="px-6 py-4 text-right">Actions</th></tr></thead><tbody className="divide-y dark:divide-slate-800">{filteredUsers.map((u) => (<tr key={u.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/50 transition-colors text-slate-600 dark:text-slate-400"><td className="px-6 py-4 font-bold text-slate-800 dark:text-white">{u.name}{u.title && <div className="text-[12px] text-slate-500 dark:text-slate-400 font-normal">{u.title}</div>}</td><td className="px-6 py-4">{u.email}</td><td className="px-6 py-4">{rolesLoaded ? (roles.find(r => r.id === u.role)?.name ?? u.role) : u.role}</td><td className="px-6 py-4">{rolesLoaded && roles.find(r => r.id === u.role)?.isManager ? (u.emailDigestEnabled ? <span className="inline-flex items-center gap-1 text-[12px] font-bold text-emerald-700 dark:text-emerald-400"><Bell size={11}/>On</span> : <span className="text-[12px] text-slate-500 dark:text-slate-400">Off</span>) : <span className="text-[12px] text-slate-500 dark:text-slate-400">—</span>}</td><td className="px-6 py-4 text-right flex items-center justify-end gap-1"><button onClick={() => {setEditingUser(u); setIsUserModalOpen(true);}} className="p-1.5 hover:text-pink-600 transition-colors" title="Edit"><Edit2 size={16}/></button><button onClick={() => setDeletingUser(u)} disabled={u.id === currentUser?.id} className="p-1.5 hover:text-red-500 transition-colors disabled:opacity-30 disabled:cursor-not-allowed" title={u.id === currentUser?.id ? 'Cannot delete your own account' : 'Delete user'}><Trash2 size={16}/></button></td></tr>))}</tbody></table>
                            </div>
                        </div>
                    )}

                    {activeTab === 'roles' && (
                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                            {/* Left column — role list */}
                            <div className="bg-white dark:bg-slate-900 rounded-xl shadow-sm border dark:border-slate-800 overflow-hidden self-start">
                                <div className="px-5 py-4 border-b dark:border-slate-800 flex items-center justify-between">
                                    <h2 className="text-xs font-bold text-slate-500 dark:text-slate-400 flex items-center gap-2"><Shield size={14} className="text-pink-600 dark:text-pink-400"/>Roles</h2>
                                    <span className="text-[12px] text-slate-500 dark:text-slate-400">{roles.length} role{roles.length !== 1 ? 's' : ''}</span>
                                </div>
                                {!rolesLoaded ? (
                                    <div className="flex items-center justify-center py-12 text-slate-500 dark:text-slate-400"><Loader2 size={20} className="animate-spin mr-2"/>Loading...</div>
                                ) : (
                                    <div className="divide-y dark:divide-slate-800">
                                        {roles.map(role => {
                                            const assignedCount = users.filter(u => u.role === role.id).length;
                                            const isSelected = selectedRoleId === role.id && !isNewRole;
                                            return (
                                                <div key={role.id} onClick={() => { setSelectedRoleId(role.id); setIsNewRole(false); }}
                                                    className={`px-5 py-4 cursor-pointer flex items-center justify-between gap-3 transition-colors ${isSelected ? 'bg-pink-50 dark:bg-pink-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'}`}>
                                                    <div className="min-w-0 flex-1">
                                                        <div className="font-semibold text-sm text-slate-800 dark:text-white truncate">{role.name}</div>
                                                        <div className="flex items-center gap-2 mt-0.5">
                                                            <span className={`text-[12px] font-bold px-1.5 py-0.5 rounded ${role.isSystem ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400' : 'bg-violet-50 dark:bg-violet-900/30 text-violet-600 dark:text-violet-400'}`}>{role.isSystem ? 'System' : 'Custom'}</span>
                                                            <span className="text-[12px] text-slate-500 dark:text-slate-400">{role.permissions.length} perm{role.permissions.length !== 1 ? 's' : ''}</span>
                                                            <span className="text-[12px] text-slate-500 dark:text-slate-400">{assignedCount} user{assignedCount !== 1 ? 's' : ''}</span>
                                                        </div>
                                                    </div>
                                                    {!role.isSystem && (
                                                        <button onClick={e => { e.stopPropagation(); handleDeleteRole(role.id); }}
                                                            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-red-500 transition-colors flex-shrink-0"
                                                            title={assignedCount > 0 ? 'Cannot delete — users assigned' : 'Delete role'}>
                                                            <Trash2 size={14}/>
                                                        </button>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                                <div className="px-5 py-4 border-t dark:border-slate-800">
                                    <button onClick={() => { setIsNewRole(true); setSelectedRoleId(null); setLocalRolePerms(new Set()); setLocalRoleIsManager(false); setNewRoleNameInput(''); }}
                                        className="w-full flex items-center justify-center gap-2 px-4 py-2 border border-dashed border-pink-300 dark:border-pink-800 text-pink-600 dark:text-pink-400 rounded-lg text-xs font-bold hover:bg-pink-50 dark:hover:bg-pink-950/20 transition-colors">
                                        <Plus size={14}/> New Role
                                    </button>
                                </div>
                            </div>

                            {/* Right column — permission editor */}
                            <div className="lg:col-span-2">
                                {!selectedRoleId && !isNewRole ? (
                                    <div className="bg-white dark:bg-slate-900 rounded-xl shadow-sm border dark:border-slate-800 flex flex-col items-center justify-center py-20 text-slate-500 dark:text-slate-400">
                                        <Shield size={32} className="mb-3 opacity-30"/>
                                        <p className="text-sm">Select a role to edit permissions</p>
                                    </div>
                                ) : (
                                    <div className="bg-white dark:bg-slate-900 rounded-xl shadow-sm border dark:border-slate-800 overflow-hidden">
                                        <div className="px-6 py-5 border-b dark:border-slate-800 flex items-center justify-between gap-4">
                                            <div className="flex-1 min-w-0">
                                                {isNewRole ? (
                                                    <div>
                                                        <label className="text-[12px] font-bold text-slate-500 dark:text-slate-400 block mb-1.5">Role Name</label>
                                                        <input type="text" value={newRoleNameInput} onChange={e => setNewRoleNameInput(e.target.value)}
                                                            placeholder="e.g. Senior Manager" autoFocus
                                                            className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg px-3 py-2 text-sm font-semibold"/>
                                                        {newRoleNameInput.trim() && (
                                                            <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-1">ID: {newRoleNameInput.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')}</p>
                                                        )}
                                                    </div>
                                                ) : (
                                                    <div>
                                                        <div className="text-lg font-bold text-slate-800 dark:text-white">{roles.find(r => r.id === selectedRoleId)?.name}</div>
                                                        {roles.find(r => r.id === selectedRoleId)?.isSystem && (
                                                            <div className="flex items-center gap-1.5 text-[12px] text-slate-500 dark:text-slate-400 mt-0.5"><Lock size={10}/>System role — name and ID are fixed</div>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                            <div className="flex items-center gap-4 flex-shrink-0">
                                                <label className="flex items-center gap-2 cursor-pointer">
                                                    <span className="text-xs text-slate-500 dark:text-slate-400">Is Manager</span>
                                                    <button type="button" onClick={() => setLocalRoleIsManager(v => !v)}
                                                        className={`relative w-9 h-5 rounded-full transition-colors ${localRoleIsManager ? 'bg-pink-600' : 'bg-slate-200 dark:bg-slate-700'}`}>
                                                        <span className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${localRoleIsManager ? 'translate-x-4' : ''}`}/>
                                                    </button>
                                                </label>
                                                {isNewRole && (
                                                    <button onClick={() => { setIsNewRole(false); setSelectedRoleId(null); }} className="text-slate-500 dark:text-slate-400 hover:text-slate-600 transition-colors p-1"><X size={16}/></button>
                                                )}
                                            </div>
                                        </div>

                                        <div className="p-6 space-y-6">
                                            {PERMISSION_CATEGORIES.map(cat => (
                                                <div key={cat.label}>
                                                    <div className="text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-3">{cat.label}</div>
                                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                                        {cat.keys.map(key => (
                                                            <label key={key} className="flex items-center gap-3 p-3 rounded-lg border dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer transition-colors">
                                                                <input type="checkbox" checked={localRolePerms.has(key)} onChange={e => {
                                                                    const next = new Set(localRolePerms);
                                                                    if (e.target.checked) next.add(key); else next.delete(key);
                                                                    setLocalRolePerms(next);
                                                                }} className="rounded text-pink-600 dark:text-pink-400 flex-shrink-0"/>
                                                                <span className="text-sm text-slate-700 dark:text-slate-300">{PERMISSION_LABELS[key]}</span>
                                                            </label>
                                                        ))}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>

                                        <div className="px-6 py-4 border-t dark:border-slate-800 flex items-center justify-between">
                                            <p className="text-[12px] text-slate-500 dark:text-slate-400 italic">Changes take effect on next login.</p>
                                            <button onClick={handleSaveRole} disabled={roleSaving || (isNewRole && !newRoleNameInput.trim())}
                                                className="flex items-center gap-2 px-5 py-2.5 bg-pink-600 hover:bg-pink-700 text-white text-xs font-bold rounded-xl shadow-sm transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                                                {roleSaving ? <Loader2 size={14} className="animate-spin"/> : <Save size={14}/>}
                                                {isNewRole ? 'Create Role' : 'Save Changes'}
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {activeTab === 'meetings' && (
                        <div className="space-y-6 pb-24">
                            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border dark:border-slate-800 shadow-sm space-y-4">
                                <h2 className="text-sm font-bold flex items-center gap-2 border-b dark:border-slate-800 pb-4">
                                    <ClipboardCheck size={18} className="text-pink-600 dark:text-pink-400" /> Meeting Venues
                                </h2>
                                <p className="text-xs text-slate-500 dark:text-slate-400">These venues appear as dropdown options when scheduling a meeting.</p>
                                <div className="space-y-2">
                                    {localVenues.map((venue, idx) => (
                                        <div key={idx} className="flex items-center gap-3 bg-slate-50 dark:bg-slate-800 p-3 rounded-xl border dark:border-slate-700">
                                            <input
                                                type="text"
                                                className="flex-1 bg-white dark:bg-slate-900 border dark:border-slate-700 rounded-lg p-2 text-sm"
                                                value={venue}
                                                onChange={(e) => {
                                                    const next = [...localVenues];
                                                    next[idx] = e.target.value;
                                                    setLocalVenues(next);
                                                }}
                                            />
                                            <button
                                                onClick={() => setLocalVenues(localVenues.filter((_, i) => i !== idx))}
                                                className="p-2 text-slate-500 dark:text-slate-400 hover:text-red-500 transition-colors"
                                            >
                                                <Trash2 size={16} />
                                            </button>
                                        </div>
                                    ))}
                                </div>
                                <div className="flex gap-2">
                                    <input
                                        type="text"
                                        className="flex-1 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm"
                                        placeholder="New venue name..."
                                        value={newVenueInput}
                                        onChange={e => setNewVenueInput(e.target.value)}
                                        onKeyDown={e => {
                                            if (e.key === 'Enter' && newVenueInput.trim()) {
                                                setLocalVenues([...localVenues, newVenueInput.trim()]);
                                                setNewVenueInput('');
                                            }
                                        }}
                                    />
                                    <button
                                        onClick={() => {
                                            if (newVenueInput.trim()) {
                                                setLocalVenues([...localVenues, newVenueInput.trim()]);
                                                setNewVenueInput('');
                                            }
                                        }}
                                        className="px-4 py-2 bg-pink-600 hover:bg-pink-700 text-white rounded-xl text-sm font-bold transition-colors flex items-center gap-2"
                                    >
                                        <Plus size={16} /> Add
                                    </button>
                                </div>
                            </div>

                            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border dark:border-slate-800 shadow-sm space-y-4">
                                <div className="flex items-center justify-between border-b dark:border-slate-800 pb-4">
                                    <h2 className="text-sm font-bold flex items-center gap-2">
                                        <Calendar size={18} className="text-pink-600 dark:text-pink-400" /> Meeting Date Defaults
                                    </h2>
                                    <div className="flex rounded-lg overflow-hidden border dark:border-slate-700 text-xs font-bold">
                                        <button onClick={() => setMeetingDateTab('bc')} className={`px-4 py-1.5 transition-colors ${meetingDateTab === 'bc' ? 'bg-pink-600 text-white' : 'text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'}`}>Body Corporate</button>
                                        <button onClick={() => setMeetingDateTab('rs')} className={`px-4 py-1.5 transition-colors border-l dark:border-slate-700 ${meetingDateTab === 'rs' ? 'bg-pink-600 text-white' : 'text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'}`}>Resident Society</button>
                                    </div>
                                </div>
                                <p className="text-xs text-slate-500 dark:text-slate-400">Default notice periods used for all complexes. Override for individual complexes in the complex Details tab.</p>
                                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                                    {([
                                        { key: 'noiPreferDays', label: 'NOI Preferred (days before)' },
                                        { key: 'noiDeadlineDays', label: 'NOI Deadline (days before)' },
                                        { key: 'nomPreferDays', label: 'NOM Preferred (days before)' },
                                        { key: 'nomDeadlineDays', label: 'NOM Deadline (days before)' },
                                        { key: 'minutesPreferDays', label: 'Minutes Preferred (days after)' },
                                        { key: 'minutesDeadlineDays', label: 'Minutes Deadline (days after)' },
                                    ] as { key: keyof MeetingDateSettings; label: string }[]).map(({ key, label }) => (
                                        <div key={key}>
                                            <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">{label}</label>
                                            <input
                                                type="number"
                                                min={1}
                                                className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm"
                                                value={localMeetingDateSettings[meetingDateTab][key]}
                                                onChange={e => {
                                                    const val = parseInt(e.target.value) || 1;
                                                    setLocalMeetingDateSettings(prev => ({
                                                        ...prev,
                                                        [meetingDateTab]: { ...prev[meetingDateTab], [key]: val }
                                                    }));
                                                }}
                                            />
                                        </div>
                                    ))}
                                </div>
                                <div className="mt-4 grid grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">NOI Response Due Time (default)<FieldHint text="The default time of day that responses to the Notice of Intention are due. Shown on the meeting card and used for overdue calculations. Can be overridden per meeting." /></label>
                                        <input
                                            type="time"
                                            className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm font-mono"
                                            value={localMeetingDateSettings[meetingDateTab].noiResponseDueTime || ''}
                                            onChange={e => setLocalMeetingDateSettings(prev => ({
                                                ...prev,
                                                [meetingDateTab]: { ...prev[meetingDateTab], noiResponseDueTime: e.target.value }
                                            }))}
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Reminder Days Before (default)<FieldHint text="How many working days before the NOI response due date to show a reminder. Can be overridden per meeting." /></label>
                                        <input
                                            type="number"
                                            min={0}
                                            max={30}
                                            className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm font-mono"
                                            value={localMeetingDateSettings[meetingDateTab].noiResponseReminderDays ?? 2}
                                            onChange={e => setLocalMeetingDateSettings(prev => ({
                                                ...prev,
                                                [meetingDateTab]: { ...prev[meetingDateTab], noiResponseReminderDays: parseInt(e.target.value) || 0 }
                                            }))}
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* Financial Statement Defaults */}
                            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border dark:border-slate-800 shadow-sm space-y-4">
                                <div className="border-b dark:border-slate-800 pb-4">
                                    <h2 className="text-sm font-bold flex items-center gap-2">
                                        <FileText size={18} className="text-pink-600 dark:text-pink-400" /> Financial Statement Defaults
                                    </h2>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">Default lead time for financial statement preparation after FYE. Managers can override this per-complex when starting the AGM process.</p>
                                </div>
                                <div className="flex items-center gap-4">
                                    <label className="text-sm font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">Financials needed within</label>
                                    <input
                                        type="number"
                                        min={1}
                                        max={26}
                                        value={localFinancialLeadWeeks}
                                        onChange={e => setLocalFinancialLeadWeeks(Math.max(1, parseInt(e.target.value) || 3))}
                                        className="w-24 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm text-center"
                                    />
                                    <label className="text-sm text-slate-500 dark:text-slate-400">weeks of FYE</label>
                                </div>
                                <p className="text-xs text-slate-500 dark:text-slate-400 italic">
                                    When a manager starts an AGM process, the "Financials Needed By" date will default to FYE + {localFinancialLeadWeeks} week{localFinancialLeadWeeks !== 1 ? 's' : ''}.
                                </p>
                            </div>

                            {/* Post-Meeting Update Fields */}
                            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border dark:border-slate-800 shadow-sm space-y-4">
                                <div className="border-b dark:border-slate-800 pb-4">
                                    <h2 className="text-sm font-bold flex items-center gap-2">
                                        <CheckCircle2 size={18} className="text-pink-600 dark:text-pink-400" /> Post-Meeting Update Fields
                                    </h2>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">Fields staff fill in once all checklist items are ticked. Each value is saved directly to the complex record.</p>
                                </div>
                                <div className="space-y-2">
                                    {localPostMeetingFields.map((field, idx) => (
                                        <div key={field.id} className="flex items-center gap-3 p-3 bg-slate-50 dark:bg-slate-800/50 border dark:border-slate-700 rounded-xl">
                                            <span className="flex-1 text-sm font-medium dark:text-white">{field.label}</span>
                                            <span className="text-[12px] font-mono text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-700 px-2 py-0.5 rounded hidden sm:block">{field.fieldKey}</span>
                                            {field.required && (
                                                <span className="text-[12px] font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/40 px-2 py-0.5 rounded">Required</span>
                                            )}
                                            <button
                                                onClick={() => {
                                                    const updated = [...localPostMeetingFields];
                                                    updated[idx] = { ...field, required: !field.required };
                                                    setLocalPostMeetingFields(updated);
                                                }}
                                                className="text-[12px] text-slate-500 dark:text-slate-400 hover:text-pink-600 underline transition-colors whitespace-nowrap"
                                            >
                                                {field.required ? 'Make optional' : 'Make required'}
                                            </button>
                                            <button
                                                onClick={() => setLocalPostMeetingFields(localPostMeetingFields.filter((_, i) => i !== idx))}
                                                className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                                            >
                                                <Trash2 size={14} />
                                            </button>
                                        </div>
                                    ))}
                                    {localPostMeetingFields.length === 0 && (
                                        <p className="text-xs text-slate-500 dark:text-slate-400 italic py-2">No fields configured. Add one below.</p>
                                    )}
                                </div>
                                <div className="flex gap-2 pt-2 border-t dark:border-slate-800">
                                    <select
                                        value={newPmfFieldKey}
                                        onChange={e => setNewPmfFieldKey(e.target.value)}
                                        className="flex-1 border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-sm outline-none focus:ring-1 focus:ring-pink-500"
                                    >
                                        <option value="">— Select a field to add —</option>
                                        {POST_MEETING_FIELD_OPTIONS.filter(o => !localPostMeetingFields.some(f => f.fieldKey === o.fieldKey)).map(o => (
                                            <option key={o.fieldKey} value={o.fieldKey}>{o.label}</option>
                                        ))}
                                    </select>
                                    <button
                                        onClick={() => {
                                            const opt = POST_MEETING_FIELD_OPTIONS.find(o => o.fieldKey === newPmfFieldKey);
                                            if (!opt) return;
                                            setLocalPostMeetingFields([...localPostMeetingFields, { id: `pmf_${Date.now()}`, label: opt.label, fieldKey: opt.fieldKey }]);
                                            setNewPmfFieldKey('');
                                        }}
                                        disabled={!newPmfFieldKey}
                                        className="px-4 py-2.5 bg-pink-600 hover:bg-pink-700 text-white rounded-xl font-bold text-sm disabled:opacity-40 transition-all whitespace-nowrap"
                                    >
                                        + Add
                                    </button>
                                </div>
                            </div>

                            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border dark:border-slate-800 shadow-sm space-y-8">
                                <div className="flex items-center justify-between border-b dark:border-slate-800 pb-4">
                                    <h2 className="text-sm font-bold flex items-center gap-2">
                                        <ClipboardCheck size={18} className="text-pink-600 dark:text-pink-400" /> Master Meeting Checklists
                                    </h2>
                                    <div className="flex rounded-lg overflow-hidden border dark:border-slate-700 text-xs font-bold">
                                        <button onClick={() => setChecklistType('bc')} className={`px-4 py-1.5 transition-colors ${checklistType === 'bc' ? 'bg-pink-600 text-white' : 'text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'}`}>Body Corporate</button>
                                        <button onClick={() => setChecklistType('rs')} className={`px-4 py-1.5 transition-colors border-l dark:border-slate-700 ${checklistType === 'rs' ? 'bg-pink-600 text-white' : 'text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'}`}>Resident Society</button>
                                    </div>
                                </div>

                                {(['NOI', 'NOM', 'PRIOR_TO_MEETING', 'AFTER_MEETING'] as const).map(stage => {
                                    const stageLabel = { NOI: 'NOI', NOM: 'NOM', PRIOR_TO_MEETING: 'Prior to Meeting', AFTER_MEETING: 'After Meeting' }[stage];
                                    return (
                                    <div key={stage} className="space-y-4">
                                        <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400 flex items-center justify-between">
                                            <span>Stage: {stageLabel}</span>
                                        </h3>
                                        <div className="space-y-2">
                                            <div className="flex items-center gap-3 px-3 pb-1">
                                                <span className="w-4 shrink-0" />
                                                <span className="flex-1 text-[12px] font-bold text-slate-500 dark:text-slate-400">Task Label</span>
                                                <span className="w-20 text-[12px] font-bold text-slate-500 dark:text-slate-400 text-center shrink-0">{stage === 'AFTER_MEETING' ? 'Days After Mtg' : 'Days Before Mtg'}</span>
                                                <span className="w-8 shrink-0" />
                                            </div>
                                            {localChecklists[checklistType][stage].map((item, idx) => {
                                                const isDragOver = checklistDrag?.stage === stage && checklistDrag.overIdx === idx && checklistDrag.fromIdx !== idx;
                                                const isDragging = checklistDrag?.stage === stage && checklistDrag.fromIdx === idx;
                                                return (
                                                <div
                                                    key={item.id}
                                                    draggable
                                                    onDragStart={() => setChecklistDrag({ stage, fromIdx: idx, overIdx: idx })}
                                                    onDragOver={(e) => { e.preventDefault(); setChecklistDrag(prev => prev ? { ...prev, overIdx: idx } : null); }}
                                                    onDrop={() => {
                                                        if (!checklistDrag || checklistDrag.stage !== stage) return;
                                                        const { fromIdx, overIdx } = checklistDrag;
                                                        if (fromIdx === overIdx) { setChecklistDrag(null); return; }
                                                        const next = { ...localChecklists };
                                                        const stageItems = [...next[checklistType][stage]];
                                                        const [moved] = stageItems.splice(fromIdx, 1);
                                                        stageItems.splice(overIdx, 0, moved);
                                                        next[checklistType] = { ...next[checklistType], [stage]: stageItems };
                                                        setLocalChecklists(next);
                                                        setChecklistDrag(null);
                                                    }}
                                                    onDragEnd={() => setChecklistDrag(null)}
                                                    className={`flex items-center gap-3 bg-slate-50 dark:bg-slate-800 p-3 rounded-xl border dark:border-slate-700 group transition-all
                                                        ${isDragging ? 'opacity-40' : ''}
                                                        ${isDragOver ? 'border-pink-400 dark:border-pink-500 ring-1 ring-pink-300' : ''}`}
                                                >
                                                    <span className="cursor-grab text-slate-500 dark:text-slate-400 hover:text-slate-400 shrink-0 active:cursor-grabbing">
                                                        <GripVertical size={16} />
                                                    </span>
                                                    <input
                                                        type="text"
                                                        className="flex-1 bg-white dark:bg-slate-900 border dark:border-slate-700 rounded-lg p-2 text-sm"
                                                        value={item.label}
                                                        onChange={(e) => {
                                                            const next = { ...localChecklists };
                                                            const stageItems = [...next[checklistType][stage]];
                                                            stageItems[idx] = { ...stageItems[idx], label: e.target.value };
                                                            next[checklistType] = { ...next[checklistType], [stage]: stageItems };
                                                            setLocalChecklists(next);
                                                        }}
                                                    />
                                                    <input
                                                        type="number"
                                                        min={0}
                                                        placeholder="—"
                                                        title={stage === 'AFTER_MEETING' ? 'Days after meeting date — item appears in reminders when within 7 days of due date' : 'Days before meeting date — item appears in Upcoming Actions (7 days prior) and Critical Alerts (1 day prior)'}
                                                        className="w-20 shrink-0 bg-white dark:bg-slate-900 border dark:border-slate-700 rounded-lg p-2 text-sm text-center"
                                                        value={item.dueDaysBeforeMeeting ?? ''}
                                                        onChange={(e) => {
                                                            const next = { ...localChecklists };
                                                            const stageItems = [...next[checklistType][stage]];
                                                            stageItems[idx] = { ...stageItems[idx], dueDaysBeforeMeeting: e.target.value ? parseInt(e.target.value) : undefined };
                                                            next[checklistType] = { ...next[checklistType], [stage]: stageItems };
                                                            setLocalChecklists(next);
                                                        }}
                                                    />
                                                    <button
                                                        onClick={() => {
                                                            const next = { ...localChecklists };
                                                            next[checklistType] = { ...next[checklistType], [stage]: next[checklistType][stage].filter((_, i) => i !== idx) };
                                                            setLocalChecklists(next);
                                                        }}
                                                        className="p-2 text-slate-500 dark:text-slate-400 hover:text-red-500 transition-colors"
                                                    >
                                                        <Trash2 size={16} />
                                                    </button>
                                                </div>
                                                );
                                            })}
                                            <button
                                                onClick={() => {
                                                    const next = { ...localChecklists };
                                                    next[checklistType] = { ...next[checklistType], [stage]: [...next[checklistType][stage], { id: `${checklistType}_${stage.toLowerCase()}_${Date.now()}`, label: 'New Requirement' }] };
                                                    setLocalChecklists(next);
                                                }}
                                                className="w-full py-2 border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-xl text-slate-500 dark:text-slate-400 hover:text-pink-600 transition-all font-bold text-[12px]"
                                            >
                                                <PlusCircle size={14} className="inline mr-1" /> Add requirement to {stageLabel}
                                            </button>
                                        </div>
                                    </div>
                                    );
                                })}
                            </div>
                            <div className="sticky bottom-0 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-t dark:border-slate-800 py-4 flex justify-end gap-3 -mx-6 px-6 mt-6 rounded-b-xl">
                                <p className="text-[12px] font-bold text-amber-700 dark:text-amber-400 flex items-center gap-1.5 flex-1"><AlertCircle size={13} /> Remember to save your meeting configuration changes.</p>
                                <button onClick={handleSaveSettings} className="bg-pink-600 hover:bg-pink-700 text-white px-6 py-2.5 rounded-xl font-bold text-sm flex items-center gap-2 shadow-lg transition-all"><Save size={16} /> Save Meetings Config</button>
                            </div>
                        </div>
                    )}

                    {activeTab === 'diagnostics' && (
                        <div className="space-y-6">
                            <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                                {[
                                    { label: 'Total Complexes', val: complexes.length, icon: <Building />, color: 'pink' },
                                    { label: 'System Users', val: users.length, icon: <Users />, color: 'blue' },
                                    { label: 'Active Contractors', val: contractors.length, icon: <HardHat />, color: 'emerald' },
                                    { label: 'Log Entries', val: filteredComplexes.reduce((acc, c) => acc + (c.meetings?.length || 0), 0), icon: <Activity />, color: 'amber' }
                                ].map((stat, i) => (
                                    <div key={i} className="bg-white dark:bg-slate-900 p-6 rounded-xl border dark:border-slate-800 shadow-sm">
                                        <div className="flex items-center gap-4">
                                            <div className={`p-2 rounded-lg bg-${stat.color}-50 text-${stat.color}-600 dark:bg-${stat.color}-950/30`}>{stat.icon}</div>
                                            <div>
                                                <p className="text-[12px] text-slate-500 dark:text-slate-400 font-bold">{stat.label}</p>
                                                <p className="text-xl font-bold dark:text-white">{stat.val}</p>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>

                            <div className="bg-white dark:bg-slate-900 p-8 rounded-2xl border dark:border-slate-800 shadow-sm space-y-6">
                                <h2 className="text-sm font-bold flex items-center gap-2 text-red-600 dark:text-red-400">
                                    <AlertTriangle size={18} /> Danger Zone
                                </h2>
                                <p className="text-sm text-slate-500 dark:text-slate-400">System initialization and destructive actions. Use with extreme caution.</p>
                                <div className="p-6 bg-red-50 dark:bg-red-950/20 border border-red-100 dark:border-red-900/30 rounded-2xl flex flex-col sm:flex-row justify-between items-center gap-4">
                                    <div>
                                        <h3 className="font-bold text-red-700 dark:text-red-400">Initialize / Reset System Data</h3>
                                        <p className="text-xs text-red-600/70">Wipes current configuration and restores factory default data and templates.</p>
                                    </div>
                                    <button 
                                        onClick={async () => {
                                            if (await confirm({ title: 'Reset the portal settings?', message: 'This overwrites the portal settings and adds demo data. It cannot be undone.', confirmLabel: 'Reset', danger: true })) {
                                                initializeDummyData();
                                            }
                                        }}
                                        className="bg-red-600 hover:bg-red-700 text-white px-6 py-2.5 rounded-xl font-bold text-xs shadow-lg flex items-center gap-2 transition-all"
                                    >
                                        <Database size={16} /> Reset Database
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}
                    {activeTab === 'data' && (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

                            {/* CSV */}
                            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border dark:border-slate-800 shadow-sm space-y-5">
                                <h2 className="text-sm font-bold flex items-center gap-2">
                                    <FileText size={18} className="text-pink-600 dark:text-pink-400" /> Complex Data — CSV
                                </h2>
                                <p className="text-xs text-slate-500 dark:text-slate-400">Export all complex details to a spreadsheet. Edit values or add new rows, then re-upload. Existing records are matched by ID (or BC Number as fallback). New rows without an ID are created. All fields including BC Number are editable on update.</p>

                                <div>
                                    <p className="text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-2">Export</p>
                                    <button onClick={handleCsvExport} className="flex items-center gap-2 px-4 py-2.5 bg-pink-600 hover:bg-pink-700 text-white text-xs font-bold rounded-xl transition-colors">
                                        <Download size={14} /> Download Complexes CSV
                                    </button>
                                    <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-1.5">{complexes.length} complexes · {CSV_COLUMNS.length + 1} columns (incl. ID)</p>
                                </div>

                                <div className="border-t dark:border-slate-800 pt-5 space-y-3">
                                    <p className="text-[12px] font-bold text-slate-500 dark:text-slate-400">Import / Update</p>
                                    <label className="flex items-center justify-center gap-2 w-full p-3 border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-xl cursor-pointer hover:border-pink-500 hover:bg-pink-50 dark:hover:bg-pink-900/10 transition-all">
                                        <Upload size={15} className="text-slate-500 dark:text-slate-400" />
                                        <span className="text-xs font-bold text-slate-500 dark:text-slate-400">Choose CSV File</span>
                                        <input type="file" accept=".csv" className="hidden" onChange={handleCsvImportFile} />
                                    </label>

                                    {csvErrors.length > 0 && (
                                        <div className="p-3 bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900/30 rounded-xl space-y-1">
                                            {csvErrors.map((err, i) => <p key={i} className="text-xs text-red-600 dark:text-red-400">{err}</p>)}
                                        </div>
                                    )}
                                    {csvSuccess && (
                                        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/30 rounded-xl">
                                            <p className="text-xs text-emerald-700 dark:text-emerald-400 font-bold">{csvSuccess}</p>
                                        </div>
                                    )}
                                    {csvPreview !== null && csvPreview.length === 0 && csvNewRows.length === 0 && csvDuplicates.length === 0 && !csvErrors.length && (
                                        <p className="text-xs text-slate-500 dark:text-slate-400 italic">No changes or new complexes detected in uploaded CSV.</p>
                                    )}
                                    {csvPreview !== null && (csvPreview.length > 0 || csvNewRows.length > 0 || csvDuplicates.length > 0) && (
                                        <div className="space-y-4">

                                            {/* Updates section */}
                                            {csvPreview.length > 0 && (
                                                <div className="space-y-2">
                                                    <div className="flex items-center justify-between">
                                                        <p className="text-[12px] font-bold text-slate-500 dark:text-slate-400">Updates ({csvPreview.length})</p>
                                                        <button onClick={() => setCsvSelectedIds(csvSelectedIds.size === csvPreview.length ? new Set() : new Set(csvPreview.map(r => r.id)))} className="text-[12px] font-bold text-pink-600 dark:text-pink-400 hover:underline">
                                                            {csvSelectedIds.size === csvPreview.length ? 'Deselect All' : 'Select All'}
                                                        </button>
                                                    </div>
                                                    <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
                                                        {csvPreview.map(row => {
                                                            const isSelected = csvSelectedIds.has(row.id);
                                                            return (
                                                                <div key={row.id} className={`rounded-xl p-3 border transition-all ${isSelected ? 'bg-slate-50 dark:bg-slate-800 border-transparent' : 'bg-white dark:bg-slate-900/50 border-slate-200 dark:border-slate-700 opacity-50'}`}>
                                                                    <label className="flex items-start gap-2.5 cursor-pointer">
                                                                        <input type="checkbox" checked={isSelected} onChange={(e) => { const next = new Set(csvSelectedIds); if (e.target.checked) next.add(row.id); else next.delete(row.id); setCsvSelectedIds(next); }} className="mt-0.5 accent-pink-600 shrink-0" />
                                                                        <div className="flex-1 min-w-0">
                                                                            <p className="text-xs font-bold text-slate-700 dark:text-slate-300">{row.name} <span className="font-normal text-slate-500 dark:text-slate-400">· {row.bcNumber}</span></p>
                                                                            <div className="mt-1.5 space-y-1">
                                                                                {row.changes.map(ch => (
                                                                                    <div key={ch.field} className="flex items-baseline gap-1.5 text-[12px]">
                                                                                        <span className="text-slate-500 dark:text-slate-400 shrink-0 w-36 truncate">{ch.field}</span>
                                                                                        <span className="text-red-600 dark:text-red-400 line-through shrink-0">{ch.oldValue}</span>
                                                                                        <span className="text-slate-500 dark:text-slate-400 shrink-0">→</span>
                                                                                        <span className="text-emerald-700 dark:text-emerald-400">{ch.newValue}</span>
                                                                                    </div>
                                                                                ))}
                                                                            </div>
                                                                        </div>
                                                                    </label>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            )}

                                            {/* New complexes section */}
                                            {csvNewRows.length > 0 && (
                                                <div className="space-y-2">
                                                    <div className="flex items-center justify-between">
                                                        <p className="text-[12px] font-bold text-slate-500 dark:text-slate-400">New Complexes ({csvNewRows.length})</p>
                                                        <button onClick={() => setCsvSelectedNewIds(csvSelectedNewIds.size === csvNewRows.length ? new Set() : new Set(csvNewRows.map(r => r.tempId)))} className="text-[12px] font-bold text-pink-600 dark:text-pink-400 hover:underline">
                                                            {csvSelectedNewIds.size === csvNewRows.length ? 'Deselect All' : 'Select All'}
                                                        </button>
                                                    </div>
                                                    <div className="max-h-48 overflow-y-auto space-y-2 pr-1">
                                                        {csvNewRows.map(row => {
                                                            const isSelected = csvSelectedNewIds.has(row.tempId);
                                                            return (
                                                                <div key={row.tempId} className={`rounded-xl p-3 border transition-all ${isSelected ? 'bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/30' : 'bg-white dark:bg-slate-900/50 border-slate-200 dark:border-slate-700 opacity-50'}`}>
                                                                    <label className="flex items-start gap-2.5 cursor-pointer">
                                                                        <input type="checkbox" checked={isSelected} onChange={(e) => { const next = new Set(csvSelectedNewIds); if (e.target.checked) next.add(row.tempId); else next.delete(row.tempId); setCsvSelectedNewIds(next); }} className="mt-0.5 accent-pink-600 shrink-0" />
                                                                        <div className="flex-1 min-w-0">
                                                                            <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400">{row.name || '(no name)'}</p>
                                                                            <p className="text-[12px] text-slate-500 dark:text-slate-400">{row.bcNumber && `BC: ${row.bcNumber}`}{row.address && ` · ${row.address}`}</p>
                                                                        </div>
                                                                        <span className="text-[12px] font-bold bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-400 px-1.5 py-0.5 rounded shrink-0">New</span>
                                                                    </label>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            )}

                                            {/* Duplicates section */}
                                            {csvDuplicates.length > 0 && (
                                                <div className="space-y-2">
                                                    <p className="text-[12px] font-bold text-amber-700 dark:text-amber-400">Duplicate Warnings ({csvDuplicates.length}) — Skipped</p>
                                                    <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                                                        {csvDuplicates.map((d, i) => (
                                                            <div key={i} className="rounded-xl p-3 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/30">
                                                                <p className="text-xs font-bold text-amber-700 dark:text-amber-400">Row {d.rowNum}: {d.csvName} <span className="font-normal">({d.csvBcNumber})</span></p>
                                                                <p className="text-[12px] text-amber-700 dark:text-amber-400 mt-0.5">{d.matchField} matches existing: {d.matchedName} ({d.matchedBcNumber})</p>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}

                                            <button
                                                onClick={handleApplyCsvChanges}
                                                disabled={csvImporting || (csvSelectedIds.size === 0 && csvSelectedNewIds.size === 0)}
                                                className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition-colors"
                                            >
                                                {csvImporting ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                                                Apply ({csvSelectedIds.size} update{csvSelectedIds.size !== 1 ? 's' : ''}{csvSelectedNewIds.size > 0 ? ` · ${csvSelectedNewIds.size} new` : ''})
                                            </button>
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* One-time migration */}
                            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border dark:border-slate-800 shadow-sm space-y-4 lg:col-span-2">
                                <h2 className="text-sm font-bold flex items-center gap-2">
                                    <Wrench size={18} className="text-pink-600 dark:text-pink-400" /> Data Migrations
                                </h2>
                                <div className="flex items-start justify-between gap-4 p-4 bg-slate-50 dark:bg-slate-800 rounded-xl border dark:border-slate-700">
                                    <div>
                                        <p className="text-sm font-bold dark:text-white">Consolidate insurance valuer field</p>
                                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Copies any data stored in the old <code className="bg-slate-200 dark:bg-slate-700 px-1 rounded text-[12px]">lastInsuranceValuer</code> field into <code className="bg-slate-200 dark:bg-slate-700 px-1 rounded text-[12px]">insuranceValuer</code> for all complexes. Safe to run more than once.</p>
                                    </div>
                                    <button
                                        onClick={async () => {
                                            const toFix = complexes.filter(c => (c as any).lastInsuranceValuer && !c.insuranceValuer);
                                            if (toFix.length === 0) { showToast('Nothing to migrate — all complexes already use the current field.', 'info'); return; }
                                            await Promise.all(toFix.map(c => patchComplex(c, { insuranceValuer: (c as any).lastInsuranceValuer })));
                                            showToast(`Migrated ${toFix.length} complex${toFix.length !== 1 ? 'es' : ''}.`, 'success');
                                        }}
                                        className="shrink-0 px-4 py-2 bg-pink-600 hover:bg-pink-700 text-white text-xs font-bold rounded-xl transition-colors"
                                    >
                                        Run Migration
                                    </button>
                                </div>
                            </div>

                            {/* JSON Backup */}
                            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border dark:border-slate-800 shadow-sm space-y-5">
                                <h2 className="text-sm font-bold flex items-center gap-2">
                                    <Database size={18} className="text-pink-600 dark:text-pink-400" /> Full System Backup — JSON
                                </h2>
                                <p className="text-xs text-slate-500 dark:text-slate-400">Download a complete backup of all complexes (including meetings), users, contractors, and system settings. Use for disaster recovery or data migration.</p>

                                <div>
                                    <p className="text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-2">Backup</p>
                                    <button onClick={handleJsonExport} className="flex items-center gap-2 px-4 py-2.5 bg-pink-600 hover:bg-pink-700 text-white text-xs font-bold rounded-xl transition-colors">
                                        <Download size={14} /> Download Full Backup
                                    </button>
                                    <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-1.5">{complexes.length} complexes · {users.length} users · {contractors.length} contractors</p>
                                </div>

                                <div className="border-t dark:border-slate-800 pt-5 space-y-3">
                                    <p className="text-[12px] font-bold text-slate-500 dark:text-slate-400">Restore</p>
                                    <div className="p-3 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/30 rounded-xl">
                                        <p className="text-xs font-bold text-amber-700 dark:text-amber-400">Warning</p>
                                        <p className="text-xs text-amber-700 dark:text-amber-400 mt-0.5">Records in the backup replace the matching records in the portal. This cannot be undone.</p>
                                    </div>
                                    <label className="flex items-center justify-center gap-2 w-full p-3 border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-xl cursor-pointer hover:border-pink-500 hover:bg-pink-50 dark:hover:bg-pink-900/10 transition-all">
                                        <Upload size={15} className="text-slate-500 dark:text-slate-400" />
                                        <span className="text-xs font-bold text-slate-500 dark:text-slate-400">Upload Backup JSON</span>
                                        <input type="file" accept=".json" className="hidden" onChange={handleJsonRestoreFile} />
                                    </label>

                                    {jsonError && (
                                        <div className="p-3 bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900/30 rounded-xl">
                                            <p className="text-xs text-red-600 dark:text-red-400">{jsonError}</p>
                                        </div>
                                    )}
                                    {jsonSuccess && (
                                        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/30 rounded-xl">
                                            <p className="text-xs text-emerald-700 dark:text-emerald-400 font-bold">{jsonSuccess}</p>
                                        </div>
                                    )}
                                    {jsonPreview && (
                                        <div className="space-y-3">
                                            <div className="bg-slate-50 dark:bg-slate-800 rounded-xl p-4 space-y-2">
                                                <p className="text-xs font-bold text-slate-700 dark:text-slate-300">Backup Contents</p>
                                                {jsonPreview.exportedAt !== 'Unknown' && (
                                                    <p className="text-[12px] text-slate-500 dark:text-slate-400">Exported {new Date(jsonPreview.exportedAt).toLocaleString('en-NZ')}</p>
                                                )}
                                                <div className="flex flex-wrap gap-4 mt-1">
                                                    <span className="text-sm font-bold text-slate-700 dark:text-slate-300">{jsonPreview.complexes} <span className="text-xs font-normal text-slate-500 dark:text-slate-400">complexes</span></span>
                                                    <span className="text-sm font-bold text-slate-700 dark:text-slate-300">{jsonPreview.users} <span className="text-xs font-normal text-slate-500 dark:text-slate-400">users</span></span>
                                                    <span className="text-sm font-bold text-slate-700 dark:text-slate-300">{jsonPreview.contractors} <span className="text-xs font-normal text-slate-500 dark:text-slate-400">contractors</span></span>
                                                    {jsonPreview.hasSettings && <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">✓ settings</span>}
                                                </div>
                                            </div>
                                            <button onClick={handleConfirmJsonRestore} disabled={jsonRestoring} className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition-colors">
                                                {jsonRestoring ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                                                Restore from Backup
                                            </button>
                                        </div>
                                    )}
                                </div>
                            </div>

                        </div>
                    )}
                </div>
            )}

            {isUserModalOpen && <UserEditModal user={editingUser} onClose={() => setIsUserModalOpen(false)} onSave={async (u) => { if (editingUser) await updateUser(u); else await addUser(u); setIsUserModalOpen(false); }} allUsers={users} />}

            {deletingUser && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
                    <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-md shadow-2xl border dark:border-slate-800">
                        <div className="p-6">
                            <div className="flex items-start gap-4">
                                <div className="p-2 bg-red-50 dark:bg-red-900/20 rounded-xl flex-shrink-0"><AlertTriangle size={20} className="text-red-600 dark:text-red-400" /></div>
                                <div>
                                    <h3 className="font-bold text-slate-800 dark:text-white">Delete Staff Member?</h3>
                                    <p className="text-sm text-slate-600 dark:text-slate-400 mt-1"><span className="font-semibold">{deletingUser.name}</span> ({deletingUser.email}) will be removed from the portal immediately.</p>
                                    <p className="text-xs text-amber-700 dark:text-amber-400 mt-3 p-2.5 bg-amber-50 dark:bg-amber-900/20 rounded-lg leading-relaxed">This removes their portal record. To fully revoke login access, also delete them from <strong>Firebase Console → Authentication</strong>.</p>
                                </div>
                            </div>
                            <div className="flex gap-3 mt-6">
                                <button onClick={() => setDeletingUser(null)} className="flex-1 py-2.5 border dark:border-slate-700 rounded-xl text-sm font-bold hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors dark:text-white">Cancel</button>
                                <button onClick={async () => { const name = deletingUser.name; await deleteUser(deletingUser.id); setDeletingUser(null); showToast(`${name} removed from portal.`, 'success'); }} className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-sm font-bold transition-colors">Delete</button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default AdminPanel;
