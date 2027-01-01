// Reads the complex spreadsheets uploaded in Admin Panel → Data and works out what would change.
// Nothing here saves anything: the screen shows the result first and an admin applies it.
import { BodyCorporate, UnitEntry } from '../types';
import { daysBetween, parseDate, toLocalISO } from './dates';
import { finishInsuranceCycle } from './insurance';
import { draftChanges, draftProblem, hasPastLevyDates, isFilled, levyYearKnown, readDayMonth, readMoney, startDraft } from './missingDetails';
import { getFinancialYearLevies } from './schedules';

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// A new expiry date this much later is a renewal. Anything closer is a correction, which keeps the steps ticked.
const RENEWAL_DAYS = 180;

type ColumnType = 'text' | 'number' | 'money' | 'boolean' | 'date' | 'dayMonth' | 'count' | 'type' | 'levies';
interface Column { key: keyof BodyCorporate; header: string; type?: ColumnType }

export const IMPORT_COLUMNS: Column[] = [
  { key: 'bcNumber', header: 'BC Number' },
  { key: 'name', header: 'Name' },
  { key: 'address', header: 'Address' },
  { key: 'units', header: 'Units', type: 'number' },
  { key: 'type', header: 'Type', type: 'type' },
  { key: 'managerName', header: 'Manager Name' },
  { key: 'managementFee', header: 'Management Fee', type: 'number' },
  { key: 'managementStartDate', header: 'Management Start Date', type: 'date' },
  { key: 'onboardingType', header: 'Onboarding Type' },
  { key: 'financialYearStart', header: 'FY Start', type: 'dayMonth' },
  { key: 'financialYearEnd', header: 'FY End', type: 'dayMonth' },
  { key: 'approvedBudget', header: 'Annual Budget', type: 'money' },
  { key: 'isGstRegistered', header: 'GST Registered', type: 'boolean' },
  { key: 'insuranceExpiry', header: 'Insurance Expiry', type: 'date' },
  { key: 'insuranceBroker', header: 'Insurance Broker' },
  { key: 'insuranceUnderwriter', header: 'Insurance Underwriter' },
  { key: 'lastInsuranceValuationDate', header: 'Last Valuation Date', type: 'date' },
  { key: 'insuranceValuer', header: 'Last Valuer' },
  { key: 'hasBwof', header: 'Has BWOF', type: 'boolean' },
  { key: 'bwofExpiry', header: 'BWOF Expiry', type: 'date' },
  { key: 'bwofLastCompletionDate', header: 'BWOF Last Completion', type: 'date' },
  { key: 'bwofNextRenewalDate', header: 'BWOF Next Renewal', type: 'date' },
  { key: 'complianceCompany', header: 'BWOF Compliance Company' },
  { key: 'complianceContactEmail', header: 'BWOF Compliance Email' },
  { key: 'hasLtmp', header: 'Has LTMP', type: 'boolean' },
  { key: 'ltmpCompletedDate', header: 'LTMP Completed Date', type: 'date' },
  { key: 'ltmpLastRenewalDate', header: 'LTMP Last Renewal', type: 'date' },
  { key: 'ltmpNextRenewalDate', header: 'LTMP Next Renewal', type: 'date' },
  { key: 'hasHsReport', header: 'Has H&S Report', type: 'boolean' },
  { key: 'hsReportDate', header: 'H&S Report Date', type: 'date' },
  { key: 'hasBuildingManager', header: 'Has Building Manager', type: 'boolean' },
  { key: 'buildingManagerCompany', header: 'BM Company' },
  { key: 'buildingManagerName', header: 'BM Name' },
  { key: 'buildingManagerPhone', header: 'BM Phone' },
  { key: 'buildingManagerEmail', header: 'BM Email' },
  { key: 'bcAccountName', header: 'BC Account Name' },
  { key: 'bcAccountNumber', header: 'BC Account Number' },
  { key: 'levyInstalments', header: 'Levy Instalments Per Year', type: 'count' },
  { key: 'levyDueDates', header: 'Levy Due Dates', type: 'levies' },
  { key: 'waterRateDescription', header: 'Water Rate Description' },
  { key: 'operatingFundBalance', header: 'Operating Fund Balance', type: 'money' },
  { key: 'reserveFundBalance', header: 'Reserve Fund Balance', type: 'money' },
  { key: 'fundBalancesAsAt', header: 'Fund Balances As At', type: 'date' },
  { key: 'numberOfCommitteeMeetings', header: 'Committee Meetings Per Year', type: 'number' },
  { key: 'notes', header: 'Notes' },
];

