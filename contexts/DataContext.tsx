
import React, { createContext, useContext, useState, useEffect, ReactNode, useMemo, useCallback, useRef } from 'react';
import {
  collection, onSnapshot, doc, addDoc, deleteDoc, setDoc,
  writeBatch, collectionGroup, getDocs, runTransaction, FieldPath, deleteField
} from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import {
  BodyCorporate, Reminder, User, Meeting, UserRole,
  Contractor, ActionComment, SystemSettings, SnoozedAlert, Invoice, InvoicePricingTier, ResponseTemplate, Role
} from '../types';
import {
  DEFAULT_CATEGORIES, DEFAULT_INSURANCE_SETTINGS,
  DEFAULT_MEETING_CHECKLIST, DEFAULT_BWOF_MESSAGE, DEFAULT_INVOICE_PRICING_TIERS
} from '../constants/defaults';
import { DEFAULT_ROLE_SEEDS } from '../constants/permissions';
import { DEFAULT_TEMPLATES, DEFAULT_CONFLICT_REGISTER_TEMPLATE, CHAIRPERSON_TABLE_HTML, COMMITTEE_TABLE_HTML } from '../constants/defaultTemplates';
import { generateReminders } from '../utils/generateReminders';
import { diffRecord, applyListChange, applyChanges, stripUndefined } from '../utils/recordChanges';
import { toLocalISO, addDays, localToday } from '../utils/dates';

interface DataContextType {
  complexes: BodyCorporate[];
  reminders: Reminder[];
  managers: User[];
  users: User[];
  roles: Role[];
  rolesLoaded: boolean;
  addRole: (role: Role) => Promise<void>;
  updateRole: (role: Role) => Promise<void>;
  deleteRole: (roleId: string) => Promise<void>;
  seedDefaultRoles: () => Promise<void>;
  contractors: Contractor[];
  actionComments: ActionComment[];
  systemSettings: SystemSettings;
  loading: boolean;
  syncError: string | null;
  meetingsLoaded: boolean;
  loadMeetings: () => Promise<void>;
  addComplex: (bc: BodyCorporate) => Promise<void>;
  addComplexes: (bcs: BodyCorporate[]) => Promise<void>;
  patchComplex: (bc: BodyCorporate, changes: Partial<BodyCorporate>) => Promise<void>;
  saveComplexChanges: (before: BodyCorporate, after: BodyCorporate, deletedMeetingIds?: string[]) => Promise<void>;
  toggleArchiveComplex: (id: string) => Promise<void>;
  getComplex: (id: string) => BodyCorporate | undefined;
  assignManagerToComplex: (bcId: string, managerName: string) => Promise<void>;
  addUser: (user: User) => Promise<void>;
  updateUser: (user: User) => Promise<void>;
  deleteUser: (userId: string) => Promise<void>;
  updateUserRole: (userId: string, role: UserRole) => Promise<void>;
  patchMeeting: (bcId: string, meeting: Meeting, changes: Partial<Meeting>) => Promise<void>;
  addContractor: (contractor: Contractor) => Promise<void>;
  addContractors: (contractors: Contractor[]) => Promise<void>;
  updateContractor: (contractor: Contractor) => Promise<void>;
  deleteContractor: (id: string) => Promise<void>;
  snoozedAlerts: SnoozedAlert[];
  snoozeAlert: (reminderId: string, bcId: string, days: number, reason: string, user: User) => Promise<void>;
  unsnoozeAlert: (reminderId: string) => Promise<void>;
  addActionComment: (reminderId: string, bcId: string, text: string, user: User) => Promise<void>;
  removeActionComment: (commentId: string) => Promise<void>;
  updateSystemSettings: (settings: SystemSettings) => Promise<void>;
  restoreData: (data: any) => Promise<void>;
  bulkUpdateComplexes: (updates: Array<{ id: string } & Partial<BodyCorporate>>) => Promise<void>;
  initializeDummyData: () => Promise<void>;
  invoices: Invoice[];
  addInvoice: (invoice: Omit<Invoice, 'id' | 'invoiceNumber'>) => Promise<void>;
  markInvoiceRecovered: (invoiceId: string, userName: string) => Promise<void>;
  deleteInvoice: (invoiceId: string, reason: string, userName: string) => Promise<void>;
  restoreInvoice: (invoiceId: string) => Promise<void>;
  unrecoverInvoice: (invoiceId: string, reason: string) => Promise<void>;
  pricingTiers: InvoicePricingTier[];
  updateInvoicePricingTiers: (tiers: InvoicePricingTier[]) => Promise<void>;
  responseTemplates: ResponseTemplate[];
  addResponseTemplate: (template: Omit<ResponseTemplate, 'id'>) => Promise<void>;
  updateResponseTemplate: (template: ResponseTemplate) => Promise<void>;
  deleteResponseTemplate: (id: string) => Promise<void>;
}

