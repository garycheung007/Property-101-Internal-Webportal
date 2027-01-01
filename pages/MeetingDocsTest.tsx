
import React, { useState, useEffect, useRef } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { doc, getDoc } from 'firebase/firestore';
import PizZip from 'pizzip';
import Docxtemplater from 'docxtemplater';
import ImageModule from 'docxtemplater-image-module-free';
import { FileText, Download, Loader2, Eye, X, Mail, Copy, Check, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { db } from '../firebase';
import { useData } from '../contexts/DataContext';
import { useAuth } from '../contexts/AuthContext';
import { BodyCorporate, Meeting, TemplateFileRecord } from '../types';
import { DEFAULT_CONFLICT_REGISTER_TEMPLATE } from '../constants/defaultTemplates';
import { isPortalUpdatedError, PORTAL_UPDATED_MESSAGE } from '../utils/portalUpdated';
import { useDialog } from '../contexts/DialogContext';
import { useToast } from '../contexts/ToastContext';
import { localToday } from '../utils/dates';

type TemplateKey = 'noiCoverLetter' | 'responseForm' | 'debtCollectionFlowchart' | 'noticeOfDelegation' | 'aigAssociationLiabilityBc' | 'noiCoverLetterIsoc' | 'responseFormIsoc' | 'debtCollectionFlowchartIsoc' | 'declarationFormIsoc' | 'aigAssociationLiabilityIsoc';

const LABELS: Record<TemplateKey, string> = {
  noiCoverLetter: 'NOI Cover Letter',
  responseForm: 'Response Form',
  debtCollectionFlowchart: 'Debt Collection Flowchart',
  noticeOfDelegation: 'Notice of Delegation',
  aigAssociationLiabilityBc: 'AIG Association Liability Form',
  noiCoverLetterIsoc: 'NOI Cover Letter',
  responseFormIsoc: 'Response Form',
  debtCollectionFlowchartIsoc: 'Debt Collection Flowchart',
  declarationFormIsoc: 'Declaration Form - Financial Statement',
  aigAssociationLiabilityIsoc: 'AIG Association Liability Form',
};

const BC_KEYS: TemplateKey[] = ['noiCoverLetter', 'responseForm', 'debtCollectionFlowchart', 'noticeOfDelegation', 'aigAssociationLiabilityBc'];
const IS_KEYS: TemplateKey[] = ['noiCoverLetterIsoc', 'responseFormIsoc', 'debtCollectionFlowchartIsoc', 'declarationFormIsoc', 'aigAssociationLiabilityIsoc'];

const DOC_LABELS: Record<TemplateKey, string> = {
  noiCoverLetter: 'Notice of Intention Cover Letter',
  responseForm: 'Response Form',
  debtCollectionFlowchart: 'Debt Collection Flowchart',
  noticeOfDelegation: 'Notice of Delegation',
  aigAssociationLiabilityBc: 'AIG Association Liability Form',
  noiCoverLetterIsoc: 'Notice of Intention Cover Letter',
  responseFormIsoc: 'Response Form',
  debtCollectionFlowchartIsoc: 'Debt Collection Flowchart',
  declarationFormIsoc: 'Declaration Form - Financial Statement',
  aigAssociationLiabilityIsoc: 'AIG Association Liability Form',
};

const buildMergeData = (complex: BodyCorporate, meeting: Meeting | null, manager?: { name?: string; title?: string }) => {
  const targetDate = meeting?.date || complex.nextAgmDate || '';
  const targetTime = meeting?.time || complex.nextAgmTime || '';
  const targetVenue = meeting?.venue || complex.nextAgmVenue || '';
  const nomRaw = meeting?.noiResponseDueDate || complex.noiResponseDueDate || '';

  const fmtDate = (d: string) =>
    d ? new Date(d + 'T00:00:00').toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const fmtDay = (d: string) =>
    d ? new Date(d + 'T00:00:00').toLocaleDateString('en-NZ', { weekday: 'long' }) : '';
  const fmtTime = (t: string) =>
    t ? new Date(`2000-01-01T${t}`).toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase() : '';

  let financialYearEnd = '';
  if (complex.financialYearEnd) {
    const fyParsed = new Date(complex.financialYearEnd + 'T00:00:00');
    const refDate = targetDate ? new Date(targetDate + 'T00:00:00') : new Date();
    const refYear = refDate.getFullYear();
    const candidate = new Date(refYear, fyParsed.getMonth(), fyParsed.getDate());
    const resolved = candidate <= refDate ? candidate : new Date(refYear - 1, fyParsed.getMonth(), fyParsed.getDate());
    financialYearEnd = resolved.toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' });
  }

  return {
    BC_Number: complex.bcNumber,
    BC_Name: complex.name,
    BC_Address: complex.address,
    Meeting_Day: fmtDay(targetDate),
    Meeting_Date: fmtDate(targetDate),
    Meeting_Time: fmtTime(targetTime),
    Meeting_Venue: targetVenue,
    Nomination_Due_Day: fmtDay(nomRaw),
    Nomination_Due_Date: fmtDate(nomRaw),
    Nomination_Due_Time: fmtTime(meeting?.noiResponseDueTime || complex.noiResponseDueTime || '') || '4:00 pm',
    Current_Date: new Date().toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' }),
    Manager_Name: manager?.name || complex.managerName || '',
    Manager_Title: manager?.title || 'Body Corporate Manager',
    Financial_Year_End: financialYearEnd,
    Approved_Budget: (() => { const raw = complex.approvedBudget || ''; const num = parseFloat(raw.replace(/[^0-9.]/g, '')); return isNaN(num) ? raw : '$' + num.toLocaleString('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); })(),
    Number_Of_Committee_Members: complex.numberOfCommitteeMembers?.toString() || '',
    Activities: complex.type === 'Incorporated Society' ? 'Incorporated Society' : 'Body Corporate',
  };
};

const toArrayBuffer = (base64: string): ArrayBuffer => {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
};

const resolveTemplate = async (tpl: TemplateFileRecord): Promise<ArrayBuffer> => {
  if (!tpl.data) throw new Error('No template data available');
  return toArrayBuffer(tpl.data);
};

const dataUrlToBuffer = (dataUrl: string): ArrayBuffer => {
  const base64 = dataUrl.split(',')[1];
  return toArrayBuffer(base64);
};

const buildIframeSrcDoc = (html: string) =>
  `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    @page{margin:0;size:A4}
    html{background:#525659;padding:20px;}
    body{background:white;width:210mm;margin:0 auto;padding:25mm 20mm;box-shadow:0 2px 16px rgba(0,0,0,0.5);box-sizing:border-box;position:relative;min-height:297mm;}
    .pg-sep{position:absolute;left:0;right:0;height:20px;background:#525659;z-index:10;}
    *{font-family:Calibri,Arial,sans-serif;box-sizing:border-box;}
    a{color:inherit!important;text-decoration:none!important;}
    p{margin:0.3em 0;}
    table{border-collapse:collapse;width:100%;}
    td,th{vertical-align:top;padding:2px 8px;}
    img{max-width:100%;}
    @media print{html{background:white;padding:0;}body{width:100%;margin:0;padding:25mm 20mm;box-shadow:none;}.pg-sep{display:none;}}
  </style></head><body>${html}<script>(function(){
    var PX=297*(96/25.4);
    function run(){
      var b=document.body;
      var n=Math.ceil(b.scrollHeight/PX);
      b.style.minHeight=(n*297)+'mm';
      document.querySelectorAll('.pg-sep').forEach(function(e){e.remove();});
      for(var i=1;i<n;i++){
        var d=document.createElement('div');
        d.className='pg-sep';
        d.style.top=(i*PX-10)+'px';
        b.appendChild(d);
      }
    }
    window.addEventListener('load',function(){setTimeout(run,300);});
  })();</script></body></html>`;

const MeetingDocsTest: React.FC = () => {
  const { complexes, managers, systemSettings, meetingsLoaded, patchMeeting } = useData();
  const { user, hasPermission } = useAuth();
  const { notice, confirm } = useDialog();
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();
  const openedFromLink = useRef(false);
  const canManageTemplates = hasPermission('manage_templates');

  const [templates, setTemplates] = useState<Partial<Record<TemplateKey, TemplateFileRecord>>>({});
  const [selectedBcId, setSelectedBcId] = useState('');
  const [selectedMeetingId, setSelectedMeetingId] = useState('');
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewKey, setPreviewKey] = useState<TemplateKey | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  const [emailModal, setEmailModal] = useState<{ subject: string; body: string; label: string } | null>(null);
  const [emailBody, setEmailBody] = useState('');
  const [emailCopied, setEmailCopied] = useState(false);
  const [pendingDownload, setPendingDownload] = useState<{ key: TemplateKey; format: 'docx' | 'pdf' } | null>(null);
  const [downloadMsg, setDownloadMsg] = useState<string | null>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  useEffect(() => {
    const keys: TemplateKey[] = ['noiCoverLetter', 'responseForm', 'debtCollectionFlowchart', 'noticeOfDelegation', 'aigAssociationLiabilityBc', 'noiCoverLetterIsoc', 'responseFormIsoc', 'debtCollectionFlowchartIsoc', 'declarationFormIsoc', 'aigAssociationLiabilityIsoc'];
    Promise.all(keys.map(k => getDoc(doc(db, 'templates_v2', k)))).then(snaps => {
      const loaded: Partial<Record<TemplateKey, TemplateFileRecord>> = {};
      snaps.forEach((snap, i) => { if (snap.exists()) loaded[keys[i]] = snap.data() as TemplateFileRecord; });
      setTemplates(loaded);
    });
  }, []);

  // Opened from a complex or from a Dashboard job: choose that complex and its meeting.
  const linkedBcId = searchParams.get('bc');
  useEffect(() => {
    if (openedFromLink.current || !linkedBcId || !meetingsLoaded) return;
    const bc = complexes.find(c => c.id === linkedBcId && !c.isArchived);
    if (!bc) return;
    openedFromLink.current = true;
    const next = (bc.meetings || []).filter(m => m.type !== 'Committee' && m.date >= localToday()).sort((a, b) => a.date.localeCompare(b.date))[0];
    setSelectedBcId(bc.id);
    setSearchQuery(`${bc.bcNumber} — ${bc.name}`);
    setSelectedMeetingId(bc.meetings?.find(m => m.id === searchParams.get('meeting'))?.id || next?.id || '');
  }, [linkedBcId, meetingsLoaded, complexes]);

  /** After a good NOI cover letter, offers to record it so nobody has to open the meeting again. */
  const offerMarkIssued = async (key: TemplateKey) => {
    if (key !== 'noiCoverLetter' && key !== 'noiCoverLetterIsoc') return;
    const meeting = selectedMeeting, bc = selectedComplex;
    if (!bc || !meeting?.date || meeting.date < localToday() || meeting.noiIssued || meeting.noiNotApplicable || !hasPermission('create_edit_meetings')) return;
    // Meetings are loaded once at login, so a colleague may have marked it since.
    try {
      const live = (await getDoc(doc(db, 'complexes', bc.id, 'meetings', meeting.id))).data();
      if (!live || live.noiIssued || live.noiNotApplicable) return;
    } catch { return; }
    const date = new Date(meeting.date + 'T00:00:00').toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' });
    const yes = await confirm({
      title: 'Mark the NOI as issued today?',
      message: `${bc.name}, ${meeting.type} on ${date}.\n\nChoose "Mark as issued" only if you are sending it to owners today. You can also do this later on the Meetings tab.`,
      confirmLabel: 'Mark as issued', cancelLabel: 'Not yet',
    });
    if (!yes) return;
    try {
      await patchMeeting(bc.id, meeting, { noiIssued: true, noiIssuedDate: localToday() });
      showToast('NOI marked as issued today.', 'success');
    } catch { /* patchMeeting has already told the person */ }
  };

  const filteredComplexes = complexes.filter(c => !c.isArchived && (
    !searchQuery ||
    c.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    (c.bcNumber || '').toLowerCase().includes(searchQuery.toLowerCase())
  ));

  const selectedComplex = complexes.find(c => c.id === selectedBcId);
  const selectedMeeting = selectedComplex?.meetings.find(m => m.id === selectedMeetingId) || null;
  const assignedManager = selectedComplex ? managers.find(m => m.name === selectedComplex.managerName) : undefined;
  const isIsoc = selectedComplex?.type === 'Incorporated Society';
  const activeKeys: TemplateKey[] = (isIsoc ? IS_KEYS : BC_KEYS).filter(
    k => hasPermission('view_debt_flowchart') || (k !== 'debtCollectionFlowchart' && k !== 'debtCollectionFlowchartIsoc')
  );

  const MEETING_DEPENDENT_KEYS = new Set<TemplateKey>([
    'noiCoverLetter', 'responseForm', 'noticeOfDelegation',
    'noiCoverLetterIsoc', 'responseFormIsoc', 'declarationFormIsoc',
  ]);
  const hasMeetingDependentDoc = activeKeys.some(k => MEETING_DEPENDENT_KEYS.has(k));

  const meetingWarning = (() => {
    if (!selectedBcId || !hasMeetingDependentDoc) return null;
    const effectiveDate = selectedMeeting?.date || selectedComplex?.nextAgmDate || '';
    const effectiveTime = selectedMeeting?.time || selectedComplex?.nextAgmTime || '';
    const effectiveVenue = selectedMeeting?.venue || selectedComplex?.nextAgmVenue || '';
    const effectiveNom = selectedMeeting?.noiResponseDueDate || selectedComplex?.noiResponseDueDate || '';
    const effectiveNomTime = selectedMeeting?.noiResponseDueTime || selectedComplex?.noiResponseDueTime || '';
    const missing: string[] = [];
    if (!effectiveDate) missing.push('Meeting Date');
    if (!effectiveTime) missing.push('Meeting Time');
    if (!effectiveVenue) missing.push('Meeting Venue');
    if (!effectiveNom) missing.push('Nomination Due Date');
    if (!effectiveNomTime) missing.push('Nomination Due Time');
    if (missing.length === 0) return { kind: 'complete' as const };
    return {
      kind: selectedMeetingId ? 'incomplete' as const : 'no-meeting' as const,
      missingFields: missing,
    };
  })();

  const applyEmailTags = (text: string, tags: Record<string, string>) =>
    Object.entries(tags).reduce((t, [k, v]) => t.split(`{{${k}}}`).join(v), text);

  const buildEmailDraft = (key: TemplateKey): { subject: string; body: string; label: string } | null => {
    if (!selectedComplex) return null;
    const managerName = assignedManager?.name || selectedComplex.managerName || 'Body Corporate Manager';
    const address = selectedComplex.address || '';
    if (key === 'noticeOfDelegation') {
      const tpl = systemSettings.emailTemplates?.noticeOfDelegation;
      const tags = { BC_NUMBER: selectedComplex.bcNumber, BC_NAME: selectedComplex.name, ADDRESS: address, MANAGER_NAME: managerName };
      return {
        label: 'Notice of Delegation',
        subject: tpl ? applyEmailTags(tpl.subject, tags) : `Notice of Delegation — BC ${selectedComplex.bcNumber} / ${selectedComplex.name}`,
        body: tpl ? applyEmailTags(tpl.body, tags) : `Dear [Recipient],\n\nPlease find attached the Notice of Delegation for Body Corporate ${selectedComplex.bcNumber}, ${selectedComplex.name}, situated at ${address}.\n\nThis document delegates authority to the committee to act on behalf of the body corporate for the matters specified. Please review the attached form and arrange for the required signatures before returning a signed copy to our office.\n\nShould you have any questions, please don't hesitate to get in touch.\n\nKind regards,\n${managerName}\nBody Corporate Manager\nProperty 101 Group`,
      };
    }
    if (key === 'aigAssociationLiabilityBc' || key === 'aigAssociationLiabilityIsoc') {
      const raw = selectedComplex.approvedBudget || '';
      const num = parseFloat(raw.replace(/[^0-9.]/g, ''));
      const budget = isNaN(num) ? (raw || '[amount]') : '$' + num.toLocaleString('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const members = selectedComplex.numberOfCommitteeMembers?.toString() || '[number]';
      const tpl = key === 'aigAssociationLiabilityBc'
        ? systemSettings.emailTemplates?.aigAssociationLiabilityBc
        : systemSettings.emailTemplates?.aigAssociationLiabilityIsoc;
      const tags = { BC_NUMBER: selectedComplex.bcNumber, BC_NAME: selectedComplex.name, ADDRESS: address, MANAGER_NAME: managerName, APPROVED_BUDGET: budget, COMMITTEE_MEMBERS: members };
      return {
        label: 'AIG Association Liability Form',
        subject: tpl ? applyEmailTags(tpl.subject, tags) : `AIG Association Liability Proposal — BC ${selectedComplex.bcNumber} / ${selectedComplex.name}`,
        body: tpl ? applyEmailTags(tpl.body, tags) : `Dear [Broker / AIG Contact],\n\nPlease find attached the completed AIG Association Liability proposal form for Body Corporate ${selectedComplex.bcNumber}, ${selectedComplex.name}.\n\nKey details:\n  • Gross Income (Approved Budget): ${budget}\n  • Number of Committee Members: ${members}\n  • Activities: Body Corporate\n\nPlease process this renewal at your earliest convenience and confirm receipt. If any additional information is required, feel free to contact me directly.\n\nKind regards,\n${managerName}\nBody Corporate Manager\nProperty 101 Group`,
      };
    }
    return null;
  };

  const handlePreview = async (key: TemplateKey) => {
    const tpl = templates[key];
    if (!tpl || !selectedComplex) return;
    setPreviewing(true);
    setPreviewKey(key);
    try {
      const mammoth = await import('mammoth');
      const buffer = await resolveTemplate(tpl);
      const result = await mammoth.convertToHtml({ arrayBuffer: buffer });
      const data = buildMergeData(selectedComplex, selectedMeeting, assignedManager);
      let html = result.value;
      const sigHtml = assignedManager?.signatureUrl
        ? `<img src="${assignedManager.signatureUrl}" style="width:200px;height:auto;display:block;margin:8px 0;" />`
        : '';
      html = html.split('{{%Manager_Signature}}').join(sigHtml);
      html = html.split('{{Manager_Signature}}').join(sigHtml);
      // Mammoth may split {{Tag}} across multiple HTML elements; strip any HTML tags inside delimiters before replacing
      html = html.replace(/\{\{[\s\S]*?\}\}/g, m => '{{' + m.slice(2, -2).replace(/<[^>]*>/g, '') + '}}');
      Object.entries(data).forEach(([k, v]) => { html = html.split(`{{${k}}}`).join(v); });
      setPreviewHtml(html);
    } catch (e) {
      notice({ title: 'Preview not available', message: isPortalUpdatedError(e) ? PORTAL_UPDATED_MESSAGE : 'The uploaded template could not be read. Check that it is a Word .docx file.' });
    }
    setPreviewing(false);
  };

  const handleDownloadDocx = async (key: TemplateKey) => {
    const tpl = templates[key];
    if (!tpl || !selectedComplex) return;
    const meetingType = selectedMeeting?.type || 'AGM';
    const meetingDate = selectedMeeting?.date
      ? new Date(selectedMeeting.date + 'T00:00:00').toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' })
      : '';
    const docLabel = DOC_LABELS[key];
    const datePart = meetingDate ? ` - ${meetingType} ${meetingDate}` : '';
    const prefix = isIsoc ? 'IS' : 'BC';
    const filename = `${prefix} ${selectedComplex.bcNumber} ${selectedComplex.name}${datePart} ${docLabel}.docx`;
    const rawBuffer = await resolveTemplate(tpl).catch(() => null);
    if (!rawBuffer) { setDownloadMsg('Could not load template file. Please re-upload the template in Admin → Templates.'); return; }
    try {
      const sigUrl = assignedManager?.signatureUrl || '';
      const imageModule = new ImageModule({
        centered: false,
        fileType: 'docx',
        getImage: (tagValue: string) => {
          if (tagValue && tagValue.startsWith('data:')) return dataUrlToBuffer(tagValue);
          return new Uint8Array(0).buffer;
        },
        getSize: () => [200, 70],
      });
      const zip = new PizZip(rawBuffer);
      const docTpl = new Docxtemplater(zip, {
        paragraphLoop: true,
        linebreaks: true,
        modules: [imageModule],
        delimiters: { start: '{{', end: '}}' },
        nullGetter: () => '',
      });
      docTpl.render({ ...buildMergeData(selectedComplex, selectedMeeting, assignedManager), Manager_Signature: sigUrl });
      const out = docTpl.getZip().generate({
        type: 'blob',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(out as Blob);
      a.download = filename;
      a.click();
      URL.revokeObjectURL(a.href);
      offerMarkIssued(key);
    } catch (err: any) {
      // Any error — fall back to downloading the raw template file
      console.warn('Template merge failed, falling back to raw download. Error:', err?.message, err?.properties);
      const blob = new Blob([rawBuffer], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      a.click();
      URL.revokeObjectURL(a.href);
      setDownloadMsg('Downloaded without merging — merge tags in this template could not be auto-filled (shapes are not supported). The file is usable.');
      setTimeout(() => setDownloadMsg(null), 6000);
    }
  };

  const handleDownloadPdf = async (key: TemplateKey) => {
    const tpl = templates[key];
    if (!tpl || !selectedComplex) return;
    try {
      const mammoth = await import('mammoth');
      const buffer = await resolveTemplate(tpl);
      const result = await mammoth.convertToHtml({ arrayBuffer: buffer });
      const data = buildMergeData(selectedComplex, selectedMeeting, assignedManager);
      let html = result.value;
      const sigHtml = assignedManager?.signatureUrl
        ? `<img src="${assignedManager.signatureUrl}" style="width:200px;height:auto;display:block;margin:8px 0;" />`
        : '';
      html = html.split('{{%Manager_Signature}}').join(sigHtml);
      html = html.split('{{Manager_Signature}}').join(sigHtml);
      html = html.replace(/\{\{[\s\S]*?\}\}/g, m => '{{' + m.slice(2, -2).replace(/<[^>]*>/g, '') + '}}');
      Object.entries(data).forEach(([k, v]) => { html = html.split(`{{${k}}}`).join(v); });
      const win = window.open('', '_blank');
      if (!win) { notice({ title: 'The PDF window was blocked', message: 'Allow pop-ups for this site in your browser, then try again.' }); return; }
      win.document.write(
        `<!DOCTYPE html><html><head><meta charset="utf-8">` +
        `<style>` +
        `@page{margin:25.4mm;size:A4}` +
        `body{font-family:Calibri,Arial,sans-serif;font-size:11pt;padding:0;line-height:1.15;color:#000;-webkit-print-color-adjust:exact;print-color-adjust:exact}` +
        `p{margin:0 0 8pt 0}` +
        `a{color:inherit!important;text-decoration:none!important}` +
        `img{max-width:100%}` +
        `table{border-collapse:collapse;width:100%}` +
        `td,th{vertical-align:top;padding:2px 8px}` +
        `.no-print{background:#fff8e1;border:1px solid #f59e0b;border-radius:4px;padding:10px 14px;margin-bottom:16pt;font-size:10pt;font-family:Arial,sans-serif;color:#92400e}` +
        `@media print{.no-print{display:none}}` +
        `</style>` +
        `</head><body>` +
        `<div class="no-print">&#9432; Before saving as PDF: in the print dialog open <strong>More settings</strong> and uncheck <strong>Headers and footers</strong> to remove the URL and date strips.</div>` +
        `${html}</body></html>`
      );
      win.document.close();
      win.focus();
      setTimeout(() => win.print(), 400);
      offerMarkIssued(key);
    } catch (e) {
      notice({ title: 'The PDF could not be made', message: isPortalUpdatedError(e) ? PORTAL_UPDATED_MESSAGE : 'The uploaded template could not be read. Check that it is a Word .docx file.' });
    }
  };

  const handleDownloadWithWarning = (key: TemplateKey, format: 'docx' | 'pdf') => {
    if (MEETING_DEPENDENT_KEYS.has(key) && meetingWarning && meetingWarning.kind !== 'complete') {
      setPendingDownload({ key, format });
    } else {
      if (format === 'docx') handleDownloadDocx(key);
      else handleDownloadPdf(key);
    }
  };

  const buildConflictRegisterHtml = () => {
    if (!selectedComplex) return '';
    const template = systemSettings.conflictRegisterTemplate || DEFAULT_CONFLICT_REGISTER_TEMPLATE;
    const entries = selectedComplex.conflictRegister || [];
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
      .replace(/\{\{BC_NAME\}\}/g, selectedComplex.name || '')
      .replace(/\{\{BC_NUMBER\}\}/g, selectedComplex.bcNumber || '')
      .replace(/\{\{GENERATED_DATE\}\}/g, new Date().toLocaleDateString('en-NZ'))
      .replace(/\{\{CONFLICT_REGISTER_ROWS\}\}/g, rows);
  };

  const downloadConflictRegisterWord = () => {
    const html = buildConflictRegisterHtml();
    const wordHtml = `<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'><head><meta charset='utf-8'><title>Conflict Register - ${selectedComplex?.name}</title><style>body{font-family:Arial,sans-serif;margin:40px;}table{border-collapse:collapse;width:100%;}@page{size:A4 landscape;margin:20mm;}</style></head><body>${html}</body></html>`;
    const blob = new Blob(['﻿', wordHtml], { type: 'application/msword' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Conflict-Register-${selectedComplex?.name || selectedComplex?.bcNumber}.doc`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadConflictRegisterPdf = () => {
    const html = buildConflictRegisterHtml();
    const win = window.open('', '_blank');
    if (win) {
      win.document.write(`<!DOCTYPE html><html><head><title>Conflict Register - ${selectedComplex?.name}</title><style>body{font-family:Arial,sans-serif;margin:40px;}@page{size:A4 landscape;margin:20mm;}@media print{body{margin:0;}}</style></head><body>${html}</body></html>`);
      win.document.close();
      win.focus();
      setTimeout(() => win.print(), 500);
    }
  };

  const renderActionButtons = (key: TemplateKey) => {
    const hasEmail = key === 'noticeOfDelegation' || key === 'aigAssociationLiabilityBc' || key === 'aigAssociationLiabilityIsoc';
    return (
      <div key={key} className="space-y-1.5">
        <p className="text-[12px] font-bold text-slate-500 dark:text-slate-400">{LABELS[key]}</p>
        <div className="flex gap-2">
          <button
            onClick={() => handlePreview(key)}
            disabled={previewing || !templates[key]}
            className="flex-1 flex items-center justify-center gap-1.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold rounded-lg transition-colors disabled:opacity-40"
          >
            {previewing && previewKey === key ? <Loader2 size={12} className="animate-spin" /> : <Eye size={12} />}
            Preview
          </button>
          <button
            onClick={() => handleDownloadWithWarning(key, 'docx')}
            disabled={!templates[key]}
            className="flex-1 flex items-center justify-center gap-1.5 py-2 bg-[#2b579a] hover:bg-[#1e3f72] text-white text-xs font-bold rounded-lg transition-colors disabled:opacity-40"
          >
            <Download size={12} /> Word
          </button>
          <button
            onClick={() => handleDownloadWithWarning(key, 'pdf')}
            disabled={!templates[key]}
            className="flex-1 flex items-center justify-center gap-1.5 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-lg transition-colors disabled:opacity-40"
          >
            <Download size={12} /> PDF
          </button>
          {hasEmail && (
            <button
              onClick={() => { const d = buildEmailDraft(key); if (d) { setEmailModal(d); setEmailBody(d.body); setEmailCopied(false); } }}
              disabled={!selectedBcId}
              className="flex items-center gap-1.5 py-2 px-3 bg-pink-50 dark:bg-pink-900/20 hover:bg-pink-600 hover:text-white border border-pink-200 dark:border-pink-800 text-pink-700 dark:text-pink-400 text-xs font-bold rounded-lg transition-colors disabled:opacity-40"
            >
              <Mail size={12} /> Email
            </button>
          )}
        </div>
      </div>
    );
  };

  if (!hasPermission('generate_documents')) return <Navigate to="/" replace />;
  return (
    <>
    <div className="h-[calc(100vh-8rem)]">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 h-full">

        {/* Left panel */}
        <div className="lg:col-span-1 space-y-5 overflow-y-auto pr-1">
          <div>
            <h1 className="text-2xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
              <FileText className="text-pink-600 dark:text-pink-400" size={24} />
              Meeting Docs
            </h1>
            <p className="text-slate-500 dark:text-slate-400 text-sm mt-1">Select a complex and create its meeting documents.</p>
          </div>

          {/* Merge field reference */}
          {canManageTemplates && (
            <details className="bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 text-xs">
              <summary className="px-4 py-3 font-bold text-slate-500 dark:text-slate-400 cursor-pointer select-none text-[12px]">
                Merge Field Reference
              </summary>
              <div className="px-4 pb-3 space-y-0.5 text-slate-600 dark:text-slate-400 font-mono">
                {[
                  '{{BC_Number}}', '{{BC_Name}}', '{{BC_Address}}',
                  '{{Meeting_Day}}', '{{Meeting_Date}}', '{{Meeting_Time}}', '{{Meeting_Venue}}',
                  '{{Nomination_Due_Day}}', '{{Nomination_Due_Date}}', '{{Nomination_Due_Time}}',
                  '{{Current_Date}}',
                  '{{Manager_Name}}', '{{Manager_Title}}', '{{%Manager_Signature}}',
                ].map(tag => <p key={tag}>{tag}</p>)}
              </div>
            </details>
          )}

          {/* Generate section */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-4">
            <p className="text-[12px] font-bold text-slate-500 dark:text-slate-400">Generate</p>

            <div>
              <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Select complex</label>
              <div ref={searchRef} className="relative">
                <input
                  type="text"
                  placeholder="Search by name or BC number..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-white p-2.5 pr-8 text-sm outline-none focus:ring-2 focus:ring-pink-500 transition-colors"
                  value={searchQuery}
                  onChange={e => {
                    setSearchQuery(e.target.value);
                    setShowSuggestions(true);
                    if (!e.target.value) {
                      setSelectedBcId('');
                      setSelectedMeetingId('');
                      setPreviewHtml('');
                      setPreviewKey(null);
                    }
                  }}
                  onFocus={() => setShowSuggestions(true)}
                />
                {searchQuery && (
                  <button
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    onClick={() => { setSearchQuery(''); setSelectedBcId(''); setSelectedMeetingId(''); setPreviewHtml(''); setPreviewKey(null); setShowSuggestions(false); }}
                  >
                    <X size={14} />
                  </button>
                )}
                {showSuggestions && filteredComplexes.length > 0 && (
                  <ul className="absolute z-50 w-full mt-1 max-h-56 overflow-y-auto bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg">
                    {filteredComplexes.map(bc => (
                      <li
                        key={bc.id}
                        className={`px-3 py-2 text-sm cursor-pointer hover:bg-pink-50 dark:hover:bg-slate-700 ${bc.id === selectedBcId ? 'bg-pink-50 dark:bg-slate-700 font-semibold text-pink-700 dark:text-pink-400' : 'text-slate-700 dark:text-slate-200'}`}
                        onMouseDown={() => {
                          setSelectedBcId(bc.id);
                          setSearchQuery(`${bc.bcNumber} — ${bc.name}`);
                          setShowSuggestions(false);
                          setSelectedMeetingId('');
                          setPreviewHtml('');
                          setPreviewKey(null);
                        }}
                      >
                        <span className="font-mono text-[12px] text-slate-500 dark:text-slate-400 mr-1.5">{bc.bcNumber}</span>
                        {bc.name}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {selectedComplex && (
              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Select Meeting (optional)</label>
                <select
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-white p-2.5 text-sm outline-none focus:ring-2 focus:ring-pink-500 transition-colors"
                  value={selectedMeetingId}
                  onChange={e => { setSelectedMeetingId(e.target.value); setPreviewHtml(''); setPreviewKey(null); }}
                >
                  <option value="">-- No specific meeting --</option>
                  {[...(selectedComplex.meetings || [])]
                    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
                    .map(m => (
                      <option key={m.id} value={m.id}>
                        {m.date ? new Date(m.date + 'T00:00:00').toLocaleDateString('en-NZ') : 'TBC'} — {m.type}
                      </option>
                    ))}
                </select>
              </div>
            )}

            {selectedBcId && (
              <div className="space-y-3 pt-2 border-t dark:border-slate-700">
                <p className="text-[12px] font-semibold text-pink-600 dark:text-pink-400">
                  {isIsoc ? 'Incorporated Society' : 'Body Corporate'} Templates
                </p>
                {meetingWarning && (
                  <div className={`rounded-lg p-3 flex gap-2 items-start text-xs ${
                    meetingWarning.kind === 'complete'
                      ? 'bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 text-green-800 dark:text-green-300'
                      : 'bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 text-amber-800 dark:text-amber-300'
                  }`}>
                    {meetingWarning.kind === 'complete'
                      ? <CheckCircle2 size={13} className="flex-shrink-0 mt-0.5 text-green-600 dark:text-green-400" />
                      : <AlertTriangle size={13} className="flex-shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
                    }
                    <div className="flex-1 min-w-0">
                      {meetingWarning.kind === 'complete' ? (
                        <>
                          <p className="font-semibold">Meeting details complete</p>
                          <p className="mt-0.5 opacity-80">Date, time, venue and nomination due date are all set.</p>
                        </>
                      ) : (
                        <>
                          <p className="font-semibold">
                            {meetingWarning.kind === 'no-meeting' ? 'No meeting selected' : 'Meeting details incomplete'}
                          </p>
                          <p className="mt-0.5 opacity-80">These fields will be blank in generated documents:</p>
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {meetingWarning.missingFields.map(f => (
                              <span key={f} className="bg-amber-100 dark:bg-amber-900/40 px-1.5 py-0.5 rounded text-[12px] font-semibold">
                                {f}
                              </span>
                            ))}
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )}
                {activeKeys.map(renderActionButtons)}
                {!isIsoc && (
                  <div className="pt-3 border-t dark:border-slate-700 space-y-1.5">
                    <p className="text-[12px] font-bold text-slate-500 dark:text-slate-400">Conflict Register</p>
                    <div className="flex gap-2">
                      <button
                        onClick={downloadConflictRegisterWord}
                        className="flex-1 flex items-center justify-center gap-1.5 py-2 bg-slate-700 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 text-white text-xs font-bold rounded-lg transition-colors"
                      >
                        <Download size={12} /> Word
                      </button>
                      <button
                        onClick={downloadConflictRegisterPdf}
                        className="flex-1 flex items-center justify-center gap-1.5 py-2 bg-pink-600 hover:bg-pink-700 text-white text-xs font-bold rounded-lg transition-colors"
                      >
                        <Download size={12} /> PDF
                      </button>
                    </div>
                  </div>
                )}
                <p className="text-[12px] text-slate-500 dark:text-slate-400 italic">PDF opens a print dialog — select "Save as PDF".</p>
              </div>
            )}
          </div>
        </div>

        {/* Right panel — preview */}
        <div className="lg:col-span-2 bg-slate-200 dark:bg-slate-950 rounded-3xl border border-slate-300 dark:border-slate-800 flex flex-col h-full overflow-hidden relative shadow-inner">
          <div className="absolute inset-0 overflow-hidden">
            {previewHtml ? (
              <iframe
                className="w-full h-full border-0"
                srcDoc={buildIframeSrcDoc(previewHtml)}
                title="Document Preview"
              />
            ) : (
              <div className="flex flex-col items-center justify-center text-slate-700 dark:text-slate-400 h-full p-12 text-center">
                <FileText size={64} className="mb-6 opacity-10 text-pink-600 dark:text-pink-400" />
                <h3 className="font-bold text-slate-700 dark:text-slate-400 text-sm mb-2">
                  Template Preview
                </h3>
                <p className="max-w-xs text-xs italic">
                  Upload a Word template, select a property, then click Preview to see the merged document.
                </p>
              </div>
            )}
          </div>
        </div>

      </div>
    </div>

    {/* Missing meeting fields warning modal */}
    {pendingDownload && (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        onClick={e => { if (e.target === e.currentTarget) setPendingDownload(null); }}
      >
        <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-md">
          <div className="flex items-center gap-3 p-5 border-b dark:border-slate-700">
            <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-900/30 flex items-center justify-center flex-shrink-0">
              <AlertTriangle size={16} className="text-amber-700 dark:text-amber-400" />
            </div>
            <div>
              <p className="font-bold text-slate-800 dark:text-white text-sm">
                {meetingWarning?.kind === 'no-meeting' ? 'No meeting selected' : 'Meeting details incomplete'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">{DOC_LABELS[pendingDownload.key]}</p>
            </div>
          </div>
          <div className="p-5 space-y-3">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {meetingWarning?.kind === 'no-meeting'
                ? 'This document contains meeting-specific fields. Without a meeting selected, those fields will be blank in the downloaded file.'
                : 'The selected meeting is missing some fields. These will be blank in the downloaded file. You may want to update the meeting first.'}
            </p>
            {meetingWarning?.missingFields && meetingWarning.missingFields.length > 0 && (
              <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 rounded-lg p-3">
                <p className="text-[12px] font-bold text-amber-700 dark:text-amber-400 mb-2">Fields that will be blank</p>
                <div className="space-y-1">
                  {meetingWarning.missingFields.map(f => (
                    <div key={f} className="flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-400 flex-shrink-0" />
                      {f}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div className="flex gap-2 justify-end p-5 pt-0">
            <button
              onClick={() => setPendingDownload(null)}
              className="px-4 py-2 rounded-lg text-sm font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={() => {
                const { key, format } = pendingDownload;
                setPendingDownload(null);
                if (format === 'docx') handleDownloadDocx(key);
                else handleDownloadPdf(key);
              }}
              className="px-4 py-2 rounded-lg text-sm font-semibold bg-amber-100 dark:bg-amber-900/40 hover:bg-amber-200 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-700 transition-colors"
            >
              Download anyway
            </button>
          </div>
        </div>
      </div>
    )}

    {/* Download fallback toast */}
    {downloadMsg && (
      <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-start gap-3 max-w-md w-full mx-4 bg-amber-50 dark:bg-amber-900/80 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 rounded-xl shadow-lg px-4 py-3">
        <AlertTriangle size={16} className="flex-shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
        <p className="text-sm flex-1">{downloadMsg}</p>
        <button onClick={() => setDownloadMsg(null)} className="text-amber-700 dark:text-amber-400 hover:text-amber-600 dark:hover:text-amber-200 flex-shrink-0">
          <X size={14} />
        </button>
      </div>
    )}

    {/* Email draft modal */}

    {emailModal && (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        onClick={e => { if (e.target === e.currentTarget) { setEmailModal(null); setEmailCopied(false); } }}
      >
        <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-lg">
          <div className="flex items-center justify-between p-5 border-b dark:border-slate-700">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-pink-50 dark:bg-pink-900/30 flex items-center justify-center">
                <Mail size={16} className="text-pink-600 dark:text-pink-400" />
              </div>
              <div>
                <p className="font-bold text-slate-800 dark:text-white text-sm">Draft Email</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">{emailModal.label}</p>
              </div>
            </div>
            <button onClick={() => { setEmailModal(null); setEmailCopied(false); }} className="text-slate-500 dark:text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1">
              <X size={18} />
            </button>
          </div>
          <div className="p-5 space-y-4">
            <div>
              <p className="text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1.5">Subject</p>
              <div className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 select-all">
                {emailModal.subject}
              </div>
            </div>
            <div>
              <p className="text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1.5">Body — edit before copying</p>
              <textarea
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2.5 text-sm text-slate-700 dark:text-slate-200 resize-y min-h-[200px] outline-none focus:ring-2 focus:ring-pink-500 leading-relaxed"
                value={emailBody}
                onChange={e => setEmailBody(e.target.value)}
              />
            </div>
            <p className="text-[12px] text-slate-500 dark:text-slate-400">Text is fully editable — adjust wording before copying.</p>
          </div>
          <div className="flex items-center justify-between px-5 pb-5">
            <p className="text-[12px] text-slate-500 dark:text-slate-400">BC: <span className="font-semibold text-slate-500 dark:text-slate-400">{selectedComplex?.bcNumber} — {selectedComplex?.name}</span></p>
            <button
              onClick={() => {
                navigator.clipboard.writeText(`Subject: ${emailModal.subject}\n\n${emailBody}`).then(() => {
                  setEmailCopied(true);
                  setTimeout(() => setEmailCopied(false), 2200);
                });
              }}
              className={`flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl transition-colors ${emailCopied ? 'bg-emerald-700 text-white' : 'bg-pink-600 hover:bg-pink-700 text-white'}`}
            >
              {emailCopied ? <><Check size={13} /> Copied!</> : <><Copy size={13} /> Copy to Clipboard</>}
            </button>
          </div>
        </div>
      </div>
    )}
    </>
  );
};

export default MeetingDocsTest;
