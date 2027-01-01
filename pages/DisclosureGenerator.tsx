
import React, { useState, useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { doc, getDoc, updateDoc, arrayUnion } from 'firebase/firestore';
import PizZip from 'pizzip';
import Docxtemplater from 'docxtemplater';
import ImageModule from 'docxtemplater-image-module-free';
import { FileSignature, Download, Loader2, FileText, Edit3, Eye, AlertTriangle, DollarSign, CheckCircle2 } from 'lucide-react';
import { db } from '../firebase';
import { useData } from '../contexts/DataContext';
import { useAuth } from '../contexts/AuthContext';
import { Contractor, TemplateFileRecord } from '../types';
import { MeteredAnswer, MeteredInput, buildMeteredStatement, defaultMeteredAnswer, getMeteredProblem, getWaterArrangement } from '../utils/waterCharges';
import { isPortalUpdatedError, PORTAL_UPDATED_MESSAGE } from '../utils/portalUpdated';
import { parseDate, localToday, addDays } from '../utils/dates';
import { useDialog } from '../contexts/DialogContext';

// Minimal 1×1 transparent GIF used as fallback when no signature is available
const TRANSPARENT_GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

const formatNZD = (val: string | undefined, placeholder = '[Amount]'): string => {
  if (!val) return placeholder;
  const num = parseFloat(val.replace(/[^0-9.-]/g, ''));
  if (isNaN(num)) return val;
  return `$${num.toLocaleString('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const MONTH_MAP: Record<string, number> = {
    jan:0,january:0,feb:1,february:1,mar:2,march:2,apr:3,april:3,
    may:4,jun:5,june:5,jul:6,july:6,aug:7,august:7,
    sep:8,september:8,oct:9,october:9,nov:10,november:10,dec:11,december:11,
};

function parseDayMonth(str: string): { day: number; month: number } | null {
    const match = str.trim().match(/^(\d{1,2})[\s\-\/]([a-zA-Z]+)$/);
    if (!match) return null;
    const month = MONTH_MAP[match[2].toLowerCase()];
    if (month === undefined) return null;
    return { day: parseInt(match[1]), month };
}

function deriveFyDates(startStr: string, endStr: string) {
    const start = parseDayMonth(startStr);
    const end = parseDayMonth(endStr);
    if (!start || !end) return { fyStart: startStr, fyEnd: endStr, lastFinancialStatement: '[Balance Date]' };
    const today = new Date();
    const currentYear = today.getFullYear();
    const fyStartThisYear = new Date(currentYear, start.month, start.day);
    const fyStartYear = today >= fyStartThisYear ? currentYear : currentYear - 1;
    const fyEndYear = fyStartYear + 1;
    const fyStartDate = new Date(fyStartYear, start.month, start.day);
    const lastStmtDate = addDays(fyStartDate, -1);
    return {
        fyStart: `${start.day} ${MONTH_NAMES[start.month]} ${fyStartYear}`,
        fyEnd: `${end.day} ${MONTH_NAMES[end.month]} ${fyEndYear}`,
        lastFinancialStatement: `${lastStmtDate.getDate()} ${MONTH_NAMES[lastStmtDate.getMonth()]} ${lastStmtDate.getFullYear()}`,
    };
}

// True when both dates can be read and the year ends the day before it starts again.
function isFullFinancialYear(startStr: string, endStr: string): boolean {
    const start = parseDayMonth(startStr);
    const end = parseDayMonth(endStr);
    if (!start || !end) return false;
    const dayBefore = new Date(2025, start.month, start.day - 1);
    return dayBefore.getMonth() === end.month && (dayBefore.getDate() === end.day || (end.month === 1 && end.day === 29));
}

function deriveLtmpNextRenewal(lastRenewalDateStr: string): string {
    if (!lastRenewalDateStr) return '[Date]';
    const d = parseDate(lastRenewalDateStr);
    if (!d) return '[Date]';
    d.setFullYear(d.getFullYear() + 3);
    return `${d.getDate()} ${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`;
}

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
        for(var i=1;i<n;i++){var d=document.createElement('div');d.className='pg-sep';d.style.top=(i*PX-10)+'px';b.appendChild(d);}
    }
    window.addEventListener('load',function(){setTimeout(run,300);});
    })();</script></body></html>`;

const DisclosureGenerator: React.FC = () => {
  const { complexes, contractors, managers, invoices, addInvoice, pricingTiers, systemSettings } = useData();
  const { user, hasPermission } = useAuth();
  const { notice } = useDialog();

  const [selectedBcId, setSelectedBcId] = useState<string>('');
  const [complexSearch, setComplexSearch] = useState('');
  const [showComplexDropdown, setShowComplexDropdown] = useState(false);
  const [docType, setDocType] = useState<'s146' | 's147' | 'cpl'>('s146');
  const [unitNumber, setUnitNumber] = useState<string>('');
  const [unitLevy, setUnitLevy] = useState<string>('');
  const [ownerName, setOwnerName] = useState<string>('');
  const [ownerAddress, setOwnerAddress] = useState<string>('');
  const [lawyerName, setLawyerName] = useState<string>('');
  const [lawyerAddress, setLawyerAddress] = useState<string>('');
  const [lawyerEmail, setLawyerEmail] = useState<string>('');
  const [instalmentAmount, setInstalmentAmount] = useState<string>('');
  const [unitLevyIsAuto, setUnitLevyIsAuto] = useState<boolean>(false);
  const [instalmentIsAuto, setInstalmentIsAuto] = useState<boolean>(false);
  const [outstandingItems, setOutstandingItems] = useState<Array<{description: string; amount: string}>>([]);
  const [outstandingItemsCustomised, setOutstandingItemsCustomised] = useState(false);
  const [legalProceedings, setLegalProceedings] = useState<boolean>(false);
  const [ruleChangeAfterS146, setRuleChangeAfterS146] = useState(false);
  const [pcdsPreparationDate, setPcdsPreparationDate] = useState(() => localToday());
  // null = staff have not changed it, so the value saved on the complex applies
  const [waterReadingDateEdit, setWaterReadingDateEdit] = useState<string | null>(null);
  const [meteredAnswerChoice, setMeteredAnswerChoice] = useState<MeteredAnswer | null>(null);
  const [meteredOverride, setMeteredOverride] = useState(false);
  const [waterAmountOutstanding, setWaterAmountOutstanding] = useState('');
  const [lastWaterCharge, setLastWaterCharge] = useState('');
  const [docxTemplates, setDocxTemplates] = useState<Partial<Record<string, TemplateFileRecord>>>({});
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewing, setPreviewing] = useState(false);
  const [invoiceEnabled, setInvoiceEnabled] = useState(false);
  const [invoiceTierId, setInvoiceTierId] = useState('');
  const [invoiceCustomAmount, setInvoiceCustomAmount] = useState('');
  const [invoiceCreating, setInvoiceCreating] = useState(false);
  const [invoiceSuccess, setInvoiceSuccess] = useState(false);
  const [showDuplicateConfirm, setShowDuplicateConfirm] = useState(false);
  const [duplicateReason, setDuplicateReason] = useState('');
  const [pendingDownload, setPendingDownload] = useState<'docx' | null>(null);

  const selectedComplex = complexes.find(c => c.id === selectedBcId);

  const getUnitLevyData = (unitNum: string): { annual: number; instalment: number | null } | null => {
    const reg = selectedComplex?.unitRegister;
    if (!reg || !reg.length) return null;
    const unit = reg.find(u => u.unitNumber === unitNum);
    if (!unit) return null;
    const totalUI = reg.reduce((s, u) => s + u.utilityInterest, 0);
    if (totalUI === 0) return null;
    const budget = parseFloat((selectedComplex?.approvedBudget || '').replace(/[^0-9.]/g, ''));
    if (isNaN(budget) || budget <= 0) return null;
    const annual = (unit.utilityInterest / totalUI) * budget;
    const n = parseInt(selectedComplex?.levyInstalments || '0');
    return { annual, instalment: n > 0 ? annual / n : null };
  };

  const activeTier = pricingTiers.find(t => t.id === invoiceTierId);
  const invoiceAmount = invoiceTierId === 'other'
    ? invoiceCustomAmount
    : (activeTier ? String(activeTier.amountExclGst) : '');
  const duplicateInvoice = invoiceEnabled && selectedBcId && unitNumber.trim()
    ? invoices.find(inv =>
        inv.complexId === selectedBcId &&
        inv.documentType === docType.toUpperCase() &&
        inv.unitReference.toLowerCase().trim() === unitNumber.toLowerCase().trim() &&
        !inv.recoveredAt &&
        !inv.deletedAt
      )
    : undefined;
  const meteredAnswer: MeteredAnswer = meteredAnswerChoice ?? defaultMeteredAnswer(selectedComplex?.waterRateDescription);
  const waterReadingDate = waterReadingDateEdit ?? selectedComplex?.waterLastReadingDate ?? '';
  const meteredInput: MeteredInput = {
    description: selectedComplex?.waterRateDescription,
    answer: meteredAnswer,
    readingDate: waterReadingDate,
    amountOutstanding: waterAmountOutstanding,
    lastCharge: lastWaterCharge,
    agentName: contractors.find(c => c.id === selectedComplex?.waterRateContractorId)?.name || '',
  };
  const waterArrangement = getWaterArrangement(selectedComplex?.waterRateDescription);
  // The complex's setting answers the question for own-meter, in-levy and agent complexes.
  const meteredFromSetting = waterArrangement === 'agent' || (!meteredOverride && (waterArrangement === 'own_meter' || waterArrangement === 'included'));
  const meteredProblem = docType === 's147' && selectedComplex ? getMeteredProblem(meteredInput) : null;
  // Water figures belong to one unit and one document, so they never carry over to another.
  const resetWater = () => {
    setMeteredAnswerChoice(null);
    setMeteredOverride(false);
    setWaterReadingDateEdit(null);
    setWaterAmountOutstanding('');
    setLastWaterCharge('');
  };
  const levyHint = selectedComplex?.approvedBudget && selectedComplex?.units
    ? `= $${(Number(selectedComplex.approvedBudget) / Number(selectedComplex.units)).toLocaleString('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (budget ÷ units)`
    : null;
  const missingInstallmentYear = (selectedComplex?.levyDueDateSchedule || []).some(e => !e.year);
  const outstandingTotal = outstandingItems.reduce((sum, item) => sum + (parseFloat(item.amount) || 0), 0);

  const filteredComplexes = complexSearch
    ? complexes.filter(c => c.name.toLowerCase().includes(complexSearch.toLowerCase()) || c.bcNumber.toLowerCase().includes(complexSearch.toLowerCase()))
    : complexes;
  const broker = contractors.find(c => c.name === selectedComplex?.insuranceBroker);
  const manager = managers.find(m => m.name === selectedComplex?.managerName);
  const currentTemplate = docxTemplates[docType];
  // S146 details that would print as a blank or placeholder. A reminder only: it never stops the download.
  const s146Missing = docType === 's146' && selectedComplex ? {
    here: [
      !unitNumber.trim() && 'Unit',
      !unitLevy.trim() && 'Annual levy',
      !ownerName.trim() && 'Owner name',
      !ownerAddress.trim() && 'Owner address',
    ].filter((x): x is string => !!x),
    complex: [
      !selectedComplex.operatingFundBalance && 'Operating fund balance',
      !selectedComplex.reserveFundBalance && 'Reserve fund balance',
      !selectedComplex.ltmpLastRenewalDate && 'Maintenance plan (LTMP) date',
      !selectedComplex.waterRateDescription && 'Water option',
      waterArrangement === 'agent' && !meteredInput.agentName && 'Water utility agent',
      !isFullFinancialYear(selectedComplex.financialYearStart || '1 April', selectedComplex.financialYearEnd || '31 March') && 'Financial year dates (missing or not a full year)',
      !broker && 'Insurance broker',
      broker && !broker.notingInstructions?.trim() && `Noting instructions for ${broker.name} (Contractors page)`,
    ].filter((x): x is string => !!x),
  } : null;

  useEffect(() => {
    const keys = ['s146', 's147', 'cpl'];
    Promise.all(keys.map(k => getDoc(doc(db, 'templates_v2', k)))).then(snaps => {
      const loaded: Partial<Record<string, TemplateFileRecord>> = {};
      snaps.forEach((snap, i) => { if (snap.exists()) loaded[keys[i]] = snap.data() as TemplateFileRecord; });
      setDocxTemplates(loaded);
    });
  }, []);

  useEffect(() => {
    setUnitNumber('');
    setUnitLevy('');
    setOwnerName('');
    setOwnerAddress('');
    setLawyerName('');
    setLawyerAddress('');
    setLawyerEmail('');
    setInstalmentAmount('');
    setUnitLevyIsAuto(false);
    setInstalmentIsAuto(false);
    setOutstandingItems([]);
    setOutstandingItemsCustomised(false);
    setLegalProceedings(false);
    setRuleChangeAfterS146(false);
    setPcdsPreparationDate(localToday());
    resetWater();
    setPreviewHtml('');
    setInvoiceEnabled(false);
    setInvoiceTierId('');
    setInvoiceCustomAmount('');
    setInvoiceSuccess(false);
    setPendingDownload(null);
    setShowDuplicateConfirm(false);
    setDuplicateReason('');
  }, [selectedBcId]);

  // Auto-populate outstanding items for CPL and S147 when complex/docType/unit changes.
  // instalmentAmount is used as a closure variable (not a dep) so manual edits don't re-trigger.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!selectedComplex || (docType !== 'cpl' && docType !== 's147')) return;
    if (outstandingItemsCustomised) return;
    const autoItems: Array<{description: string; amount: string}> = [];
    if (docType === 'cpl') {
      const cplTier = pricingTiers.find(t => t.name.toLowerCase().includes('cpl'));
      if (cplTier) autoItems.push({ description: 'Certificate of Proprietor Liability', amount: (cplTier.amountExclGst * 1.15).toFixed(2) });
    }
    const instAmt = instalmentAmount;
    if (instAmt) {
      const today = new Date(); today.setHours(0, 0, 0, 0);
      const schedule = selectedComplex.levyDueDateSchedule || [];
      const n = parseInt(selectedComplex.levyInstalments || '0');
      schedule.slice(0, n).forEach((entry, i) => {
        if (!entry.year) return;
        const dueDate = new Date(entry.year, entry.month - 1, entry.day);
        if (dueDate >= today) {
          autoItems.push({
            description: `Levy Instalment ${i + 1} due ${entry.day} ${MONTH_NAMES[entry.month - 1]} ${entry.year} (invoice not yet raised)`,
            amount: instAmt,
          });
        }
      });
    }
    setOutstandingItems(autoItems);
  }, [selectedBcId, docType, unitNumber, outstandingItemsCustomised]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-select CPL pricing tier when invoice is enabled on CPL doc type
  useEffect(() => {
    if (!invoiceEnabled || docType !== 'cpl' || invoiceTierId || !pricingTiers.length) return;
    const cplTier = pricingTiers.find(t => t.name.toLowerCase().includes('cpl'));
    if (cplTier) setInvoiceTierId(cplTier.id);
  }, [invoiceEnabled, docType, invoiceTierId, pricingTiers]);

  const formatStatutory = (isYes?: boolean, details?: string) =>
    !isYes ? 'No' : (details ? `Yes - ${details}` : 'Yes');

  const getInsuranceNoting = (brk?: Contractor) => {
    if (!brk) return 'TBC';
    if (brk.notingRequirements?.length) return `${brk.name} (${brk.notingRequirements.map(r => r.detail).join(', ')})`;
    return `${brk.name} (${brk.email || 'info@prop101.co.nz'})`;
  };

  const generateLevyItems = (): Array<{ desc: string; amount: string }> => {
    if (!selectedComplex) return [];
    const n = parseInt(selectedComplex.levyInstalments || '0');
    if (n <= 0 || n > 12) return [];
    const schedule = selectedComplex.levyDueDateSchedule;
    if (!schedule || schedule.length < n) return [];
    const fyStartParsed = parseDayMonth(selectedComplex.financialYearStart || '1 April');
    const fyEndParsed = parseDayMonth(selectedComplex.financialYearEnd || '31 March');
    if (!fyStartParsed || !fyEndParsed) return [];
    const today = new Date();
    const cy = today.getFullYear();
    const fyStartYear = today >= new Date(cy, fyStartParsed.month, fyStartParsed.day) ? cy : cy - 1;
    const fyStart = new Date(fyStartYear, fyStartParsed.month, fyStartParsed.day);
    const monthsPerPeriod = 12 / n;
    const addMonths = (d: Date, m: number): Date => { const r = new Date(d); r.setMonth(r.getMonth() + m); return r; };
    const fmtDate = (d: Date) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
    const amtStr = instalmentAmount ? formatNZD(instalmentAmount, '[Amount]') : '[Instalment Amount]';
    return Array.from({ length: n }, (_, i) => {
      const periodStart = addMonths(fyStart, i * monthsPerPeriod);
      const periodEnd = addDays(addMonths(fyStart, (i + 1) * monthsPerPeriod), -1);
      const sch = schedule[i];
      const dueYear = (sch.month - 1) >= fyStartParsed.month ? fyStartYear : fyStartYear + 1;
      const dueDate = new Date(dueYear, sch.month - 1, sch.day);
      const dueDateStr = `${sch.day} ${MONTH_NAMES[sch.month - 1]} ${dueYear}`;
      const desc = `Levy Instalment (${fmtDate(periodStart)} - ${fmtDate(periodEnd)}) - ${dueDate <= today ? `Due on ${dueDateStr}` : 'Invoice not yet raised'}`;
      return { desc, amount: amtStr };
    });
  };

  const buildMergeData = (): Record<string, unknown> => {
    if (!selectedComplex) return {};
    const fyDates = deriveFyDates(selectedComplex.financialYearStart || '1 April', selectedComplex.financialYearEnd || '31 March');
    const remediationText = selectedComplex.remedialWorkDone
      ? (systemSettings.disclosureRemediationParagraph || 'You will need to arrange for the statement to be signed before providing it to any interested parties. The responsibility for disclosure rests with the vendor, therefore, please ensure all documents are checked for accuracy prior to signing. Especially with regard to item (1)(a) & disclosing information on the levies & remedial project as per updates provided to owners by the Body Corporate.')
      : (systemSettings.disclosureStandardParagraph || 'You will need to arrange for the statement to be signed before providing it to any interested parties. The responsibility for disclosure rests with the vendor, therefore, please ensure all documents are checked for accuracy prior to signing.');
    const vals = {
      bcName:               selectedComplex.name,
      bcNumber:             selectedComplex.bcNumber,
      bcAddress:            selectedComplex.address,
      currentDate:          new Date().toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' }),
      unitNumber:           unitNumber || '[Unit]',
      unitLevy:             formatNZD(unitLevy, '[Levy Amount]'),
      ownerName:            ownerName || '[Owner Name]',
      ownersAddress:        ownerAddress || '[Owner Address]',
      fyStart:              fyDates.fyStart,
      fyEnd:                fyDates.fyEnd,
      lastFinancialStatement: fyDates.lastFinancialStatement,
      insuranceNoting:      getInsuranceNoting(broker),
      insuranceUnderwriter: selectedComplex.insuranceUnderwriter || 'TBC',
      insuranceExpiry:      selectedComplex.insuranceExpiry || 'TBC',
      remediationText,
      managerName:          manager?.name || selectedComplex.managerName || '',
      managerTitle:         manager?.title || 'Body Corporate Manager',
      managerEmail:         manager?.email || '',
      weathertightnessClaim:         formatStatutory(selectedComplex.weathertightnessClaimMade, selectedComplex.weathertightnessClaimDetails),
      weathertightnessRemediated:    formatStatutory(selectedComplex.weathertightnessRemediatedWithoutClaim, selectedComplex.weathertightnessRemediatedDetails),
      weathertightnessNotRemediated: formatStatutory(selectedComplex.weathertightnessNotRemediated, selectedComplex.weathertightnessNotRemediatedDetails),
      earthquakeProne:               formatStatutory(selectedComplex.earthquakeProneIssues, selectedComplex.earthquakeProneDetails),
      anyOtherSignificantDefects:    formatStatutory(selectedComplex.anyOtherSignificantDefects, selectedComplex.anyOtherSignificantDefectsDetails),
      proceedingsInCourt:            formatStatutory(selectedComplex.involvedInProceedings, selectedComplex.proceedingsInCourt),
      proceedingsPendingAgainst:     selectedComplex.proceedingsPendingAgainst ? 'Yes' : 'No',
      proceedingsInitiatedBy:        selectedComplex.proceedingsInitiatedBy ? 'Yes' : 'No',
      proceedingsIntendedToInitiate: selectedComplex.proceedingsIntendedToInitiate ? 'Yes' : 'No',
      writtenClaimByBC:              selectedComplex.writtenClaimByBC ? 'Yes' : 'No',
      operatingFundBalance: formatNZD(selectedComplex.operatingFundBalance),
      reserveFundBalance:   formatNZD(selectedComplex.reserveFundBalance),
      ltmpLastRenewal:      selectedComplex.ltmpLastRenewalDate
        ? new Date(selectedComplex.ltmpLastRenewalDate).toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' })
        : '[Date]',
      ltmpNextRenewal:      deriveLtmpNextRenewal(selectedComplex.ltmpLastRenewalDate || ''),
      ltmpPreparedBy:       selectedComplex.ltmpCompletedBy || '',
      waterRate:            selectedComplex.waterRateDescription || '[Rate Details]',
      waterRateProvider:    (() => { const a = contractors.find(c => c.id === selectedComplex.waterRateContractorId); return a?.name || ''; })(),
      waterRateProviderPhone: (() => { const a = contractors.find(c => c.id === selectedComplex.waterRateContractorId); return a?.phone ? `Phone Number: ${a.phone}` : ''; })(),
      waterRateProviderEmail: (() => { const a = contractors.find(c => c.id === selectedComplex.waterRateContractorId); return a?.email ? `Email: ${a.email}` : ''; })(),
      gstText:              selectedComplex.isGstRegistered ? ' inclusive of GST' : '',
      brokerNoting:         broker?.notingInstructions || '',
      brokerName:           broker?.name || '',
      lawyerName:           lawyerName || '[Lawyer Name]',
      lawyerAddress:        lawyerAddress || '[Lawyer Address]',
      lawyerEmail:          lawyerEmail || '[Lawyer Email]',
      bcAccountName:        selectedComplex.bcAccountName || '[Account Name]',
      bcAccountNumber:      selectedComplex.bcAccountNumber || '[Account Number]',
      levyInstalments:      selectedComplex.levyInstalments || '[Number]',
      levyDueDates:         (() => {
        const schedule = selectedComplex.levyDueDateSchedule;
        if (schedule && schedule.length > 0) {
          const fyStartParsed = parseDayMonth(selectedComplex.financialYearStart || '1 April');
          const today = new Date();
          const cy = today.getFullYear();
          const fyStartYear = fyStartParsed
            ? (today >= new Date(cy, fyStartParsed.month, fyStartParsed.day) ? cy : cy - 1)
            : cy;
          const fyEndYear = fyStartYear + 1;
          return schedule.map(e => {
            const year = fyStartParsed && (e.month - 1) >= fyStartParsed.month ? fyStartYear : fyEndYear;
            return `${e.day} ${MONTH_NAMES[e.month - 1]} ${year}`;
          }).join(', ');
        }
        return selectedComplex.levyDueDates || '[Due Dates]';
      })(),
      instalmentAmount:     formatNZD(instalmentAmount, '[Instalment Amount]'),
      levyOutstanding:      `$${outstandingTotal.toLocaleString('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      legalProceedings:     legalProceedings ? 'has been' : 'has not been',
      ruleChangeAfterS146:  ruleChangeAfterS146 ? 'have' : 'have not',
      meteredCharges:       meteredAnswer === 'unpaid' ? 'are' : 'are not',
      meteredStatement:     buildMeteredStatement(meteredInput),
      waterReadingDate:     (() => {
        if (!waterReadingDate) return '[Reading Date]';
        const d = new Date(waterReadingDate + 'T00:00:00');
        const day = d.getDate().toString().padStart(2, '0');
        const month = d.toLocaleString('en-NZ', { month: 'long' });
        return `${day} ${month} ${d.getFullYear()}`;
      })(),
      waterAmountOutstanding: formatNZD(waterAmountOutstanding, '[Amount]'),
      lastWaterMeterReading: '',
      lastWaterCharge:      formatNZD(lastWaterCharge, ''),
      invoiceAmount:        formatNZD(invoiceAmount, '[Invoice Amount]'),
      pcdsPreparationDate:  (() => {
        if (!pcdsPreparationDate) return '[PCDS Date]';
        const d = new Date(pcdsPreparationDate + 'T00:00:00');
        const day = d.getDate().toString().padStart(2, '0');
        const month = d.toLocaleString('en-NZ', { month: 'long' });
        return `${day} ${month} ${d.getFullYear()}`;
      })(),
    };
    // Provide both TitleCase and lowercase_underscore variants so the template works
    // regardless of which naming convention was used when designing the Word file.
    return {
      // TitleCase
      BC_Name: vals.bcName, BC_Number: vals.bcNumber, BC_Address: vals.bcAddress,
      Current_Date: vals.currentDate, Unit_Number: vals.unitNumber, Unit_Levy: vals.unitLevy,
      Owner_Name: vals.ownerName, Owners_Address: vals.ownersAddress,
      FY_Start: vals.fyStart, FY_End: vals.fyEnd, Last_Financial_Statement: vals.lastFinancialStatement,
      Insurance_Noting: vals.insuranceNoting, Insurance_Underwriter: vals.insuranceUnderwriter, Insurance_Expiry: vals.insuranceExpiry,
      Remediation_Text: vals.remediationText,
      Manager_Name: vals.managerName, Manager_Title: vals.managerTitle, Manager_Email: vals.managerEmail,
      Weathertightness_Claim: vals.weathertightnessClaim, Weathertightness_Remediated: vals.weathertightnessRemediated,
      Weathertightness_Not_Remediated: vals.weathertightnessNotRemediated,
      Earthquake_Prone: vals.earthquakeProne, Any_Other_Significant_Defects: vals.anyOtherSignificantDefects,
      Proceedings_In_Court: vals.proceedingsInCourt,
      Proc_Pending_Against: vals.proceedingsPendingAgainst,
      Proc_Initiated_By: vals.proceedingsInitiatedBy,
      Proc_Intended_To_Initiate: vals.proceedingsIntendedToInitiate,
      Written_Claim_By_BC: vals.writtenClaimByBC,
      Operating_Fund_Balance: vals.operatingFundBalance, Reserve_Fund_Balance: vals.reserveFundBalance,
      LTMP_Last_Renewal: vals.ltmpLastRenewal, LTMP_Last_Renewal_Date: vals.ltmpLastRenewal,
      LTMP_Next_Renewal: vals.ltmpNextRenewal, LTMP_Next_Renewal_Date: vals.ltmpNextRenewal,
      LTMP_Prepared_By: vals.ltmpPreparedBy,
      Water_Rate: vals.waterRate, Water_Rate_Provider: vals.waterRateProvider,
      Water_Rate_Provider_Phone: vals.waterRateProviderPhone, Water_Rate_Provider_Email: vals.waterRateProviderEmail,
      Gst_Text: vals.gstText, Broker_Noting: vals.brokerNoting, Broker: vals.brokerName, Broker_Name: vals.brokerName,
      Lawyer_Name: vals.lawyerName, Lawyer_Address: vals.lawyerAddress, Lawyer_Email: vals.lawyerEmail,
      BC_Account_Name: vals.bcAccountName, BC_Account_Number: vals.bcAccountNumber,
      Levy_Instalments: vals.levyInstalments, Levy_Due_Dates: vals.levyDueDates,
      Instalment_Amount: vals.instalmentAmount, Levy_Outstanding: vals.levyOutstanding,
      Legal_Proceedings: vals.legalProceedings,
      Rule_change_after_S146_issued: vals.ruleChangeAfterS146,
      PCDS_Preparation_Date: vals.pcdsPreparationDate,
      Insurance_Company: vals.insuranceUnderwriter,
      Metered_Charges: vals.meteredCharges,
      Metered_Charges_Statement: vals.meteredStatement,
      Water_Reading_Date: vals.waterReadingDate,
      Water_Amount_Outstanding: vals.waterAmountOutstanding,
      Last_Water_Meter_Reading: vals.lastWaterMeterReading,
      Last_Water_Charge: vals.lastWaterCharge,
      Invoice_Amount: vals.invoiceAmount,
      Outstanding_Items: outstandingItems.map((item, idx) => {
        const roman = ['i','ii','iii','iv','v','vi','vii','viii','ix','x'];
        return { Index: `(${roman[idx] ?? String(idx + 1)})`, Description: item.description || '', Amount: formatNZD(item.amount, '') };
      }),
      // Levy instalment breakdown (auto-generated from FY schedule)
      ...(() => {
        const items = generateLevyItems();
        const tags: Record<string, string> = {};
        for (let i = 0; i < 4; i++) {
          tags[`Levy_Item_${i + 1}_Desc`] = items[i]?.desc || '';
          tags[`Levy_Item_${i + 1}_Amount`] = items[i]?.amount || '';
          tags[`levy_item_${i + 1}_desc`] = items[i]?.desc || '';
          tags[`levy_item_${i + 1}_amount`] = items[i]?.amount || '';
        }
        return tags;
      })(),
      // lowercase_underscore (matches old HTML template tag names)
      bc_name: vals.bcName, bc_number: vals.bcNumber, address: vals.bcAddress,
      current_date: vals.currentDate, unit_number: vals.unitNumber, unit_levy: vals.unitLevy,
      owner_name: vals.ownerName, owners_address: vals.ownersAddress,
      fy_start: vals.fyStart, fy_end: vals.fyEnd, last_financial_statement: vals.lastFinancialStatement,
      insurance_noting: vals.insuranceNoting, insurance_underwriter: vals.insuranceUnderwriter, insurance_expiry: vals.insuranceExpiry,
      remediation_text: vals.remediationText,
      manager_name: vals.managerName, manager_title: vals.managerTitle, manager_email: vals.managerEmail,
      weathertightness_claim: vals.weathertightnessClaim, weathertightness_remediated: vals.weathertightnessRemediated,
      weathertightness_not_remediated: vals.weathertightnessNotRemediated,
      earthquake_prone: vals.earthquakeProne, any_other_significant_defects: vals.anyOtherSignificantDefects,
      proceedings_in_court: vals.proceedingsInCourt,
      proc_pending_against: vals.proceedingsPendingAgainst,
      proc_initiated_by: vals.proceedingsInitiatedBy,
      proc_intended_to_initiate: vals.proceedingsIntendedToInitiate,
      written_claim_by_bc: vals.writtenClaimByBC,
      operating_fund_balance: vals.operatingFundBalance, reserve_fund_balance: vals.reserveFundBalance,
      ltmp_last_renewal: vals.ltmpLastRenewal, ltmp_last_renewal_date: vals.ltmpLastRenewal,
      ltmp_next_renewal: vals.ltmpNextRenewal, ltmp_next_renewal_date: vals.ltmpNextRenewal,
      ltmp_prepared_by: vals.ltmpPreparedBy,
      water_rate: vals.waterRate, water_rate_provider: vals.waterRateProvider,
      water_rate_provider_phone: vals.waterRateProviderPhone, water_rate_provider_email: vals.waterRateProviderEmail,
      gst_text: vals.gstText, broker_noting: vals.brokerNoting, broker: vals.brokerName, broker_name: vals.brokerName,
      lawyer_name: vals.lawyerName, lawyer_address: vals.lawyerAddress, lawyer_email: vals.lawyerEmail,
      bc_account_name: vals.bcAccountName, bc_account_number: vals.bcAccountNumber,
      levy_instalments: vals.levyInstalments, levy_due_dates: vals.levyDueDates,
      instalment_amount: vals.instalmentAmount, levy_outstanding: vals.levyOutstanding,
      outstanding_items: outstandingItems.map((item, idx) => {
        const roman = ['i','ii','iii','iv','v','vi','vii','viii','ix','x'];
        return { index: `(${roman[idx] ?? String(idx + 1)})`, description: item.description || '', amount: formatNZD(item.amount, '') };
      }),
      legal_proceedings: vals.legalProceedings,
      rule_change_after_s146_issued: vals.ruleChangeAfterS146,
      pcds_preparation_date: vals.pcdsPreparationDate,
      insurance_company: vals.insuranceUnderwriter,
      metered_charges: vals.meteredCharges,
      metered_charges_statement: vals.meteredStatement,
      water_reading_date: vals.waterReadingDate,
      water_amount_outstanding: vals.waterAmountOutstanding,
      last_water_meter_reading: vals.lastWaterMeterReading,
      last_water_charge: vals.lastWaterCharge,
      invoice_amount: vals.invoiceAmount,
    };
  };

  const doCreateInvoice = async () => {
    if (!selectedComplex || !invoiceAmount || parseFloat(invoiceAmount) <= 0) return;
    setInvoiceCreating(true);
    try {
      const exclGst = parseFloat(invoiceAmount);
      const gst = parseFloat((exclGst * 0.15).toFixed(2));
      const tierName = invoiceTierId === 'other' ? 'Custom' : (activeTier?.name || docType.toUpperCase());
      await addInvoice({
        date: localToday(),
        complexId: selectedComplex.id,
        complexName: selectedComplex.name,
        bcNumber: selectedComplex.bcNumber,
        documentType: docType.toUpperCase() as 'S146' | 'S147' | 'CPL',
        unitReference: unitNumber.trim() || 'TBC',
        details: `${tierName} — Unit ${unitNumber.trim() || 'TBC'}`,
        amountExclGst: exclGst,
        gstAmount: gst,
        amountInclGst: parseFloat((exclGst + gst).toFixed(2)),
        generatedBy: user?.name || 'Unknown',
        generatedAt: new Date().toISOString(),
      });
      setInvoiceSuccess(true);
      setInvoiceTierId('');
      setInvoiceCustomAmount('');
    } finally {
      setInvoiceCreating(false);
    }
  };

  const handlePreview = async () => {
    if (!currentTemplate || !selectedComplex) return;
    setPreviewing(true);
    try {
      const mammoth = await import('mammoth');
      const buffer = await resolveTemplate(currentTemplate);
      const result = await mammoth.convertToHtml({ arrayBuffer: buffer });
      const data = buildMergeData();
      let html = result.value;
      const sigHtml = manager?.signatureUrl
        ? `<img src="${manager.signatureUrl}" style="width:200px;height:auto;display:block;margin:8px 0;" />`
        : '';
      html = html.split('{{%Manager_Signature}}').join(sigHtml);
      html = html.split('{{Manager_Signature}}').join(sigHtml);
      html = html.replace(/\{\{[\s\S]*?\}\}/g, m => '{{' + m.slice(2, -2).replace(/<[^>]*>/g, '') + '}}');
      Object.entries(data).forEach(([k, v]) => { if (typeof v === 'string') html = html.split(`{{${k}}}`).join(v); });
      setPreviewHtml(html);
    } catch (e) {
      console.error('Preview error:', e);
      notice({ title: 'Preview not available', message: isPortalUpdatedError(e) ? PORTAL_UPDATED_MESSAGE : 'The uploaded template could not be read. Check that it is a Word .docx file.' });
    }
    setPreviewing(false);
  };

  const doDownloadDocx = async () => {
    if (!currentTemplate || !selectedComplex) return;
    try {
      const sigUrl = manager?.signatureUrl || TRANSPARENT_GIF;
      const imageModule = new ImageModule({
        centered: false,
        fileType: 'docx',
        getImage: (tagValue: string) => dataUrlToBuffer(tagValue && tagValue.startsWith('data:') ? tagValue : TRANSPARENT_GIF),
        getSize: () => [200, 70] as [number, number],
      });
      const zip = new PizZip(await resolveTemplate(currentTemplate));
      const docTpl = new Docxtemplater(zip, {
        paragraphLoop: true,
        linebreaks: true,
        modules: [imageModule],
        delimiters: { start: '{{', end: '}}' },
        nullGetter: () => '',
      });
      docTpl.render({ ...buildMergeData(), Manager_Signature: sigUrl, manager_signature: sigUrl });
      const out = docTpl.getZip().generate({
        type: 'blob',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(out as Blob);
      const bcNum = (selectedComplex.bcNumber || '').replace(/\s+/g, '');
      a.download = `${bcNum} ${selectedComplex.name} – ${docType.toUpperCase()} Unit ${unitNumber || 'TBC'}.docx`;
      a.click();
      URL.revokeObjectURL(a.href);
      if (selectedComplex?.id) {
        try {
          await updateDoc(doc(db, 'complexes', selectedComplex.id), {
            disclosureLog: arrayUnion({ date: new Date().toISOString(), docType, unit: unitNumber || '', generatedBy: user?.name || '' }),
          });
        } catch {}
      }
    } catch (e: unknown) {
      console.error('Word export error:', e);
      let detail = '';
      if (e && typeof e === 'object') {
        const err = e as { properties?: { errors?: Array<{ message?: string; properties?: { xtag?: string; id?: string } }> }; message?: string };
        if (err.properties?.errors?.length) {
          detail = err.properties.errors.map(sub =>
            sub.properties?.xtag ? `"{{${sub.properties.xtag}}}" — ${sub.message}` : sub.message || ''
          ).filter(Boolean).join('\n');
        } else if (err.message) {
          detail = err.message;
        }
      }
      notice({ title: 'The Word document could not be made', message: (detail || 'Make sure the template uses {{Tag}} placeholders (not Word MERGEFIELD codes).\n\nIf you just uploaded the amended template, try again — if the problem persists, the template may need to be re-uploaded.') });
    }
  };

  const handleDownloadDocx = async () => {
    // Checked here, before the invoice step, so a blocked S147 never raises an invoice.
    if (!currentTemplate || !selectedComplex || meteredProblem) return;
    if (invoiceEnabled && invoiceAmount && parseFloat(invoiceAmount) > 0) {
      if (duplicateInvoice) {
        setPendingDownload('docx');
        setShowDuplicateConfirm(true);
        return;
      }
      doDownloadDocx();
      await doCreateInvoice();
    } else {
      doDownloadDocx();
    }
  };

  const handleConfirmDuplicate = async () => {
    setShowDuplicateConfirm(false);
    if (pendingDownload === 'docx') {
      doDownloadDocx();
      await doCreateInvoice();
    }
    setPendingDownload(null);
  };

  if (!hasPermission('generate_disclosure')) return <Navigate to="/" replace />;
  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <div>
        <h1 className="text-2xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
          <FileSignature className="text-pink-600 dark:text-pink-400" /> Disclosure Workbench
        </h1>
        <p className="text-slate-500 dark:text-slate-400">Create S146, S147 and CPL disclosures.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Left panel */}
        <div className="lg:col-span-1 space-y-4">
          <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-sm border dark:border-slate-800 space-y-6">

            {/* 1. Document Type */}
            <div>
              <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-2">1. Document Type</label>
              <div className="grid grid-cols-1 gap-2">
                {([
                  { id: 's146', label: 'PCDS (S146)' },
                  { id: 's147', label: 'Pre-Settlement (S147)' },
                  { id: 'cpl',  label: 'PL Certificate (CPL)' },
                ] as const).map(type => (
                  <button
                    key={type.id}
                    onClick={() => { setDocType(type.id); resetWater(); setPreviewHtml(''); setInvoiceEnabled(type.id === 'cpl'); setInvoiceTierId(''); setInvoiceCustomAmount(''); setInvoiceSuccess(false); }}
                    className={`flex items-center gap-3 p-3 rounded-xl border-2 transition-all text-left ${docType === type.id ? 'border-pink-600 bg-pink-50 dark:bg-pink-900/10' : 'border-transparent bg-slate-50 dark:bg-slate-800/50 text-slate-500 dark:text-slate-400'}`}
                  >
                    <div className={`w-2 h-2 rounded-full ${docType === type.id ? 'bg-pink-600' : 'bg-slate-300'}`} />
                    <span className="text-sm font-bold">{type.label}</span>
                    {!docxTemplates[type.id] && (
                      <span className="ml-auto text-[12px] text-amber-700 dark:text-amber-400 font-bold">No template</span>
                    )}
                  </button>
                ))}
              </div>
            </div>

            {/* 2. Complex */}
            <div>
              <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-2">2. Complex</label>
              <div className="relative">
                <input
                  type="text"
                  className="w-full rounded-xl border dark:border-slate-700 dark:bg-slate-800 dark:text-white p-3 text-sm focus:ring-2 focus:ring-pink-500 outline-none"
                  placeholder="Type to search complex..."
                  value={complexSearch}
                  onChange={e => { setComplexSearch(e.target.value); setSelectedBcId(''); setPreviewHtml(''); setShowComplexDropdown(true); }}
                  onFocus={() => setShowComplexDropdown(true)}
                  onBlur={() => setTimeout(() => setShowComplexDropdown(false), 150)}
                />
                {selectedBcId && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-emerald-700 dark:text-emerald-400 text-xs font-bold">✓</span>}
                {showComplexDropdown && filteredComplexes.length > 0 && (
                  <div className="absolute z-50 w-full mt-1 bg-white dark:bg-slate-800 border dark:border-slate-700 rounded-xl shadow-lg max-h-52 overflow-y-auto">
                    {filteredComplexes.map(bc => (
                      <button
                        key={bc.id}
                        type="button"
                        className="w-full text-left px-3 py-2.5 text-sm hover:bg-pink-50 dark:hover:bg-pink-900/20 dark:text-white border-b dark:border-slate-700 last:border-0"
                        onMouseDown={() => { setSelectedBcId(bc.id); setComplexSearch(`${bc.bcNumber} - ${bc.name}`); setShowComplexDropdown(false); setPreviewHtml(''); }}
                      >
                        <span className="font-bold text-pink-600 dark:text-pink-400 mr-1">{bc.bcNumber}</span>{bc.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* 3. Unit Info */}
            <div className="space-y-3 pt-4 border-t dark:border-slate-800">
              <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-2">
                <Edit3 size={14} className="text-pink-600 dark:text-pink-400" /> 3. Unit Info
              </label>
              {selectedComplex?.unitRegisterEqualDefault && (
                <div className="flex items-start gap-2 bg-amber-50 dark:bg-amber-900/20 border border-amber-300 dark:border-amber-700 rounded-lg px-3 py-2 mb-2">
                  <span className="text-amber-700 dark:text-amber-400 mt-0.5 flex-shrink-0">⚠</span>
                  <p className="text-[12px] text-amber-700 dark:text-amber-400"><strong>Equal-share defaults</strong> — utility interests haven't been confirmed yet. Auto-filled levy amounts may not be accurate.</p>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                    Unit / PU
                    {selectedComplex?.unitRegister?.length ? <span className="ml-1 text-pink-600 dark:text-pink-400">▾</span> : null}
                  </label>
                  {selectedComplex?.unitRegister?.length ? (
                    <select
                      className="w-full rounded-lg border dark:border-slate-700 dark:bg-slate-800 dark:text-white p-2.5 text-sm outline-none focus:ring-2 focus:ring-pink-500"
                      value={unitNumber}
                      onChange={e => {
                        const num = e.target.value;
                        setUnitNumber(num);
                        resetWater();
                        if (num) {
                          const data = getUnitLevyData(num);
                          if (data) {
                            setUnitLevy(data.annual.toFixed(2));
                            setUnitLevyIsAuto(true);
                            if (data.instalment !== null) { setInstalmentAmount(data.instalment.toFixed(2)); setInstalmentIsAuto(true); }
                            else setInstalmentIsAuto(false);
                          }
                        } else {
                          setUnitLevy('');
                          setInstalmentAmount('');
                          setUnitLevyIsAuto(false);
                          setInstalmentIsAuto(false);
                        }
                      }}
                    >
                      <option value="">— Select unit —</option>
                      {selectedComplex.unitRegister.map(u => (
                        <option key={u.unitNumber} value={u.unitNumber}>{u.unitNumber}</option>
                      ))}
                    </select>
                  ) : (
                    <input type="text" className="w-full rounded-lg border dark:border-slate-700 dark:bg-slate-800 dark:text-white p-2.5 text-sm" placeholder="e.g. 5A" value={unitNumber} onChange={e => { setUnitNumber(e.target.value); resetWater(); }} />
                  )}
                </div>
                <div>
                  <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                    Annual Levy ($)
                    {selectedComplex?.unitRegister?.length && unitNumber && unitLevyIsAuto ? <span className={`ml-1 font-normal normal-case ${selectedComplex?.unitRegisterEqualDefault ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}`}>{selectedComplex?.unitRegisterEqualDefault ? '⚠ auto — equal default' : 'auto'}</span> : null}
                  </label>
                  <input type="text" className="w-full rounded-lg border dark:border-slate-700 dark:bg-slate-800 dark:text-white p-2.5 text-sm" placeholder="e.g. 4500" value={unitLevy} onChange={e => { setUnitLevy(e.target.value); setUnitLevyIsAuto(false); }} />
                  {levyHint && !(selectedComplex?.unitRegister?.length && unitNumber) && <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">{levyHint}</p>}
                </div>
              </div>
              <div>
                <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Current Owner(s)</label>
                <input type="text" className="w-full rounded-lg border dark:border-slate-700 dark:bg-slate-800 dark:text-white p-2.5 text-sm" placeholder="e.g. John Doe" value={ownerName} onChange={e => setOwnerName(e.target.value)} />
              </div>
              {docType === 's146' && (
                <div>
                  <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Owner's Address</label>
                  <textarea rows={2} className="w-full rounded-lg border dark:border-slate-700 dark:bg-slate-800 dark:text-white p-2.5 text-sm resize-none" placeholder="e.g. 12 Example St, Auckland 1010" value={ownerAddress} onChange={e => setOwnerAddress(e.target.value)} />
                </div>
              )}
              {docType === 'cpl' && (
                <>
                  <div className="pt-3 border-t dark:border-slate-800">
                    <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Lawyer Name</label>
                    <input type="text" className="w-full rounded-lg border dark:border-slate-700 dark:bg-slate-800 dark:text-white p-2.5 text-sm" placeholder="e.g. Jane Smith" value={lawyerName} onChange={e => setLawyerName(e.target.value)} />
                  </div>
                  <div>
                    <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Lawyer Address (C/-)</label>
                    <textarea rows={2} className="w-full rounded-lg border dark:border-slate-700 dark:bg-slate-800 dark:text-white p-2.5 text-sm resize-none" placeholder="e.g. Smith & Co, 1 Law St, Auckland" value={lawyerAddress} onChange={e => setLawyerAddress(e.target.value)} />
                  </div>
                  <div>
                    <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Lawyer Email</label>
                    <input type="email" className="w-full rounded-lg border dark:border-slate-700 dark:bg-slate-800 dark:text-white p-2.5 text-sm" placeholder="e.g. jane@smithco.co.nz" value={lawyerEmail} onChange={e => setLawyerEmail(e.target.value)} />
                  </div>
                  {missingInstallmentYear && (
                    <div className="rounded-lg bg-amber-50 dark:bg-amber-900/30 border border-amber-300 dark:border-amber-700 p-2 text-xs text-amber-700 dark:text-amber-300">
                      Warning: some levy instalment schedule entries are missing a year. Update the complex's Levy &amp; Debt tab before generating.
                    </div>
                  )}
                  <div className="pt-3 border-t dark:border-slate-800">
                    <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Instalment Amount ($)</label>
                    <input type="text" className="w-full rounded-lg border dark:border-slate-700 dark:bg-slate-800 dark:text-white p-2.5 text-sm" placeholder="e.g. 1125" value={instalmentAmount} onChange={e => { setInstalmentAmount(e.target.value); setInstalmentIsAuto(false); }} />
                  </div>
                  <div className="pt-2">
                    <div className="flex items-center justify-between mb-1">
                      <div className="flex items-center gap-1.5">
                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400">Outstanding Items</label>
                        {!outstandingItemsCustomised && outstandingItems.length > 0 && <span className="text-[12px] text-emerald-700 dark:text-emerald-400 font-medium">auto</span>}
                      </div>
                      <div className="flex items-center gap-2">
                        {outstandingItemsCustomised && <button type="button" onClick={() => setOutstandingItemsCustomised(false)} className="text-[12px] text-slate-500 dark:text-slate-400 hover:text-pink-600">↺ Reset</button>}
                        <button type="button" onClick={() => { setOutstandingItemsCustomised(true); setOutstandingItems(prev => [...prev, { description: '', amount: '' }]); }} className="text-[12px] text-pink-600 dark:text-pink-400 hover:text-pink-700 font-medium">+ Add item</button>
                      </div>
                    </div>
                    {outstandingItems.length === 0 && <p className="text-[12px] text-slate-500 dark:text-slate-400">No outstanding items (total will show as $0.00)</p>}
                    {outstandingItems.map((item, idx) => (
                      <div key={idx} className="flex gap-2 mb-1 items-center">
                        <input type="text" className="flex-1 rounded border dark:border-slate-700 dark:bg-slate-800 dark:text-white p-1.5 text-xs" placeholder="Description" value={item.description} onChange={e => { setOutstandingItemsCustomised(true); setOutstandingItems(prev => prev.map((it, i) => i === idx ? { ...it, description: e.target.value } : it)); }} />
                        <input type="text" className="w-24 rounded border dark:border-slate-700 dark:bg-slate-800 dark:text-white p-1.5 text-xs" placeholder="Amount $" value={item.amount} onChange={e => { setOutstandingItemsCustomised(true); setOutstandingItems(prev => prev.map((it, i) => i === idx ? { ...it, amount: e.target.value } : it)); }} />
                        <button type="button" onClick={() => { setOutstandingItemsCustomised(true); setOutstandingItems(prev => prev.filter((_, i) => i !== idx)); }} className="text-slate-500 dark:text-slate-400 hover:text-red-500 text-xs">✕</button>
                      </div>
                    ))}
                    {outstandingItems.length > 0 && <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-1">Total: ${outstandingTotal.toLocaleString('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>}
                  </div>
                </>
              )}
              {docType === 's147' && (
                <>
                  <div className="pt-3 border-t dark:border-slate-800 grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Rule Change After S146 Issued?</label>
                      <select
                        className="w-full rounded-lg border dark:border-slate-700 dark:bg-slate-800 dark:text-white p-2.5 text-sm outline-none focus:ring-2 focus:ring-pink-500"
                        value={ruleChangeAfterS146 ? 'yes' : 'no'}
                        onChange={e => setRuleChangeAfterS146(e.target.value === 'yes')}
                      >
                        <option value="no">No — have not</option>
                        <option value="yes">Yes — have</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">PCDS Preparation Date</label>
                      <input type="date" className="w-full rounded-lg border dark:border-slate-700 dark:bg-slate-800 dark:text-white p-2.5 text-sm outline-none focus:ring-2 focus:ring-pink-500" value={pcdsPreparationDate} onChange={e => setPcdsPreparationDate(e.target.value)} />
                    </div>
                  </div>
                  <div className="pt-3 border-t dark:border-slate-800">
                    <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Lawyer Name</label>
                    <input type="text" className="w-full rounded-lg border dark:border-slate-700 dark:bg-slate-800 dark:text-white p-2.5 text-sm" placeholder="e.g. Jane Smith" value={lawyerName} onChange={e => setLawyerName(e.target.value)} />
                  </div>
                  <div>
                    <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Lawyer Address (C/-)</label>
                    <textarea rows={2} className="w-full rounded-lg border dark:border-slate-700 dark:bg-slate-800 dark:text-white p-2.5 text-sm resize-none" placeholder="e.g. Smith & Co, 1 Law St, Auckland" value={lawyerAddress} onChange={e => setLawyerAddress(e.target.value)} />
                  </div>
                  <div>
                    <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Lawyer Email</label>
                    <input type="email" className="w-full rounded-lg border dark:border-slate-700 dark:bg-slate-800 dark:text-white p-2.5 text-sm" placeholder="e.g. jane@smithco.co.nz" value={lawyerEmail} onChange={e => setLawyerEmail(e.target.value)} />
                  </div>
                  {missingInstallmentYear && (
                    <div className="rounded-lg bg-amber-50 dark:bg-amber-900/30 border border-amber-300 dark:border-amber-700 p-2 text-xs text-amber-700 dark:text-amber-300">
                      Warning: some levy instalment schedule entries are missing a year. Update the complex's Levy &amp; Debt tab before generating.
                    </div>
                  )}
                  <div className="pt-3 border-t dark:border-slate-800">
                    <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                      Instalment Amount ($)
                      {selectedComplex?.unitRegister?.length && unitNumber && instalmentIsAuto ? <span className={`ml-1 font-normal normal-case ${selectedComplex?.unitRegisterEqualDefault ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}`}>{selectedComplex?.unitRegisterEqualDefault ? '⚠ auto — equal default' : 'auto'}</span> : null}
                    </label>
                    <input type="text" className="w-full rounded-lg border dark:border-slate-700 dark:bg-slate-800 dark:text-white p-2.5 text-sm" placeholder="e.g. 1125" value={instalmentAmount} onChange={e => { setInstalmentAmount(e.target.value); setInstalmentIsAuto(false); }} />
                  </div>
                  <div className="pt-2">
                    <div className="flex items-center justify-between mb-1">
                      <div className="flex items-center gap-1.5">
                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400">Outstanding Items</label>
                        {!outstandingItemsCustomised && outstandingItems.length > 0 && <span className="text-[12px] text-emerald-700 dark:text-emerald-400 font-medium">auto</span>}
                      </div>
                      <div className="flex items-center gap-2">
                        {outstandingItemsCustomised && <button type="button" onClick={() => setOutstandingItemsCustomised(false)} className="text-[12px] text-slate-500 dark:text-slate-400 hover:text-pink-600">↺ Reset</button>}
                        <button type="button" onClick={() => { setOutstandingItemsCustomised(true); setOutstandingItems(prev => [...prev, { description: '', amount: '' }]); }} className="text-[12px] text-pink-600 dark:text-pink-400 hover:text-pink-700 font-medium">+ Add item</button>
                      </div>
                    </div>
                    {outstandingItems.length === 0 && <p className="text-[12px] text-slate-500 dark:text-slate-400">No outstanding items (total will show as $0.00)</p>}
                    {outstandingItems.map((item, idx) => (
                      <div key={idx} className="flex gap-2 mb-1 items-center">
                        <input type="text" className="flex-1 rounded border dark:border-slate-700 dark:bg-slate-800 dark:text-white p-1.5 text-xs" placeholder="Description" value={item.description} onChange={e => { setOutstandingItemsCustomised(true); setOutstandingItems(prev => prev.map((it, i) => i === idx ? { ...it, description: e.target.value } : it)); }} />
                        <input type="text" className="w-24 rounded border dark:border-slate-700 dark:bg-slate-800 dark:text-white p-1.5 text-xs" placeholder="Amount $" value={item.amount} onChange={e => { setOutstandingItemsCustomised(true); setOutstandingItems(prev => prev.map((it, i) => i === idx ? { ...it, amount: e.target.value } : it)); }} />
                        <button type="button" onClick={() => { setOutstandingItemsCustomised(true); setOutstandingItems(prev => prev.filter((_, i) => i !== idx)); }} className="text-slate-500 dark:text-slate-400 hover:text-red-500 text-xs">✕</button>
                      </div>
                    ))}
                    {outstandingItems.length > 0 && <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-1">Total: ${outstandingTotal.toLocaleString('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>}
                  </div>
                  {(() => { const levyItems = generateLevyItems(); return levyItems.length > 0 && (
                    <div className="pt-3 border-t dark:border-slate-800">
                      <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-2">Instalment Breakdown (auto-generated)</label>
                      <div className="space-y-1.5">
                        {levyItems.map((item, i) => (
                          <div key={i} className="flex items-start justify-between gap-2 bg-slate-50 dark:bg-slate-800/50 rounded-lg px-3 py-2 text-[12px]">
                            <span className="text-slate-600 dark:text-slate-300 leading-snug">{item.desc}</span>
                            <span className="font-mono font-bold text-slate-700 dark:text-slate-200 shrink-0">{item.amount}</span>
                          </div>
                        ))}
                      </div>
                      <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-1.5">These descriptions populate <span className="font-mono">&#123;&#123;Levy_Item_1_Desc&#125;&#125;</span> … <span className="font-mono">&#123;&#123;Levy_Item_{levyItems.length}_Desc&#125;&#125;</span> in your template.</p>
                    </div>
                  ); })()}
                  <div className="pt-3 border-t dark:border-slate-800 space-y-3">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400">
                          Metered Charges (water)
                          {meteredFromSetting && !meteredProblem ? <span className="ml-1 font-normal normal-case text-emerald-700 dark:text-emerald-400">from complex setting</span> : null}
                        </label>
                        {waterArrangement !== 'unset' && waterArrangement !== 'agent' && waterArrangement !== 'unknown' && (
                          <button
                            type="button"
                            onClick={() => { resetWater(); setMeteredOverride(!meteredOverride); }}
                            className="text-[12px] text-slate-500 dark:text-slate-400 hover:text-pink-600"
                          >
                            {meteredOverride ? '↺ Reset' : 'Change'}
                          </button>
                        )}
                      </div>
                      {!selectedComplex && <p className="text-[12px] text-slate-500 dark:text-slate-400">Select a complex first.</p>}
                      {selectedComplex && waterArrangement === 'unset' && <p className="text-[12px] text-amber-700 dark:text-amber-400">Water option not set on this complex.</p>}
                      {waterArrangement !== 'unset' && !meteredFromSetting && (
                        <select
                          className="w-full rounded-lg border dark:border-slate-700 dark:bg-slate-800 dark:text-white p-2.5 text-sm outline-none focus:ring-2 focus:ring-pink-500"
                          value={meteredAnswer}
                          onChange={e => setMeteredAnswerChoice(e.target.value as MeteredAnswer)}
                        >
                          {!defaultMeteredAnswer(selectedComplex?.waterRateDescription) && <option value="">— Select —</option>}
                          {(waterArrangement !== 'on_charged' || meteredOverride) && <option value="none">No metered charges</option>}
                          <option value="paid">Nothing unpaid</option>
                          <option value="unpaid">Unpaid</option>
                        </select>
                      )}
                    </div>
                    {!meteredFromSetting && (meteredAnswer === 'paid' || meteredAnswer === 'unpaid') && (
                      <div className="space-y-3">
                        <div>
                          <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                            Last Water Reading Date
                            {waterReadingDateEdit === null && waterReadingDate ? <span className="ml-1 font-normal normal-case text-emerald-700 dark:text-emerald-400">auto</span> : null}
                          </label>
                          <input type="date" max={localToday()} className="w-full rounded-lg border dark:border-slate-700 dark:bg-slate-800 dark:text-white p-2.5 text-sm outline-none focus:ring-2 focus:ring-pink-500" value={waterReadingDate} onChange={e => setWaterReadingDateEdit(e.target.value)} />
                        </div>
                        {meteredAnswer === 'unpaid' ? (
                          <div>
                            <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Amount Unpaid ($)</label>
                            <input type="text" className="w-full rounded-lg border dark:border-slate-700 dark:bg-slate-800 dark:text-white p-2.5 text-sm outline-none focus:ring-2 focus:ring-pink-500" placeholder="e.g. 92.99" value={waterAmountOutstanding} onChange={e => setWaterAmountOutstanding(e.target.value)} />
                          </div>
                        ) : (
                          <div>
                            <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Last Water Charge ($)</label>
                            <input type="text" className="w-full rounded-lg border dark:border-slate-700 dark:bg-slate-800 dark:text-white p-2.5 text-sm outline-none focus:ring-2 focus:ring-pink-500" placeholder="e.g. 92.99" value={lastWaterCharge} onChange={e => setLastWaterCharge(e.target.value)} />
                          </div>
                        )}
                      </div>
                    )}
                    {selectedComplex && !meteredProblem && (
                      <p className="text-[12px] text-slate-500 dark:text-slate-400 italic">{buildMeteredStatement(meteredInput)}</p>
                    )}
                  </div>
                  <div>
                    <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Legal Proceedings?</label>
                    <button
                      type="button"
                      onClick={() => setLegalProceedings(p => !p)}
                      className={`flex items-center gap-3 w-full p-2.5 rounded-lg border text-sm font-bold transition-all ${legalProceedings ? 'border-red-400 bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400' : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400'}`}
                    >
                      <div className={`w-8 h-4 rounded-full p-0.5 transition-colors ${legalProceedings ? 'bg-red-500' : 'bg-slate-300 dark:bg-slate-600'}`}>
                        <div className={`w-3 h-3 bg-white rounded-full transition-transform ${legalProceedings ? 'translate-x-4' : 'translate-x-0'}`} />
                      </div>
                      {legalProceedings ? 'Yes — has been' : 'No — has not been'}
                    </button>
                  </div>
                </>
              )}
            </div>

            {meteredProblem && (
              <p className="text-xs text-amber-700 dark:text-amber-400 flex items-start gap-1.5">
                <AlertTriangle size={12} className="mt-0.5 shrink-0" /> <span><strong>Word download is on hold.</strong> {meteredProblem}</span>
              </p>
            )}

            {s146Missing && (s146Missing.here.length > 0 || s146Missing.complex.length > 0) && (
              <div className="rounded-lg bg-amber-50 dark:bg-amber-900/30 border border-amber-300 dark:border-amber-700 p-3 text-xs text-amber-700 dark:text-amber-300 space-y-1.5">
                <p className="font-bold flex items-start gap-1.5"><AlertTriangle size={12} className="mt-0.5 shrink-0" /> Missing details will print as blanks</p>
                {s146Missing.here.length > 0 && <p><strong>Fill in above:</strong> {s146Missing.here.join(', ')}</p>}
                {s146Missing.complex.length > 0 && <p><strong>Update in the portal:</strong> {s146Missing.complex.join(', ')}</p>}
              </div>
            )}

            {/* Action buttons */}
            <div className="flex gap-2">
              <button
                onClick={handlePreview}
                disabled={previewing || !selectedBcId || !currentTemplate}
                className="flex-1 flex items-center justify-center gap-2 py-3 bg-slate-900 dark:bg-slate-700 hover:opacity-90 text-white rounded-xl font-bold text-xs transition-all disabled:opacity-40"
              >
                {previewing ? <Loader2 size={16} className="animate-spin" /> : <Eye size={16} />}
                Preview
              </button>
              <button
                onClick={handleDownloadDocx}
                disabled={!selectedBcId || !currentTemplate || !!meteredProblem}
                className="flex-1 flex items-center justify-center gap-2 py-3 bg-[#2b579a] hover:bg-[#1e3f72] text-white rounded-xl font-bold text-xs transition-all disabled:opacity-40"
              >
                <Download size={16} /> Word
              </button>
            </div>

            {selectedBcId && !currentTemplate && (
              <p className="text-xs text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                <AlertTriangle size={12} /> No {docType.toUpperCase()} template uploaded yet. Go to Admin Panel → Templates → Disclosure & CPL.
              </p>
            )}
          </div>

          {/* Invoice panel */}
          {selectedBcId && (
            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl shadow-sm border dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <DollarSign size={14} className="text-emerald-700 dark:text-emerald-400" />
                  <span className="text-[12px] font-bold text-slate-500 dark:text-slate-400">On-charge Invoice</span>
                </div>
                <button
                  type="button"
                  onClick={() => { setInvoiceEnabled(p => !p); setInvoiceSuccess(false); setInvoiceTierId(''); setInvoiceCustomAmount(''); }}
                  className={`flex items-center w-10 h-5 rounded-full p-0.5 transition-colors ${invoiceEnabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`}
                >
                  <div className={`w-4 h-4 bg-white rounded-full shadow transition-transform ${invoiceEnabled ? 'translate-x-5' : 'translate-x-0'}`} />
                </button>
              </div>

              {invoiceEnabled && (
                <>
                  {duplicateInvoice && (
                    <div className="p-3 bg-amber-50 dark:bg-amber-900/20 rounded-xl border border-amber-200 dark:border-amber-800 text-xs text-amber-700 dark:text-amber-400">
                      <div className="flex items-start gap-2">
                        <AlertTriangle size={12} className="mt-0.5 shrink-0" />
                        <span><strong>Warning:</strong> An unrecovered invoice already exists for {docType.toUpperCase()} Unit {unitNumber} — created {new Date(duplicateInvoice.generatedAt).toLocaleDateString('en-NZ')} by {duplicateInvoice.generatedBy} (${duplicateInvoice.amountInclGst.toFixed(2)} incl. GST). You will be asked to confirm when downloading.</span>
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Invoice Amount</label>
                    <select
                      className="w-full rounded-lg border dark:border-slate-700 dark:bg-slate-800 dark:text-white p-2.5 text-sm outline-none focus:ring-2 focus:ring-emerald-500"
                      value={invoiceTierId}
                      onChange={e => { setInvoiceTierId(e.target.value); setInvoiceCustomAmount(''); setInvoiceSuccess(false); }}
                    >
                      <option value="">— Select amount —</option>
                      {pricingTiers.map(t => (
                        <option key={t.id} value={t.id}>{t.name} (${t.amountExclGst.toFixed(2)} + GST)</option>
                      ))}
                      <option value="other">Other (enter custom amount)</option>
                    </select>
                  </div>

                  {invoiceTierId === 'other' && (
                    <div>
                      <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Custom Amount excl. GST ($)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        className="w-full rounded-lg border dark:border-slate-700 dark:bg-slate-800 dark:text-white p-2.5 text-sm"
                        placeholder="e.g. 150.00"
                        value={invoiceCustomAmount}
                        onChange={e => { setInvoiceCustomAmount(e.target.value); setInvoiceSuccess(false); }}
                      />
                    </div>
                  )}

                  {invoiceAmount && parseFloat(invoiceAmount) > 0 && (
                    <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3 text-xs space-y-1">
                      <div className="flex justify-between">
                        <span className="text-slate-500 dark:text-slate-400">Excl. GST</span>
                        <span className="font-mono font-bold dark:text-white">${parseFloat(invoiceAmount).toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500 dark:text-slate-400">GST (15%)</span>
                        <span className="font-mono font-bold dark:text-white">${(parseFloat(invoiceAmount) * 0.15).toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between border-t dark:border-slate-700 pt-1 mt-1">
                        <span className="font-bold text-slate-700 dark:text-slate-300">Incl. GST</span>
                        <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">${(parseFloat(invoiceAmount) * 1.15).toFixed(2)}</span>
                      </div>
                    </div>
                  )}

                  {invoiceSuccess && (
                    <div className="flex items-center gap-2 p-3 bg-emerald-50 dark:bg-emerald-900/20 rounded-xl border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 text-xs font-bold">
                      <CheckCircle2 size={14} /> Invoice created and attached to this document download
                    </div>
                  )}

                  {invoiceCreating && (
                    <div className="flex items-center gap-2 p-2 text-xs text-slate-500 dark:text-slate-400">
                      <Loader2 size={12} className="animate-spin" /> Creating invoice...
                    </div>
                  )}

                  <p className="text-[12px] text-slate-500 dark:text-slate-400">Invoice will be created automatically when you click <strong>Word</strong> to download.</p>
                </>
              )}
            </div>
          )}
        </div>

        {/* Right panel — preview */}
        <div className="lg:col-span-3 bg-slate-200 dark:bg-slate-950 rounded-3xl border border-slate-300 dark:border-slate-800 min-h-[700px] flex flex-col overflow-hidden shadow-inner">
          {previewHtml ? (
            <div className="flex flex-col h-full">
              <div className="p-4 bg-white dark:bg-slate-900 border-b dark:border-slate-800 flex justify-between items-center shadow-sm shrink-0">
                <div className="flex flex-col">
                  <span className="text-[12px] font-bold text-slate-500 dark:text-slate-400">Previewing Package:</span>
                  <span className="text-sm font-bold text-pink-600 dark:text-pink-400">{docType.toUpperCase()}</span>
                </div>
                <button
                  onClick={handleDownloadDocx}
                  disabled={!!meteredProblem}
                  className="bg-[#2b579a] hover:bg-[#1e3f72] text-white px-5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition-all disabled:opacity-40"
                >
                  <Download size={14} /> Export to Word
                </button>
              </div>
              <div className="flex-1 overflow-hidden">
                <iframe
                  title="Disclosure Preview"
                  srcDoc={buildIframeSrcDoc(previewHtml)}
                  className="w-full h-full border-0"
                />
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-slate-600 dark:text-slate-400 p-12 text-center">
              <div className="w-20 h-20 bg-slate-100 dark:bg-slate-900 rounded-full flex items-center justify-center mb-6">
                <FileText size={40} className="opacity-10 text-pink-600 dark:text-pink-400" />
              </div>
              <h3 className="text-lg font-bold text-slate-600 dark:text-slate-400">No preview yet</h3>
              <p className="max-w-xs mt-2 text-sm italic">Select a complex and click Preview to see the merged document from your uploaded Word template.</p>
            </div>
          )}
        </div>
      </div>
      {/* Duplicate invoice confirmation modal */}
      {showDuplicateConfirm && duplicateInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-md shadow-2xl border dark:border-slate-800 p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2 bg-amber-100 dark:bg-amber-900/30 rounded-xl shrink-0">
                <AlertTriangle size={20} className="text-amber-700 dark:text-amber-400" />
              </div>
              <div>
                <h3 className="font-bold text-slate-800 dark:text-white">Duplicate Invoice Warning</h3>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                  An unrecovered invoice already exists for <strong>{docType.toUpperCase()} Unit {unitNumber}</strong>:<br />
                  Created {new Date(duplicateInvoice.generatedAt).toLocaleDateString('en-NZ')} by {duplicateInvoice.generatedBy} — <span className="font-mono">${duplicateInvoice.amountInclGst.toFixed(2)} incl. GST</span>
                </p>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-2">Please provide a reason to proceed and create another invoice.</p>
                <div className="mt-3">
                  <label className="text-[12px] font-bold text-slate-500 dark:text-slate-400 block mb-1">Reason <span className="text-red-600 dark:text-red-400">*</span></label>
                  <input
                    type="text"
                    className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-3 text-sm"
                    placeholder="e.g. Previous invoice was for a different buyer..."
                    value={duplicateReason}
                    onChange={e => setDuplicateReason(e.target.value)}
                    autoFocus
                  />
                </div>
              </div>
            </div>
            <div className="flex gap-3 pt-2">
              <button
                onClick={() => { setShowDuplicateConfirm(false); setPendingDownload(null); setDuplicateReason(''); }}
                className="flex-1 py-2.5 rounded-xl border dark:border-slate-700 text-sm font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmDuplicate}
                disabled={!duplicateReason.trim()}
                className="flex-1 py-2.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-sm font-bold transition-colors disabled:opacity-50"
              >
                Yes, proceed
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default DisclosureGenerator;
