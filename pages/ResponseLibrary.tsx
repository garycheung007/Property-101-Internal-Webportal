
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { useData } from '../contexts/DataContext';
import { useAuth } from '../contexts/AuthContext';
import { ResponseTemplate, BodyCorporate, Meeting } from '../types';
import { MessageSquare, Search, Plus, Edit2, Trash2, X, Copy, Check, Loader2, Save, Bold, Italic, Underline, List, Link, Unlink } from 'lucide-react';
import { localToday } from '../utils/dates';
import { useDialog } from '../contexts/DialogContext';

const CATEGORIES = ['General', 'Insurance', 'Meetings', 'Levy Queries', 'Maintenance', 'Disclosure', 'Complaints', 'Other'];

const CATEGORY_COLORS: Record<string, string> = {
  'General':      'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
  'Insurance':    'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
  'Meetings':     'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400',
  'Levy Queries': 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
  'Maintenance':  'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400',
  'Disclosure':   'bg-pink-100 text-pink-700 dark:bg-pink-900/30 dark:text-pink-400',
  'Complaints':   'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
  'Other':        'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
};

// Tailwind arbitrary-variant classes for rendering HTML body content
const RICH_CLASS =
  '[&_strong]:font-bold [&_b]:font-bold ' +
  '[&_em]:italic [&_i]:italic ' +
  '[&_u]:underline ' +
  '[&_ul]:list-disc [&_ul]:pl-5 [&_ul]:my-1.5 ' +
  '[&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:my-1.5 ' +
  '[&_li]:mb-0.5 ' +
  '[&_a]:text-blue-600 [&_a]:underline dark:[&_a]:text-blue-400 ' +
  '[&_p]:mb-1.5';

const stripHtml = (html: string): string => {
  const tmp = document.createElement('div');
  tmp.innerHTML = html;
  return tmp.textContent || tmp.innerText || '';
};

// Convert legacy plain-text bodies to HTML; pass through bodies that already contain tags.
const toHtml = (body: string): string => {
  if (/<[a-z][\s\S]*>/i.test(body)) return body;
  return body
    .split('\n')
    .map(line =>
      line.trim() === ''
        ? '<p><br></p>'
        : `<p>${line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`
    )
    .join('');
};

// ── Rich Text Editor ─────────────────────────────────────────────────────────