// ── Spreadsheet text ────────────────────────────────────────────────────────

/** Excel's plain "CSV" is not saved as UTF-8, and letters such as ā may already be lost from it. */
export const decodeCsv = (bytes: ArrayBuffer): { text: string; oldFormat: boolean } => {
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), oldFormat: false }; }
  catch { return { text: new TextDecoder('windows-1252').decode(bytes), oldFormat: true }; }
};

/** Every row and cell of a CSV file. Quoted cells may hold commas, quotes and line breaks. */
const tidy = (value: string): string => value.replace(/\r\n?/g, '\n').trim();
export const parseCsv = (raw: string): string[][] => {
  const text = raw.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const endRow = () => { row.push(tidy(cell)); rows.push(row); row = []; cell = ''; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(tidy(cell)); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; endRow(); }
    else cell += ch;
  }
  endRow();
  while (rows.length && !rows[rows.length - 1].some(Boolean)) rows.pop();
  return rows;
};
export const toCsv = (rows: string[][]): string =>
  '\uFEFF' + rows.map(r => r.map(v => /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v).join(',')).join('\r\n');

/** The rows by column name, with the row number Excel shows. Blank rows are skipped. */
const withHeaders = (rows: string[][]): { row: Record<string, string>; rowNumber: number }[] =>
  rows.slice(1)
    .map((r, i) => ({ row: Object.fromEntries(rows[0].map((h, c) => [h, r[c] ?? ''])), rowNumber: i + 2, blank: !r.some(Boolean) }))
    .filter(r => !r.blank);

// ── Cells ───────────────────────────────────────────────────────────────────

/** A day and month that exist. readDayMonth is kinder to old records such as 31 April. */
const readRealDayMonth = (value: string) => {
  const d = readDayMonth(value);
  return d && d.day <= new Date(2024, d.month + 1, 0).getDate() ? d : null;
};

/** 31/03/2027, 31/3/27, 31 March 2027, 31-Mar-27 or 2027-03-31, always day before month. */
export const readDate = (value: string): string | null => {
  const v = value.trim();
  const iso = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const nums = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/);
  const words = v.match(/^(\d{1,2})[\s-]+([a-z]{3,9})[\s-]+(\d{4}|\d{2})$/i);
  let d: number, m: number, y: number;
  if (iso) [y, m, d] = [+iso[1], +iso[2], +iso[3]];
  else if (nums) [d, m, y] = [+nums[1], +nums[2], +nums[3]];
  else if (words) {
    const month = readDayMonth(`${words[1]} ${words[2]}`);
    if (!month) return null;
    [d, m, y] = [month.day, month.month + 1, +words[3]];
  } else return null;
  if (y < 100) y += 2000;
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d && y >= 1950 && y <= 2100 ? toLocalISO(date) : null;
};

