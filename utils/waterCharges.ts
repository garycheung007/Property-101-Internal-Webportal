// Shared rules for how a complex charges water, and the S147 metered charges sentence.

export type WaterArrangement = 'unset' | 'own_meter' | 'included' | 'on_charged' | 'agent' | 'unknown';
export type MeteredAnswer = '' | 'none' | 'paid' | 'unpaid';

// WHY order matters: option text is free text set in Admin Panel, and "not included in levy"
// contains "included in levy". Anything unrecognised returns 'unknown' so staff must answer.
export const getWaterArrangement = (description?: string): WaterArrangement => {
  const d = (description || '').toLowerCase().trim();
  if (!d) return 'unset';
  if (d.includes('utility agent') || d.includes('third party')) return 'agent';
  if (/on[\s-]?charged/.test(d)) return 'on_charged';
  if (/\bown\b.*\bmeter/.test(d)) return 'own_meter';
  if (/\bincluded in\b/.test(d) && !/\bnot included in\b/.test(d)) return 'included';
  return 'unknown';
};

// On-charged by the body corporate itself. Utility agents bill owners directly, so they are excluded.
export const isWaterOnCharged = (description?: string): boolean =>
  getWaterArrangement(description) === 'on_charged';

export const defaultMeteredAnswer = (description?: string): MeteredAnswer => {
  const a = getWaterArrangement(description);
  return a === 'own_meter' || a === 'included' ? 'none' : '';
};

// Returns null unless the whole value is a plain dollar amount, e.g. "92.99" or "$1,234.50".
export const parseMoney = (value: string): number | null => {
  const v = value.replace(/[$,\s]/g, '');
  return /^\d+(\.\d{1,2})?$/.test(v) ? parseFloat(v) : null;
};

const pad = (n: number) => String(n).padStart(2, '0');

// Local date, not toISOString(): UTC is still "yesterday" during a New Zealand morning.
export const localToday = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const formatDate = (iso: string) =>
  new Date(iso + 'T00:00:00').toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' });

const formatMoney = (n: number) =>
  `$${n.toLocaleString('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export interface MeteredInput {
  description?: string;
  answer: MeteredAnswer;
  readingDate: string;
  amountOutstanding: string;
  lastCharge: string;
  agentName: string;
}

// What still stops an S147 being issued, or null when the water question is complete.
export const getMeteredProblem = (m: MeteredInput): string | null => {
  const arrangement = getWaterArrangement(m.description);
  if (arrangement === 'unset')
    return 'No water option is set for this complex. Choose one in Complexes → Disclosure tab → Water Rate, then save.';
  // The agent sentence says "named below", so the S147 must have an agent to name.
  if (arrangement === 'agent')
    return m.agentName ? null : 'No utility agent is chosen for this complex. Choose one in Complexes → Disclosure tab → Water Rate, then save.';
  if (!m.answer) return 'Answer the Metered Charges question.';
  if (m.answer === 'none') return null;
  if (!m.readingDate && isWaterOnCharged(m.description)) return 'Enter the last water reading date.';
  if (m.readingDate && m.readingDate > localToday()) return 'The last water reading date is in the future.';
  if (m.answer === 'unpaid') {
    const amount = parseMoney(m.amountOutstanding);
    return amount === null || amount <= 0 ? 'Enter the unpaid amount, for example 92.99.' : null;
  }
  return parseMoney(m.lastCharge) === null ? 'Enter the last charge, for example 92.99.' : null;
};

export const buildMeteredStatement = (m: MeteredInput): string => {
  if (getMeteredProblem(m)) return '[Metered charges not confirmed]';
  if (getWaterArrangement(m.description) === 'agent')
    return 'Metered water charges are managed by the utility agent named below. Please contact the agent directly for any amount outstanding.';
  if (m.answer === 'none') return 'There are no metered charges due to the body corporate.';
  const reading = m.readingDate ? `The last water reading was taken on ${formatDate(m.readingDate)}` : '';
  if (m.answer === 'unpaid') {
    return ['There are unpaid metered charges due to the body corporate.', reading && `${reading}.`,
      `The amount outstanding is ${formatMoney(parseMoney(m.amountOutstanding)!)}.`].filter(Boolean).join(' ');
  }
  const charge = formatMoney(parseMoney(m.lastCharge)!);
  return `There are no unpaid metered charges due to the body corporate. ${reading ? `${reading} and the` : 'The'} last charge was ${charge}.`;
};