const RichEditor: React.FC<{
  initialValue: string;
  editorRef: React.RefObject<HTMLDivElement>;
}> = ({ initialValue, editorRef }) => {
  const { prompt } = useDialog();
  useEffect(() => {
    if (editorRef.current) editorRef.current.innerHTML = toHtml(initialValue);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const exec = (cmd: string, val?: string) => {
    document.execCommand(cmd, false, val);
    editorRef.current?.focus();
  };

  const insertLink = async () => {
    // Save selection before prompt interrupts focus
    const sel = window.getSelection();
    const range = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
    const url = await prompt({ title: 'Add a link', placeholder: 'https://example.com', confirmLabel: 'Add link' });
    if (!url) return;
    editorRef.current?.focus();
    if (range && sel) { sel.removeAllRanges(); sel.addRange(range); }
    exec('createLink', url);
  };

  // onMouseDown + preventDefault keeps editor focus when clicking toolbar buttons
  const md = (e: React.MouseEvent, fn: () => void) => { e.preventDefault(); fn(); };
  const tbtn = 'p-1.5 text-slate-500 dark:text-slate-400 hover:text-pink-600 hover:bg-pink-50 dark:hover:bg-pink-900/20 rounded transition-colors';
  const sep = <div className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-1 shrink-0" />;

  return (
    <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden focus-within:ring-2 focus-within:ring-pink-500 focus-within:border-pink-500">
      <div className="flex items-center gap-0.5 px-2 py-1.5 border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 flex-wrap">
        <button type="button" onMouseDown={e => md(e, () => exec('bold'))}                className={tbtn} title="Bold"><Bold size={13} /></button>
        <button type="button" onMouseDown={e => md(e, () => exec('italic'))}              className={tbtn} title="Italic"><Italic size={13} /></button>
        <button type="button" onMouseDown={e => md(e, () => exec('underline'))}           className={tbtn} title="Underline"><Underline size={13} /></button>
        {sep}
        <button type="button" onMouseDown={e => md(e, () => exec('insertUnorderedList'))} className={tbtn} title="Bullet list"><List size={13} /></button>
        {sep}
        <button type="button" onMouseDown={e => md(e, insertLink)}                        className={tbtn} title="Insert link"><Link size={13} /></button>
        <button type="button" onMouseDown={e => md(e, () => exec('unlink'))}              className={tbtn} title="Remove link"><Unlink size={13} /></button>
      </div>
      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        className={`min-h-[200px] p-3 text-sm focus:outline-none dark:bg-slate-800 dark:text-white leading-relaxed ${RICH_CLASS}`}
      />
    </div>
  );
};

// ── Main component ────────────────────────────────────────────────────────────

const ResponseLibrary: React.FC = () => {
  const { responseTemplates, deleteResponseTemplate, complexes, contractors, loadMeetings, meetingsLoaded } = useData();
  const { user, hasPermission } = useAuth();
  const { confirm, notice } = useDialog();
  const isAdmin = hasPermission('manage_templates');
  const canManageResponses = hasPermission('manage_response_library');

  const [searchTerm, setSearchTerm]             = useState('');
  const [filterCategory, setFilterCategory]     = useState('all');
  const [isModalOpen, setIsModalOpen]           = useState(false);
  const [editingTemplate, setEditingTemplate]   = useState<ResponseTemplate | null>(null);
  const [selectedTemplate, setSelectedTemplate] = useState<ResponseTemplate | null>(null);
  const [deletingIds, setDeletingIds]           = useState<Set<string>>(new Set());
  const [copiedId, setCopiedId]                 = useState<string | null>(null);
  const [mergeComplexId, setMergeComplexId]     = useState('');
  const [mergeMeetingId, setMergeMeetingId]     = useState('');
  const [bracketValues, setBracketValues]       = useState<Record<string, string>>({});
  const [meetingsLoading, setMeetingsLoading]   = useState(false);
  const [showBrokerWarning, setShowBrokerWarning] = useState(false);
  const [pendingCopyHtml, setPendingCopyHtml]     = useState<string | null>(null);

  const formatDateStr = (dateStr: string | undefined): string => {
    if (!dateStr) return '';
    const parts = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (parts) {
      const d = new Date(parseInt(parts[1]), parseInt(parts[2]) - 1, parseInt(parts[3]));
      return d.toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' });
    }
    return dateStr;
  };

  // Reset bracket fill-in values and meeting when template changes
  useEffect(() => { setBracketValues({}); setMergeMeetingId(''); }, [selectedTemplate?.id]);

  // Load all meetings when a complex is selected (if not yet loaded)
  useEffect(() => {
    setMergeMeetingId('');
    if (mergeComplexId && !meetingsLoaded) {
      setMeetingsLoading(true);
      loadMeetings().finally(() => setMeetingsLoading(false));
    }
  }, [mergeComplexId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Extract [bracket] placeholders from raw HTML (deduplicated, in order)
  const extractBrackets = (html: string): string[] => {
    const unique: string[] = [];
    const seen = new Set<string>();
    for (const m of html.matchAll(/\[([^\]]+)\]/g)) {
      if (!seen.has(m[1])) { seen.add(m[1]); unique.push(m[1]); }
    }
    return unique;
  };

  // Replace filled-in bracket values in text
  const applyBrackets = (text: string, values: Record<string, string>): string =>
    Object.entries(values).reduce(
      (acc, [key, val]) => val ? acc.replaceAll(`[${key}]`, val) : acc,
      text
    );

  const applyMergeFields = (text: string, bc: BodyCorporate, meeting?: Meeting): string => {
    const broker = contractors.find(c =>
      c.category === 'Insurance Broker' &&
      c.name.toLowerCase() === (bc.insuranceBroker || '').toLowerCase()
    );
    return text
      .replace(/\{\{BC_Name\}\}/gi,            bc.name)
      .replace(/\{\{BC_Number\}\}/gi,          bc.bcNumber)
      .replace(/\{\{BC_Address\}\}/gi,         bc.address)
      .replace(/\{\{Manager_Name\}\}/gi,       bc.managerName || '')
      .replace(/\{\{Manager_Title\}\}/gi,      user?.title || '')
      .replace(/\{\{Manager_Email\}\}/gi,      user?.email || '')
      .replace(/\{\{Current_Date\}\}/gi,       new Date().toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' }))
      .replace(/\{\{AGM_Date\}\}/gi,           formatDateStr(bc.nextAgmDate))
      .replace(/\{\{Financial_Year_End\}\}/gi, formatDateStr(bc.financialYearEnd))
      .replace(/\{\{Meeting_Date\}\}/gi,       meeting ? formatDateStr(meeting.date) : '{{Meeting_Date}}')
      .replace(/\{\{Meeting_Time\}\}/gi,       meeting ? (meeting.time || '') : '{{Meeting_Time}}')
      .replace(/\{\{Broker_Name\}\}/gi,        broker?.name || '{{Broker_Name}}')
      .replace(/\{\{Broker_Contact\}\}/gi,     broker?.contactPerson || '{{Broker_Contact}}')
      .replace(/\{\{Broker_Email\}\}/gi,       broker?.email || '{{Broker_Email}}')
      .replace(/\{\{Broker_Phone\}\}/gi,       broker?.phone || '{{Broker_Phone}}');
  };

  const filtered = useMemo(() => (
    responseTemplates
      .filter(t =>
        (filterCategory === 'all' || t.category === filterCategory) &&
        (t.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
         stripHtml(t.body).toLowerCase().includes(searchTerm.toLowerCase()) ||
         t.category.toLowerCase().includes(searchTerm.toLowerCase()))
      )
      .sort((a, b) => a.title.localeCompare(b.title))
  ), [responseTemplates, searchTerm, filterCategory]);

  const handleCopy = async (template: ResponseTemplate, overrideHtml?: string) => {
    const html = overrideHtml ?? toHtml(template.body);
    const plain = stripHtml(html);
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html':  new Blob([html],  { type: 'text/html' }),
          'text/plain': new Blob([plain], { type: 'text/plain' }),
        }),
      ]);
    } catch {
      // Fallback for browsers that don't support ClipboardItem
      await navigator.clipboard.writeText(plain);
    }
    setCopiedId(template.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleDelete = async (e: React.MouseEvent, id: string, title: string) => {
    e.stopPropagation();
    if (!await confirm({ title: `Delete "${title}"?`, message: 'This cannot be undone.', confirmLabel: 'Delete', danger: true })) return;
    setDeletingIds(prev => new Set(prev).add(id));
    try {
      await deleteResponseTemplate(id);
      if (selectedTemplate?.id === id) setSelectedTemplate(null);
    } catch (err: any) {
      notice({ title: 'Could not delete', message: err.message });
    } finally {
      setDeletingIds(prev => { const s = new Set(prev); s.delete(id); return s; });
    }
  };

  const handleEdit = (e: React.MouseEvent, t: ResponseTemplate) => {
    e.stopPropagation();
    setEditingTemplate(t);
    setSelectedTemplate(null);
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setEditingTemplate(null);
  };

  const categoryColor = (cat: string) => CATEGORY_COLORS[cat] || CATEGORY_COLORS['Other'];

  if (!hasPermission('view_response_library')) return <Navigate to="/" replace />;
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 dark:text-white">Response Library</h1>
          <p className="text-slate-500 dark:text-slate-400">Pre-written responses for common enquiries.</p>
        </div>
        {canManageResponses && (
          <button
            onClick={() => setIsModalOpen(true)}
            className="bg-pink-600 hover:bg-pink-700 text-white px-5 py-2.5 rounded-xl font-bold text-sm flex items-center gap-2 shadow-lg transition-all"
          >
            <Plus size={18} /> Add Response
          </button>
        )}
      </div>

      {/* Search + Filter */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-800 p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" size={18} />
          <input
            type="text"
            placeholder="Search by title or content..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-pink-500 text-sm transition-all"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
          />
        </div>
        <select
          className="py-2.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-white text-sm outline-none focus:ring-2 focus:ring-pink-500 transition-all"
          value={filterCategory}
          onChange={e => setFilterCategory(e.target.value)}
        >
          <option value="all">All Categories</option>
          {CATEGORIES.map(cat => <option key={cat} value={cat}>{cat}</option>)}
        </select>
      </div>

      {/* Cards */}
      {filtered.length === 0 ? (
        <div className="text-center py-20 text-slate-500 dark:text-slate-400">
          <MessageSquare size={40} className="mx-auto mb-3 opacity-30" />
          <p className="italic text-sm">
            {responseTemplates.length === 0 ? 'No responses yet. Add one to get started.' : 'No responses matched your search.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map(t => (
            <div
              key={t.id}
              onClick={() => setSelectedTemplate(t)}
              className={`bg-white dark:bg-slate-900 rounded-2xl shadow-sm border dark:border-slate-800 p-5 cursor-pointer transition-all hover:shadow-md hover:border-pink-200 dark:hover:border-pink-800 ${deletingIds.has(t.id) ? 'opacity-40 pointer-events-none grayscale' : ''}`}
            >
              <div className="flex items-start justify-between gap-2 mb-3">
                <span className={`text-[12px] font-bold px-2.5 py-1 rounded-lg whitespace-nowrap ${categoryColor(t.category)}`}>
                  {t.category}
                </span>
                {canManageResponses && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={e => handleEdit(e, t)}
                      className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-pink-600 hover:bg-pink-50 dark:hover:bg-pink-900/20 rounded-lg transition-colors"
                      title="Edit"
                    >
                      <Edit2 size={14} />
                    </button>
                    <button
                      onClick={e => handleDelete(e, t.id, t.title)}
                      className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/20 rounded-lg transition-colors"
                      title="Delete"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                )}
              </div>
              <h3 className="font-bold text-slate-800 dark:text-white text-sm mb-2 leading-snug">{t.title}</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed line-clamp-3">{stripHtml(t.body)}</p>
              <div className="mt-4 pt-3 border-t dark:border-slate-800 flex items-center justify-between">
                <span className="text-[12px] text-slate-500 dark:text-slate-400 font-bold">Click to view &amp; copy</span>
                <Copy size={13} className="text-slate-500 dark:text-slate-400" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Detail Modal */}
      {selectedTemplate && (() => {
        const mergeComplex = complexes.find(c => c.id === mergeComplexId);
        const today = localToday();
        const upcomingMeetings: Meeting[] = mergeComplex?.meetings
          ? [...mergeComplex.meetings]
              .filter(m => m.date >= today)
              .sort((a, b) => a.date.localeCompare(b.date))
          : [];
        const selectedMeeting = upcomingMeetings.find(m => m.id === mergeMeetingId);
        const rawHtml = toHtml(selectedTemplate.body);
        const afterMerge = mergeComplex ? applyMergeFields(rawHtml, mergeComplex, selectedMeeting) : rawHtml;
        const displayHtml = applyBrackets(afterMerge, bracketValues);
        const displayTitle = mergeComplex
          ? applyBrackets(applyMergeFields(selectedTemplate.title, mergeComplex, selectedMeeting), bracketValues)
          : selectedTemplate.title;
        const brackets = extractBrackets(rawHtml);
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
            onClick={() => setSelectedTemplate(null)}
          >
            <div
              className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-2xl shadow-2xl border dark:border-slate-800 overflow-hidden flex flex-col max-h-[85vh]"
              onClick={e => e.stopPropagation()}
            >
              <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50 dark:bg-slate-950 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <span className={`text-[12px] font-bold px-2.5 py-1 rounded-lg whitespace-nowrap shrink-0 ${categoryColor(selectedTemplate.category)}`}>
                    {selectedTemplate.category}
                  </span>
                  <h3 className="font-bold text-slate-800 dark:text-white text-sm truncate">{displayTitle}</h3>
                </div>
                <button onClick={() => setSelectedTemplate(null)} className="text-slate-500 dark:text-slate-400 hover:text-slate-600 p-1 shrink-0">
                  <X size={20} />
                </button>
              </div>
              {/* Fill for — complex + meeting selectors */}
              <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/70 shrink-0 flex items-center gap-2.5 flex-wrap">
                <span className="text-[12px] font-bold text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">Fill for</span>
                <select
                  className="flex-1 min-w-0 text-sm border border-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-pink-500"
                  value={mergeComplexId}
                  onChange={e => setMergeComplexId(e.target.value)}
                >
                  <option value="">— No complex (show raw tags) —</option>
                  {[...complexes].sort((a, b) => a.name.localeCompare(b.name)).map(c => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                {mergeComplexId && /\{\{Meeting_(?:Date|Time)\}\}/i.test(selectedTemplate.body) && (
                  <>
                    <span className="text-[12px] font-bold text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">Meeting</span>
                    {meetingsLoading ? (
                      <Loader2 size={14} className="animate-spin text-slate-500 dark:text-slate-400 shrink-0" />
                    ) : (
                      <select
                        className="text-sm border border-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-pink-500 max-w-[180px]"
                        value={mergeMeetingId}
                        onChange={e => setMergeMeetingId(e.target.value)}
                      >
                        <option value="">— None —</option>
                        {upcomingMeetings.map(m => (
                          <option key={m.id} value={m.id}>{m.type} · {formatDateStr(m.date)}</option>
                        ))}
                      </select>
                    )}
                  </>
                )}
              </div>
              {/* Bracket fill-in fields */}
              {brackets.length > 0 && (
                <div className="px-4 py-2.5 border-b border-amber-100 dark:border-amber-900/40 bg-amber-50 dark:bg-amber-950/20 shrink-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[12px] font-bold text-amber-700 dark:text-amber-400 whitespace-nowrap shrink-0">Fill in</span>
                    {brackets.map(key => (
                      <div key={key} className="flex items-center gap-1.5 bg-white dark:bg-slate-800 rounded-lg border border-amber-200 dark:border-amber-800/50 px-2 py-1">
                        <span className="text-[12px] font-mono text-amber-700 dark:text-amber-400 whitespace-nowrap shrink-0">[{key}]</span>
                        <input
                          type="text"
                          placeholder="type here…"
                          value={bracketValues[key] || ''}
                          onChange={e => setBracketValues(prev => ({ ...prev, [key]: e.target.value }))}
                          className="text-xs outline-none bg-transparent dark:text-white w-24 min-w-0 placeholder-slate-300 dark:placeholder-slate-600"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div className="p-6 overflow-y-auto flex-1">
                <div
                  className={`text-sm text-slate-700 dark:text-slate-200 leading-relaxed ${RICH_CLASS}`}
                  dangerouslySetInnerHTML={{ __html: displayHtml }}
                />
              </div>
              <div className="p-4 border-t border-slate-100 dark:border-slate-800 flex justify-end gap-3 bg-slate-50 dark:bg-slate-950 shrink-0">
                {canManageResponses && (
                  <button
                    onClick={e => handleEdit(e, selectedTemplate)}
                    className="px-4 py-2 text-sm font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-xl transition-colors flex items-center gap-2"
                  >
                    <Edit2 size={15} /> Edit
                  </button>
                )}
                <button
                  onClick={() => {
                    const hasBrokerTags = /\{\{Broker_/i.test(displayHtml);
                    if (hasBrokerTags) {
                      setPendingCopyHtml(displayHtml);
                      setShowBrokerWarning(true);
                    } else {
                      handleCopy(selectedTemplate, displayHtml);
                    }
                  }}
                  className={`px-5 py-2 text-sm font-bold rounded-xl transition-all flex items-center gap-2 ${copiedId === selectedTemplate.id ? 'bg-emerald-700 text-white' : 'bg-pink-600 hover:bg-pink-700 text-white'}`}
                >
                  {copiedId === selectedTemplate.id
                    ? <><Check size={15} /> Copied!</>
                    : <><Copy size={15} /> Copy to Clipboard</>}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Broker warning modal */}
      {showBrokerWarning && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/70 p-4 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-md shadow-2xl border dark:border-slate-800 overflow-hidden">
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 bg-amber-50 dark:bg-amber-950/30 flex items-start gap-3">
              <div className="w-9 h-9 rounded-full bg-amber-100 dark:bg-amber-900/40 flex items-center justify-center shrink-0 mt-0.5">
                <span className="text-amber-700 dark:text-amber-400 text-lg font-bold">!</span>
              </div>
              <div>
                <h3 className="font-bold text-slate-800 dark:text-white text-sm">Broker details not found</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                  The broker information for this complex could not be filled in automatically.
                </p>
              </div>
            </div>
            <div className="p-5 space-y-2 text-sm text-slate-600 dark:text-slate-300">
              <p className="font-semibold text-slate-700 dark:text-slate-200">To fix this:</p>
              <ol className="list-decimal pl-4 space-y-1 text-xs leading-relaxed">
                <li>Open the complex and go to the <strong>Insurance tab</strong> — make sure the Broker field is filled in.</li>
                <li>Go to <strong>Contractors</strong> — ensure a contractor exists with that exact name under the <strong>Insurance Broker</strong> category.</li>
              </ol>
            </div>
            <div className="p-4 border-t border-slate-100 dark:border-slate-800 flex justify-end gap-3 bg-slate-50 dark:bg-slate-950">
              <button
                onClick={() => { setShowBrokerWarning(false); setPendingCopyHtml(null); }}
                className="px-4 py-2 text-sm font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-xl transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  if (selectedTemplate && pendingCopyHtml) handleCopy(selectedTemplate, pendingCopyHtml);
                  setShowBrokerWarning(false);
                  setPendingCopyHtml(null);
                }}
                className="px-5 py-2 text-sm font-bold bg-amber-700 hover:bg-amber-800 text-white rounded-xl transition-colors flex items-center gap-2"
              >
                <Copy size={14} /> Copy Anyway
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Modal */}
      {isModalOpen && (
        <ResponseModal template={editingTemplate} onClose={handleCloseModal} />
      )}
    </div>
  );
};

// ── Add / Edit Modal ─────────────────────────────────────────────────────────

const ResponseModal: React.FC<{
  template: ResponseTemplate | null;
  onClose: () => void;
}> = ({ template, onClose }) => {
  const { addResponseTemplate, updateResponseTemplate } = useData();
  const { user } = useAuth();
  const { notice } = useDialog();
  const editorRef = useRef<HTMLDivElement>(null);
  const [form, setForm] = useState({
    title:    template?.title    || '',
    category: template?.category || 'General',
  });
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = editorRef.current?.innerHTML?.trim() ?? '';
    if (!form.title.trim() || !stripHtml(body).trim()) return;
    setIsSaving(true);
    try {
      if (template) {
        await updateResponseTemplate({
          ...template,
          ...form,
          body,
          updatedAt: new Date().toISOString(),
          updatedBy: user?.name || '',
        });
      } else {
        await addResponseTemplate({
          ...form,
          body,
          createdAt: new Date().toISOString(),
          createdBy: user?.name || '',
        });
      }
      onClose();
    } catch (err: any) {
      notice({ title: 'Could not save', message: err.message });
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-xl shadow-2xl border dark:border-slate-800 overflow-hidden flex flex-col max-h-[90vh]">
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-slate-50 dark:bg-slate-950 shrink-0">
          <h3 className="font-bold text-slate-800 dark:text-white text-xs">
            {template ? 'Edit Response' : 'New Response'}
          </h3>
          <button onClick={onClose} disabled={isSaving} className="text-slate-500 dark:text-slate-400 hover:text-slate-600 p-1">
            <X size={20} />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto flex-1">
          <div>
            <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Title</label>
            <input
              required
              type="text"
              className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-3 text-sm focus:ring-2 focus:ring-pink-500 outline-none"
              placeholder="e.g. Insurance Valuation Request"
              value={form.title}
              onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
            />
          </div>
          <div>
            <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Category</label>
            <select
              className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-3 text-sm bg-white dark:bg-slate-800 outline-none focus:ring-2 focus:ring-pink-500"
              value={form.category}
              onChange={e => setForm(f => ({ ...f, category: e.target.value }))}
            >
              {CATEGORIES.map(cat => <option key={cat} value={cat}>{cat}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Response Text</label>
            <div className="flex flex-wrap gap-1 mb-2">
              {['{{BC_Name}}','{{BC_Number}}','{{BC_Address}}','{{Manager_Name}}','{{Manager_Title}}','{{Manager_Email}}','{{Current_Date}}','{{AGM_Date}}','{{Meeting_Date}}','{{Meeting_Time}}','{{Financial_Year_End}}','{{Broker_Name}}','{{Broker_Contact}}','{{Broker_Email}}','{{Broker_Phone}}'].map(tag => (
                <button
                  key={tag}
                  type="button"
                  title="Insert at cursor"
                  onMouseDown={e => { e.preventDefault(); editorRef.current?.focus(); document.execCommand('insertText', false, tag); }}
                  className="font-mono text-[12px] bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 px-1.5 py-0.5 rounded hover:bg-pink-50 dark:hover:bg-pink-900/20 hover:text-pink-600 dark:hover:text-pink-400 transition-colors"
                >
                  {tag}
                </button>
              ))}
            </div>
            <RichEditor initialValue={template?.body ?? ''} editorRef={editorRef} />
          </div>
          <button
            type="submit"
            disabled={isSaving}
            className="w-full bg-pink-600 hover:bg-pink-700 text-white py-4 rounded-2xl font-bold transition-all shadow-lg flex items-center justify-center gap-2 disabled:opacity-50 text-xs"
          >
            {isSaving ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
            {isSaving ? 'Saving...' : (template ? 'Update Response' : 'Save Response')}
          </button>
        </form>
      </div>
    </div>
  );
};

export default ResponseLibrary;