const showDate = (iso: string): string => { const d = parseDate(iso); return d ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` : iso; };

/** What the downloaded spreadsheet shows for a saved value. */
export const showCell = (bc: BodyCorporate, col: Column): string => {
  if (col.type === 'levies') {
    const schedule = bc.levyDueDateSchedule || [];
    return schedule.length ? schedule.map(e => `${e.day} ${SHORT_MONTHS[e.month - 1]}${e.year ? ` ${e.year}` : ''}`).join(', ') : bc.levyDueDates || '';
  }
  const value = bc[col.key] as unknown;
  if (value === undefined || value === null || value === '') return '';
  if (col.type === 'boolean') return value ? 'Yes' : 'No';
  return col.type === 'date' ? showDate(String(value)) : String(value);
};

const HELP: Partial<Record<ColumnType, string>> = {
  date: 'a date such as 31/03/2027', number: 'a number', money: 'an amount such as 12500.00', boolean: 'Yes or No',
  dayMonth: 'a day and month such as 31-Mar', count: 'a whole number from 1 to 12', type: 'Body Corporate or Incorporated Society',
};
/** The value to save, or null when the cell can't be read. */
const readCell = (raw: string, type: ColumnType = 'text'): string | number | boolean | null => {
  switch (type) {
    case 'date': return readDate(raw);
    case 'money': { const n = readMoney(raw); return n === null ? null : n.toFixed(2); }
    case 'number': { const v = raw.replace(/[$,\s]/g, ''); return /^\d+(\.\d+)?$/.test(v) ? Number(v) : null; }
    case 'boolean': return /^(yes|y|true)$/i.test(raw) ? true : /^(no|n|false)$/i.test(raw) ? false : null;
    case 'dayMonth': { const d = readRealDayMonth(raw); return d ? `${d.day}-${SHORT_MONTHS[d.month]}` : null; }
    case 'count': return /^\d+$/.test(raw) && +raw >= 1 && +raw <= 12 ? String(+raw) : null;
    case 'type': return ['Body Corporate', 'Incorporated Society'].find(t => t.toLowerCase() === raw.toLowerCase()) ?? null;
    default: return raw;
  }
};

/** The same detail written another way. Excel rewrites dates and amounts, and drops a 0 or + at the start of a phone number. */
const sameCell = (current: string, raw: string, value: string | number | boolean, type?: ColumnType): boolean =>
  current !== '' && (readCell(current, type) === value || (/^(\+|0)\d+$/.test(current) && current.replace(/^\+?0*/, '') === raw));

/** The due dates in a cell. Dates without a year go in the complex's current financial year. */
const readLevyDates = (raw: string, bc: BodyCorporate, now: Date): string[] | null => {
  const dates = raw.split(/[,;\n]|\s+and\s+/i).map(p => p.trim()).filter(Boolean).map(part => {
    const full = readDate(part);
    if (full) return full;
    const dm = readRealDayMonth(part);
    if (!dm) return null;
    const year = [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1]
      .filter(y => new Date(y, dm.month, dm.day).getMonth() === dm.month)
      .map(y => toLocalISO(new Date(y, dm.month, dm.day)))
      .find(d => !/first|this financial year/.test(draftProblem(bc, 'levies', { ...startDraft(bc), levyCount: '1', levyDates: [d], levyPast: 'done' }, now)));
    return year ?? null;
  });
  return dates.length && dates.every(Boolean) ? (dates as string[]).sort() : null;
};

// ── Complexes ───────────────────────────────────────────────────────────────

export interface ImportChange { field: string; oldValue: string; newValue: string }
export interface ImportUpdate { id: string; bcNumber: string; name: string; changes: ImportChange[]; updates: Partial<BodyCorporate> }
export interface ImportNew { id: string; bcNumber: string; name: string; address: string; data: Partial<BodyCorporate> }
export interface ImportPlan {
  updates: ImportUpdate[]; created: ImportNew[]; duplicates: string[]; problems: string[];
  /** Cells left alone because the complex already holds something else. */
  kept: number;
  /** True when a levy date has passed, so the admin must say whether it needs following up. */
  asksAboutLevies: boolean;
}
export interface ImportOptions { fillBlanksOnly: boolean; levyPast: '' | 'done' | 'chase'; userName: string }

const readRow = (row: Record<string, string>, bc: BodyCorporate, label: string, options: ImportOptions, plan: ImportPlan, complexes: BodyCorporate[], now: Date) => {
  const changes: ImportChange[] = [];
  let updates: Partial<BodyCorporate> = {};
  const problem = (header: string, text: string) => plan.problems.push(`${label}: ${header} ${text} It was left out.`);

  for (const col of IMPORT_COLUMNS) {
    const raw = row[col.header];
    if (!raw || col.type === 'levies') continue;
    const current = tidy(showCell(bc, col));
    if (raw === current) continue;
    const value = readCell(raw, col.type);
    if (value === null) { problem(col.header, `"${raw}" is not ${HELP[col.type!]}.`); continue; }
    if (sameCell(current, raw, value, col.type)) continue;
    if (col.key === 'fundBalancesAsAt' && (updates.operatingFundBalance || updates.reserveFundBalance)) continue; // below
    if (col.key === 'bcNumber' && complexes.some(c => c.id !== bc.id && (c.bcNumber || '').trim().toLowerCase() === raw.toLowerCase())) { problem(col.header, `${raw} belongs to another complex.`); continue; }
    // New complexes start with 0 units and a fee of 0, so those count as blank too.
    const blank = !isFilled(current) || ((col.key === 'units' || col.key === 'managementFee') && Number(current) === 0);
    if (options.fillBlanksOnly && !blank) { plan.kept++; continue; }
    updates = { ...updates, [col.key]: value };
    // An old file may still hold the date of earlier balances.
    const check = col.key === 'fundBalancesAsAt' && !current && isFilled(bc.operatingFundBalance) ? ' (check this is the date of the saved balances)' : '';
    changes.push({ field: col.header, oldValue: current || '(blank)', newValue: showCell({ ...bc, [col.key]: value }, col) + check });
  }

  const oldExpiry = parseDate(bc.insuranceExpiry), newExpiry = parseDate(updates.insuranceExpiry);
  if (oldExpiry && newExpiry && daysBetween(oldExpiry, newExpiry) > RENEWAL_DAYS) {
    updates = { ...updates, ...finishInsuranceCycle(bc, updates.insuranceExpiry!).changes };
    changes.push({ field: 'Insurance steps', oldValue: 'This year', newValue: 'Start again for the new policy' });
  }
  if (updates.operatingFundBalance || updates.reserveFundBalance) {
    // New balances never keep the date of the old ones, even when the downloaded date was left in the file.
    const given = readDate(row['Fund Balances As At'] || '') || '';
    const replaces = (updates.operatingFundBalance && isFilled(bc.operatingFundBalance)) || (updates.reserveFundBalance && isFilled(bc.reserveFundBalance));
    const asAt = replaces && given === bc.fundBalancesAsAt ? '' : given;
    if (asAt !== (bc.fundBalancesAsAt || '')) {
      changes.push({ field: 'Fund Balances As At', oldValue: showDate(bc.fundBalancesAsAt || '') || '(blank)', newValue: showDate(asAt) || '(blank, enter the date of the new balances)' });
    }
    updates = { ...updates, fundBalancesAsAt: asAt };
  }

  const levies = IMPORT_COLUMNS.find(c => c.type === 'levies')!;
  const raw = row[levies.header], current = tidy(showCell(bc, levies));
  const savedCount = bc.levyInstalments?.trim() || '';
  const thisYear = getFinancialYearLevies(bc, now);
  const hasLevies = thisYear.levies.length > 0 && !thisYear.fromOtherYear;
  if (raw && !(hasLevies && raw === current)) {
    const after = { ...bc, ...updates };
    const dates = levyYearKnown(after) ? readLevyDates(raw, after, now) : null;
    const given = readCell(row['Levy Instalments Per Year'] || '', 'count');
    const unchanged = dates && hasLevies && JSON.stringify(dates) === JSON.stringify(thisYear.levies.map(l => toLocalISO(l.dueDate)));
    if (unchanged) { /* the same dates, written another way */ }
    else if (options.fillBlanksOnly && hasLevies) plan.kept++;
    else if (!levyYearKnown(after)) { if (raw !== current) problem(levies.header, 'need the FY Start and FY End first.'); }
    else if (!dates) { if (raw !== current) problem(levies.header, `"${raw}" can't be read. Write them like 1 Nov 2026, 1 Feb 2027.`); }
    else if (given && +given !== dates.length) problem(levies.header, `has ${dates.length} dates but Levy Instalments Per Year says ${given}.`);
    else if (options.fillBlanksOnly && isFilled(savedCount) && +savedCount !== dates.length) { if (raw !== current) problem(levies.header, `has ${dates.length} dates but the portal says ${savedCount} instalments a year.`); }
    else {
      const draft = { ...startDraft(after), levyCount: String(dates.length), levyDates: dates, levyPast: options.levyPast || 'done' as const };
      const reason = draftProblem(after, 'levies', draft, now);
      // Dates from another year, in a file downloaded earlier, are old rather than wrong.
      if (reason) { if (raw !== current) problem(levies.header, `can't be used. ${reason}`); }
      else {
        if (hasPastLevyDates(draft, now)) plan.asksAboutLevies = true;
        updates = { ...updates, ...draftChanges(after, 'levies', draft, options.userName, now).changes };
        if (isFilled(savedCount) && +savedCount !== dates.length && !changes.some(c => c.field === 'Levy Instalments Per Year')) {
          changes.push({ field: 'Levy Instalments Per Year', oldValue: savedCount, newValue: String(dates.length) });
        }
        changes.push({ field: levies.header, oldValue: current || '(blank)', newValue: dates.map(showDate).join(', ') });
      }
    }
  }
  return { changes, updates };
};