const DataContext = createContext<DataContextType | undefined>(undefined);

const cleanData = (obj: any): any => {
  if (Array.isArray(obj)) return obj.map(item => cleanData(item));
  if (obj !== null && typeof obj === 'object') {
    const newObj: any = {};
    Object.keys(obj).forEach(key => {
      if (obj[key] !== undefined && key !== 'meetings') newObj[key] = cleanData(obj[key]);
    });
    return newObj;
  }
  return obj;
};

const migrateSettings = (data: SystemSettings): SystemSettings => {
  if (!data.contractorCategories) data.contractorCategories = DEFAULT_CATEGORIES;
  {
    const tpl = data.meetingChecklistTemplates as any;
    if (!tpl) {
      data.meetingChecklistTemplates = DEFAULT_MEETING_CHECKLIST;
    } else if ('NOI' in tpl && !('bc' in tpl)) {
      // Migrate old flat format — preserve existing BC items, seed RS with defaults
      data.meetingChecklistTemplates = {
        bc: { NOI: tpl.NOI || [], NOM: tpl.NOM || [], PRIOR_TO_MEETING: tpl.PRIOR_TO_MEETING || [], AFTER_MEETING: tpl.AFTER_MEETING || [] },
        rs: DEFAULT_MEETING_CHECKLIST.rs,
      };
    }
  }
  if (!data.bwofConfirmationMessage) data.bwofConfirmationMessage = DEFAULT_BWOF_MESSAGE;
  if (!data.documentTemplates) data.documentTemplates = DEFAULT_TEMPLATES;
  if (!data.conflictRegisterTemplate) data.conflictRegisterTemplate = DEFAULT_CONFLICT_REGISTER_TEMPLATE;
  if (data.paragraphSpacing === undefined) data.paragraphSpacing = 10;
  if (!data.invoicePricingTiers) data.invoicePricingTiers = DEFAULT_INVOICE_PRICING_TIERS;

  if (data.documentTemplates) {
    const templateKeys = ['noiLetter', 'responseForm', 'noiLetterBC', 'responseFormBC', 'noiLetterISOC', 'responseFormISOC', 's146', 's147', 'cpl'];
    const tpl = data.documentTemplates as unknown as Record<string, string | undefined>;
    templateKeys.forEach(key => {
      if (tpl[key]) {
        if (!tpl[key]!.includes('{{header}}')) tpl[key] = '{{header}}\n' + tpl[key];
        if (!tpl[key]!.includes('{{footer}}')) tpl[key] = tpl[key] + '\n{{footer}}';
      }
    });

    if (!data.documentTemplates.noiLetterBC && data.documentTemplates.noiLetter)
      data.documentTemplates.noiLetterBC = data.documentTemplates.noiLetter;
    if (!data.documentTemplates.responseFormBC && data.documentTemplates.responseForm)
      data.documentTemplates.responseFormBC = data.documentTemplates.responseForm;
    if (!data.documentTemplates.noiLetterISOC)
      data.documentTemplates.noiLetterISOC = DEFAULT_TEMPLATES.noiLetterISOC;
    if (!data.documentTemplates.responseFormISOC)
      data.documentTemplates.responseFormISOC = DEFAULT_TEMPLATES.responseFormISOC;
    if (!data.documentTemplates.noiLetter && data.documentTemplates.noiLetterBC)
      data.documentTemplates.noiLetter = data.documentTemplates.noiLetterBC;
    if (!data.documentTemplates.responseForm && data.documentTemplates.responseFormBC)
      data.documentTemplates.responseForm = data.documentTemplates.responseFormBC;

    if (data.documentTemplates.responseFormBC) {
      let rf = data.documentTemplates.responseFormBC;
      if (rf.includes('{{chairperson_table}}')) rf = rf.replace('{{chairperson_table}}', CHAIRPERSON_TABLE_HTML);
      if (rf.includes('{{committee_table}}')) rf = rf.replace('{{committee_table}}', COMMITTEE_TABLE_HTML);
      data.documentTemplates.responseFormBC = rf;
    }

    if (data.documentTemplates.noiLetter && !data.documentTemplates.noiLetter.includes('The Proprietors')) {
      const headerBlock = `<p>{{current_date}}</p>
<table width="100%" border="0" cellspacing="0" cellpadding="0" style="border: none; margin-bottom: 15pt;">
  <tr><td style="border: none; padding: 0;">
    <p style="margin-bottom: 0pt; mso-margin-bottom-alt: 0pt;">The Proprietors<br/>Body Corporate {{bc_number}}<br/>{{address}}</p>
  </td></tr>
</table>`;
      data.documentTemplates.noiLetter = headerBlock + data.documentTemplates.noiLetter;
    }

    if (!data.documentTemplates.s146) data.documentTemplates.s146 = DEFAULT_TEMPLATES.s146;
    if (!data.documentTemplates.s147) data.documentTemplates.s147 = DEFAULT_TEMPLATES.s147;
    if (!data.documentTemplates.cpl)  data.documentTemplates.cpl  = DEFAULT_TEMPLATES.cpl;
  }

  if (data.insuranceSettings?.workflowSteps) {
    data.insuranceSettings.workflowSteps = data.insuranceSettings.workflowSteps.map((step, idx) => ({
      ...step, id: step.id || `wf_auto_${idx}`
    }));
  }

  return data;
};