/** What applying the file would do. */
export const planImport = (rows: string[][], complexes: BodyCorporate[], options: ImportOptions, now = new Date()): ImportPlan => {
  const plan: ImportPlan = { updates: [], created: [], duplicates: [], problems: [], kept: 0, asksAboutLevies: false };
  if (rows.length < 2) { plan.problems.push('The file has no rows to import.'); return plan; }
  const known = new Set(['ID', ...IMPORT_COLUMNS.map(c => c.header)]);
  if (!rows[0].includes('ID') && !rows[0].includes('BC Number') && !rows[0].includes('Name')) {
    plan.problems.push('The first row must hold the column names from the downloaded file.'); return plan;
  }
  rows[0].filter(h => h && !known.has(h)).forEach(h => plan.problems.push(`The column "${h}" is not one the portal knows, so it was left out.`));
  const same = (a: string, b?: string) => !!a && a.toLowerCase() === (b || '').trim().toLowerCase();
  const seen = new Set<string>();

  withHeaders(rows).forEach(({ row, rowNumber }) => {
    const id = row['ID'], bcNumber = row['BC Number'] || '', name = row['Name'] || '', address = row['Address'] || '';
    const label = `Row ${rowNumber}${name || bcNumber ? ` (${name || bcNumber})` : ''}`;
    const byId = id ? complexes.find(c => c.id === id) : undefined;
    const byNumber = byId || !bcNumber ? [] : complexes.filter(c => same(bcNumber, c.bcNumber));
    if (byNumber.length > 1) { plan.problems.push(`${label}: ${byNumber.length} complexes share this BC Number. Use the ID column. The row was left out.`); return; }
    const bc = byId || byNumber[0];
    if (bc) {
      if (seen.has(bc.id)) { plan.problems.push(`${label}: this complex is in the file more than once. Only the first row is used.`); return; }
      seen.add(bc.id);
      const { changes, updates } = readRow(row, bc, label, options, plan, complexes, now);
      if (changes.length) plan.updates.push({ id: bc.id, bcNumber: bc.bcNumber, name: bc.name, changes, updates });
      return;
    }
    if (!bcNumber && !name) { plan.problems.push(`${label}: no BC Number or Name. The row was left out.`); return; }
    const match = complexes.find(c => same(name, c.name)) || complexes.find(c => same(address, c.address));
    if (match) { plan.duplicates.push(`${label} looks like ${match.name} (${match.bcNumber}).`); return; }
    const key = `${bcNumber}|${name}`.toLowerCase();
    if (seen.has(key)) { plan.problems.push(`${label}: this new complex is in the file more than once. Only the first row is used.`); return; }
    seen.add(key);
    const blank = { id: '', bcNumber: '', name: '', address: '', units: 0, managerName: '', managementFee: 0, financialYearEnd: '', insuranceExpiry: '', meetings: [] } as unknown as BodyCorporate;
    plan.created.push({ id: `row-${rowNumber}`, bcNumber, name, address, data: readRow(row, blank, label, options, plan, complexes, now).updates });
  });
  return plan;
};

// ── Unit lists ──────────────────────────────────────────────────────────────

export const UNIT_HEADERS = ['BC Number', 'Name', 'Unit', 'Utility Interest'];
export interface UnitPlanRow { id: string; bcNumber: string; name: string; units: UnitEntry[]; saved: number; expected: number; total: number }

// Excel turns a unit such as 1/2 or 2-1 into a date.
const LOOKS_LIKE_DATE = /^(\d{1,2}-(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)(-\d{2,4})?|(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)-\d{2,4}|\d{1,2}\/\d{1,2}\/\d{2,4}|\d{4}-\d{2}-\d{2})$/i;
const unitKey = (unit: string): string => unit.replace(/\s/g, '').toLowerCase(); // as the disclosure matches them

/** One list per complex. A complex with any bad row is left out, because part of a list gives wrong levies. */
export const planUnits = (rows: string[][], complexes: BodyCorporate[]): { lists: UnitPlanRow[]; problems: string[] } => {
  if (rows.length < 2) return { lists: [], problems: ['The file has no rows to import.'] };
  const absent = ['BC Number', 'Unit', 'Utility Interest'].filter(h => !rows[0].includes(h));
  if (absent.length) return { lists: [], problems: [`The first row must have these columns: ${absent.join(', ')}.`] };
  const lists = new Map<string, UnitPlanRow>();
  const bad = new Map<string, string>();
  const unknown = new Set<string>();

  withHeaders(rows).forEach(({ row, rowNumber }) => {
    const number = row['BC Number'], unit = row['Unit'], interest = row['Utility Interest'].replace(/[,\s]/g, '');
    let found = complexes.filter(c => number && (c.bcNumber || '').trim().toLowerCase() === number.toLowerCase());
    if (found.length > 1) found = found.filter(c => c.name.trim().toLowerCase() === (row['Name'] || '').toLowerCase());
    if (found.length !== 1) {
      // The rest of this complex's list would be saved without this unit.
      complexes.filter(c => row['Name'] && c.name.trim().toLowerCase() === row['Name'].toLowerCase())
        .forEach(c => { if (!bad.has(c.id)) bad.set(c.id, `${c.name}: row ${rowNumber} has ${number ? 'a different' : 'no'} BC Number. The whole list was left out.`); });
      unknown.add(!number ? `Row ${rowNumber} has no BC Number.` : `${number}: no complex has this BC Number, or several do and the name does not match.`);
      return;
    }
    const bc = found[0];
    if (!lists.has(bc.id)) lists.set(bc.id, { id: bc.id, bcNumber: bc.bcNumber, name: bc.name, units: [], saved: bc.unitRegister?.length || 0, expected: Number(bc.units) || 0, total: 0 });
    const list = lists.get(bc.id)!;
    const wrong = !unit && !interest ? null
      : !unit ? 'has no unit number'
      : !(/^\d+(\.\d+)?$/.test(interest) && Number(interest) > 0) ? `has the utility interest "${row['Utility Interest']}", which is not a number above 0`
      : LOOKS_LIKE_DATE.test(unit) ? `has the unit "${unit}", which looks like a date. Excel changes units such as 1/2 into dates, so format that column as Text and type it again`
      : list.units.some(u => unitKey(u.unitNumber) === unitKey(unit)) ? `repeats unit ${unit}` : '';
    if (wrong === null) return; // a complex downloaded without a list yet
    if (wrong) { if (!bad.has(bc.id)) bad.set(bc.id, `${bc.name}: row ${rowNumber} ${wrong}. The whole list was left out.`); return; }
    list.units.push({ unitNumber: unit, utilityInterest: Number(interest) });
  });

  const saved = new Map(complexes.map(c => [c.id, c.unitRegister || []]));
  const sameList = (l: UnitPlanRow) => JSON.stringify(l.units) === JSON.stringify(saved.get(l.id)!.map(u => ({ unitNumber: u.unitNumber, utilityInterest: u.utilityInterest })));
  return {
    problems: [...unknown, ...bad.values()],
    lists: [...lists.values()].filter(l => l.units.length && !bad.has(l.id) && !sameList(l))
      .map(l => ({ ...l, total: l.units.reduce((sum, u) => sum + u.utilityInterest, 0) })),
  };
};