export const DataProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { isAuthenticated, user } = useAuth();
  const [baseComplexes, setBaseComplexes] = useState<BodyCorporate[]>([]);
  const [allMeetings, setAllMeetings] = useState<Record<string, Meeting[]>>({});
  const [users, setUsers] = useState<User[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [rolesLoaded, setRolesLoaded] = useState(false);
  const [contractors, setContractors] = useState<Contractor[]>([]);
  const [actionComments, setActionComments] = useState<ActionComment[]>([]);
  const [snoozedAlerts, setSnoozedAlerts] = useState<SnoozedAlert[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [responseTemplates, setResponseTemplates] = useState<ResponseTemplate[]>([]);
  const [systemSettings, setSystemSettings] = useState<SystemSettings>({});
  const [loading, setLoading] = useState(true);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [meetingsLoaded, setMeetingsLoaded] = useState(false);
  const { showToast } = useToast();

  const complexes = useMemo(() => (
    baseComplexes.map(bc => ({ ...bc, meetings: allMeetings[bc.id] || [] }))
  ), [baseComplexes, allMeetings]);

  useEffect(() => {
    if (!isAuthenticated) { setLoading(false); return; }

    const unsubComplexes = onSnapshot(collection(db, 'complexes'),
      snapshot => { setBaseComplexes(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as BodyCorporate))); setLoading(false); },
      error => setSyncError(error.message)
    );

    const unsubUsers       = onSnapshot(collection(db, 'users'),       s => setUsers(s.docs.map(d => ({ id: d.id, ...d.data() } as User))));
    const unsubRoles       = onSnapshot(collection(db, 'roles'),       s => { setRoles(s.docs.map(d => ({ id: d.id, ...d.data() } as Role))); setRolesLoaded(true); });
    const unsubContractors = onSnapshot(collection(db, 'contractors'),  s => setContractors(s.docs.map(d => ({ id: d.id, ...d.data() } as Contractor))));
    const unsubComments    = onSnapshot(collection(db, 'comments'),       s => setActionComments(s.docs.map(d => ({ id: d.id, ...d.data() } as ActionComment))));
    const unsubSnoozed     = onSnapshot(collection(db, 'snoozed_alerts'), s => setSnoozedAlerts(s.docs.map(d => ({ id: d.id, ...d.data() } as SnoozedAlert))));
    const unsubInvoices    = onSnapshot(collection(db, 'invoices'),       s => setInvoices(s.docs.map(d => ({ id: d.id, ...d.data() } as Invoice))));
    const unsubResponses   = onSnapshot(collection(db, 'responseLibrary'), s => setResponseTemplates(s.docs.map(d => ({ id: d.id, ...d.data() } as ResponseTemplate))));

    const unsubSettings = onSnapshot(doc(db, 'settings', 'global'), docSnap => {
      if (docSnap.exists()) {
        setSystemSettings(migrateSettings(docSnap.data() as SystemSettings));
      } else {
        setSystemSettings({
          contractorCategories: DEFAULT_CATEGORIES,
          insuranceSettings: DEFAULT_INSURANCE_SETTINGS,
          meetingChecklistTemplates: DEFAULT_MEETING_CHECKLIST,
          bwofConfirmationMessage: DEFAULT_BWOF_MESSAGE,
          documentTemplates: DEFAULT_TEMPLATES,
          paragraphSpacing: 10
        });
      }
    });

    return () => { unsubComplexes(); unsubUsers(); unsubRoles(); unsubContractors(); unsubComments(); unsubSnoozed(); unsubSettings(); unsubInvoices(); unsubResponses(); };
  }, [isAuthenticated]);

  const meetingsRequest = useRef<Promise<void> | null>(null);
  const loadMeetings = useCallback(async () => {
    if (meetingsLoaded) return;
    meetingsRequest.current ??= (async () => { try {
      const snapshot = await getDocs(collectionGroup(db, 'meetings'));
      const map: Record<string, Meeting[]> = {};
      snapshot.docs.forEach(d => {
        const bcId = d.ref.parent.parent?.id;
        if (bcId) { if (!map[bcId]) map[bcId] = []; map[bcId].push({ id: d.id, ...d.data() } as Meeting); }
      });
      setAllMeetings(map);
      setMeetingsLoaded(true);
    } catch (err: any) {
      setSyncError(err.message);
      meetingsRequest.current = null; // allow another try
    } })();
    return meetingsRequest.current;
  }, [meetingsLoaded]);

  // AGM alerts and the menu badge need the meetings whichever page is opened first.
  useEffect(() => { if (isAuthenticated) loadMeetings(); }, [isAuthenticated, loadMeetings]);

  const liveComplexes = useMemo(() => complexes.filter(bc => !bc.pipelineStage || bc.pipelineStage === 'Live'), [complexes]);
  const reminders = useMemo(() => (
    generateReminders(liveComplexes, systemSettings.insuranceSettings || DEFAULT_INSURANCE_SETTINGS, systemSettings.meetingChecklistTemplates, systemSettings.meetingDateSettings, systemSettings, meetingsLoaded)
  ), [liveComplexes, systemSettings, meetingsLoaded]);

  const managers = (rolesLoaded && roles.length > 0)
    ? users.filter(u => roles.find(r => r.id === u.role)?.isManager === true)
    : users.filter(u => u.role === 'admin' || u.role === 'account_manager'); // fallback until roles load

  /** Who changed the insurance expiry or fund balances, and when. Added to every kind of save. */
  const updateStamps = (fields: string[]): Partial<BodyCorporate> => {
    const stamp = { on: localToday(), by: user?.name || '' };
    return {
      ...(fields.includes('insuranceExpiry') ? { insuranceUpdated: stamp } : {}),
      ...(['operatingFundBalance', 'reserveFundBalance', 'fundBalancesAsAt'].some(f => fields.includes(f)) ? { fundBalancesUpdated: stamp } : {}),
    };
  };
  const withStamps = <T extends Partial<BodyCorporate>>(fields: T): T =>
    ({ ...fields, ...updateStamps(Object.keys(fields).filter(k => !!(fields as any)[k])) });

  const addComplex = async (bc: BodyCorporate) => {
    const bcId = bc.id || `bc_${Date.now()}`;
    await setDoc(doc(db, 'complexes', bcId), cleanData({ ...withStamps(bc), id: bcId, isArchived: false }), { merge: true });
  };
  const addComplexes = async (bcs: BodyCorporate[]) => {
    const batch = writeBatch(db);
    bcs.forEach(bc => batch.set(doc(db, 'complexes', bc.id), cleanData({ ...withStamps(bc), isArchived: false }), { merge: true }));
    await batch.commit();
  };

  /**
   * The only way to save an existing complex. Writes just the fields (and meetings) that differ
   * between `before` and `after`, all together or not at all.
   */
  const saveComplexChanges = async (before: BodyCorporate, after: BodyCorporate, deletedMeetingIds: string[] = []): Promise<void> => {
    const complexRef = doc(db, 'complexes', after.id);
    const meetingRef = (id: string) => doc(db, 'complexes', after.id, 'meetings', id);
    const fieldArgs = (pairs: [string[], unknown][]) =>
      pairs.flatMap(([path, value]) => [new FieldPath(...path), value]) as [FieldPath, unknown, ...unknown[]];

    const complexChanges = diffRecord(before, after);
    Object.entries(updateStamps(complexChanges.map(c => c.path[0]))).forEach(([field, value]) => complexChanges.push({ kind: 'set', path: [field], value }));
    const deleted = new Set(deletedMeetingIds);
    const oldMeetings = new Map((before.meetings || []).map(m => [m.id, m]));
    const kept = (after.meetings || []).filter(m => !deleted.has(m.id));
    const newMeetings = kept.filter(m => !oldMeetings.has(m.id));
    const meetingChanges = kept
      .filter(m => oldMeetings.has(m.id))
      .map(m => ({ id: m.id, changes: diffRecord(oldMeetings.get(m.id)!, m) }))
      .filter(x => x.changes.length > 0);
    if (!complexChanges.length && !newMeetings.length && !meetingChanges.length && !deleted.size) return;

    await runTransaction(db, async tx => {
      const hasLists = complexChanges.some(c => c.kind === 'list');
      const live = hasLists ? (await tx.get(complexRef)).data() : undefined;
      if (complexChanges.length) {
        tx.update(complexRef, ...fieldArgs(complexChanges.map(c => [
          c.path,
          c.kind === 'remove' ? deleteField() : c.kind === 'list' ? applyListChange(live?.[c.path[0]], c) : c.value,
        ])));
      }
      meetingChanges.forEach(({ id, changes }) =>
        tx.update(meetingRef(id), ...fieldArgs(changes.map(c => [c.path, c.kind === 'set' ? c.value : deleteField()]))));
      newMeetings.forEach(m => tx.set(meetingRef(m.id), stripUndefined(m)));
      deleted.forEach(id => tx.delete(meetingRef(id)));
    });

    if (!newMeetings.length && !meetingChanges.length && !deleted.size) return;
    setAllMeetings(prev => {
      const changesById = new Map(meetingChanges.map(x => [x.id, x.changes]));
      const current = (prev[after.id] || [])
        .filter(m => !deleted.has(m.id) && !newMeetings.some(n => n.id === m.id))
        .map(m => changesById.has(m.id) ? applyChanges(m, changesById.get(m.id)!) : m);
      return { ...prev, [after.id]: [...current, ...newMeetings] };
    });
  };
  const warnIfNotSaved = async (save: Promise<void>) => {
    try { await save; } catch (err) {
      showToast('Could not save. Check your connection and try again.', 'error');
      throw err;
    }
  };
  const patchComplex = async (bc: BodyCorporate, changes: Partial<BodyCorporate>) =>
    warnIfNotSaved(saveComplexChanges(bc, { ...bc, ...changes }));
  const patchMeeting = async (bcId: string, meeting: Meeting, changes: Partial<Meeting>) =>
    warnIfNotSaved(saveComplexChanges({ id: bcId, meetings: [meeting] } as BodyCorporate, { id: bcId, meetings: [{ ...meeting, ...changes }] } as BodyCorporate));

  const toggleArchiveComplex = async (id: string) => {
    const bc = complexes.find(c => c.id === id);
    if (bc) await setDoc(doc(db, 'complexes', id), { isArchived: !bc.isArchived }, { merge: true });
  };
  const getComplex = (id: string) => complexes.find(c => c.id === id);
  const assignManagerToComplex = async (bcId: string, managerName: string) =>
    setDoc(doc(db, 'complexes', bcId), { managerName }, { merge: true });

  const addUser        = async (user: User)       => setDoc(doc(db, 'users', user.id), cleanData(user), { merge: true });
  const updateUser     = async (user: User)       => setDoc(doc(db, 'users', user.id), cleanData(user), { merge: true });
  const deleteUser     = async (userId: string)   => deleteDoc(doc(db, 'users', userId));
  const updateUserRole = async (userId: string, role: UserRole) => setDoc(doc(db, 'users', userId), { role }, { merge: true });

  const addContractor    = async (c: Contractor) => setDoc(doc(db, 'contractors', c.id), cleanData(c), { merge: true });
  const addContractors   = async (cs: Contractor[]) => {
    const batch = writeBatch(db);
    cs.forEach(c => batch.set(doc(db, 'contractors', c.id), cleanData(c), { merge: true }));
    await batch.commit();
  };
  const updateContractor = async (c: Contractor) => setDoc(doc(db, 'contractors', c.id), cleanData(c), { merge: true });
  const deleteContractor = async (id: string)    => deleteDoc(doc(db, 'contractors', id));

  const addActionComment    = async (reminderId: string, bcId: string, text: string, user: User): Promise<void> => {
    await addDoc(collection(db, 'comments'), cleanData({ reminderId, bcId, userId: user.id, userName: user.name, text, timestamp: new Date().toISOString(), isDeleted: false }));
  };
  const removeActionComment = async (commentId: string) =>
    setDoc(doc(db, 'comments', commentId), { isDeleted: true }, { merge: true });
  const snoozeAlert = async (reminderId: string, bcId: string, days: number, reason: string, snoozeUser: User): Promise<void> => {
    const until = addDays(new Date(), days);
    const snoozedUntil = toLocalISO(until);
    const snoozeDocId = `snooze_${reminderId.replace(/[^a-zA-Z0-9]/g, '_')}`;
    await setDoc(doc(db, 'snoozed_alerts', snoozeDocId), cleanData({ reminderId, bcId, snoozedUntil, reason, snoozedByUserId: snoozeUser.id, snoozedByUserName: snoozeUser.name, snoozedAt: new Date().toISOString() }));
    await addDoc(collection(db, 'comments'), cleanData({ reminderId, bcId, userId: snoozeUser.id, userName: snoozeUser.name, text: `Snoozed ${days} day${days !== 1 ? 's' : ''} — ${reason} (alert returns ${until.toLocaleDateString('en-NZ')})`, timestamp: new Date().toISOString(), isDeleted: false }));
  };
  const unsnoozeAlert = async (reminderId: string): Promise<void> => {
    const snoozeDocId = `snooze_${reminderId.replace(/[^a-zA-Z0-9]/g, '_')}`;
    await deleteDoc(doc(db, 'snoozed_alerts', snoozeDocId));
  };
  const updateSystemSettings = async (settings: SystemSettings) =>
    setDoc(doc(db, 'settings', 'global'), cleanData(settings), { merge: true });

  const bulkUpdateComplexes = async (updates: Array<{ id: string } & Partial<BodyCorporate>>) => {
    const BATCH_SIZE = 400;
    for (let i = 0; i < updates.length; i += BATCH_SIZE) {
      const batch = writeBatch(db);
      updates.slice(i, i + BATCH_SIZE).forEach(({ id, ...fields }) => {
        batch.set(doc(db, 'complexes', id), cleanData(withStamps(fields)), { merge: true });
      });
      await batch.commit();
    }
  };

  const addInvoice = async (invoice: Omit<Invoice, 'id' | 'invoiceNumber'>) => {
    const year = new Date().getFullYear();
    const yearPrefix = `OC-${year}-`;
    const yearCount = invoices.filter(i => i.invoiceNumber?.startsWith(yearPrefix)).length;
    const invoiceNumber = `${yearPrefix}${String(yearCount + 1).padStart(4, '0')}`;
    await addDoc(collection(db, 'invoices'), { ...invoice, invoiceNumber });
  };
  const markInvoiceRecovered = async (invoiceId: string, userName: string) => {
    await setDoc(doc(db, 'invoices', invoiceId), { recoveredAt: new Date().toISOString(), recoveredBy: userName }, { merge: true });
  };
  const deleteInvoice = async (invoiceId: string, reason: string, userName: string) => {
    await setDoc(doc(db, 'invoices', invoiceId), { deletedAt: new Date().toISOString(), deletedBy: userName, deletionReason: reason }, { merge: true });
  };
  const restoreInvoice = async (invoiceId: string) => {
    await setDoc(doc(db, 'invoices', invoiceId), { deletedAt: null, deletedBy: null, deletionReason: null }, { merge: true });
  };
  const unrecoverInvoice = async (invoiceId: string, reason: string) => {
    await setDoc(doc(db, 'invoices', invoiceId), { recoveredAt: null, recoveredBy: null, unrecoveryReason: reason }, { merge: true });
  };
  const updateInvoicePricingTiers = async (tiers: InvoicePricingTier[]) => {
    await setDoc(doc(db, 'settings', 'global'), { invoicePricingTiers: tiers }, { merge: true });
  };

  const addResponseTemplate    = async (t: Omit<ResponseTemplate, 'id'>) => { await addDoc(collection(db, 'responseLibrary'), cleanData(t)); };
  const updateResponseTemplate = async (t: ResponseTemplate) => setDoc(doc(db, 'responseLibrary', t.id), cleanData(t), { merge: true });
  const deleteResponseTemplate = async (id: string) => deleteDoc(doc(db, 'responseLibrary', id));

  const addRole    = async (role: Role) => setDoc(doc(db, 'roles', role.id), cleanData(role));
  const updateRole = async (role: Role) => setDoc(doc(db, 'roles', role.id), cleanData(role), { merge: true });
  const deleteRole = async (roleId: string) => deleteDoc(doc(db, 'roles', roleId));
  const seedDefaultRoles = async () => {
    if (!rolesLoaded || roles.length > 0) return; // only seed after confirmed empty
    const batch = writeBatch(db);
    DEFAULT_ROLE_SEEDS.forEach(role => batch.set(doc(db, 'roles', role.id), cleanData(role)));
    await batch.commit();
  };

  // Seed default roles on first login by any user, not just when admin visits AdminPanel
  useEffect(() => {
    if (!rolesLoaded || roles.length > 0) return;
    const batch = writeBatch(db);
    DEFAULT_ROLE_SEEDS.forEach(r => batch.set(doc(db, 'roles', r.id), cleanData(r)));
    batch.commit();
  }, [rolesLoaded, roles.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const restoreData = async (data: any) => {
    const batch = writeBatch(db);
    if (data.complexes)      data.complexes.forEach((bc: any)   => batch.set(doc(db, 'complexes',   bc.id), cleanData(bc),  { merge: true }));
    if (data.users)          data.users.forEach((u: any)         => batch.set(doc(db, 'users',       u.id),  cleanData(u),   { merge: true }));
    if (data.contractors)    data.contractors.forEach((c: any)   => batch.set(doc(db, 'contractors', c.id),  cleanData(c),   { merge: true }));
    if (data.systemSettings) batch.set(doc(db, 'settings', 'global'), cleanData(data.systemSettings), { merge: true });
    await batch.commit();
  };

  const initializeDummyData = async () => {
    const batch = writeBatch(db);
    const nextMonth = new Date(); nextMonth.setMonth(nextMonth.getMonth() + 1);
    const nextMonthStr = toLocalISO(nextMonth);
    const complexId = 'k1';
    batch.set(doc(db, 'complexes', complexId), {
      id: complexId, bcNumber: '100101', name: 'Skyline Apartments',
      address: '123 Queen Street, Auckland CBD', units: 45, managerName: 'Kareen Mackey',
      type: 'Body Corporate', insuranceExpiry: nextMonthStr, lastInsuranceValuationDate: '2021-01-15',
      managementFee: 12500, financialYearStart: '1 April', financialYearEnd: '31 March',
      hasBwof: true, insuranceBroker: 'Crombie Lockwood'
    });
    batch.set(doc(db, 'complexes', complexId, 'meetings', 'm1'), { id: 'm1', type: 'AGM', date: nextMonthStr, time: '10:00', venue: 'Onsite' });
    batch.set(doc(db, 'settings', 'global'), {
      insuranceSettings: DEFAULT_INSURANCE_SETTINGS, contractorCategories: DEFAULT_CATEGORIES,
      meetingChecklistTemplates: DEFAULT_MEETING_CHECKLIST, bwofConfirmationMessage: DEFAULT_BWOF_MESSAGE,
      documentTemplates: DEFAULT_TEMPLATES, paragraphSpacing: 10
    });
    await batch.commit();
    console.log('Demo data initialized.');
  };

  return (
    <DataContext.Provider value={{
      complexes, reminders, managers, users, roles, rolesLoaded, contractors, actionComments, snoozedAlerts, systemSettings, loading, syncError, meetingsLoaded, loadMeetings,
      addComplex, addComplexes, patchComplex, saveComplexChanges, toggleArchiveComplex, getComplex, assignManagerToComplex,
      addUser, updateUser, deleteUser, updateUserRole, patchMeeting,
      addContractor, addContractors, updateContractor, deleteContractor,
      addActionComment, removeActionComment, snoozeAlert, unsnoozeAlert, updateSystemSettings, restoreData, bulkUpdateComplexes, initializeDummyData,
      invoices, addInvoice, markInvoiceRecovered, deleteInvoice, restoreInvoice, unrecoverInvoice,
      pricingTiers: systemSettings.invoicePricingTiers || DEFAULT_INVOICE_PRICING_TIERS,
      updateInvoicePricingTiers,
      responseTemplates, addResponseTemplate, updateResponseTemplate, deleteResponseTemplate,
      addRole, updateRole, deleteRole, seedDefaultRoles,
    }}>{children}</DataContext.Provider>
  );
};

export const useData = () => {
  const context = useContext(DataContext);
  if (!context) throw new Error("useData must be used within a DataProvider");
  return context;
};
