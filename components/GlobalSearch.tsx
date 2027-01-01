
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Building2, Calendar, HardHat, X } from 'lucide-react';
import { useData } from '../contexts/DataContext';

interface SearchResult {
  kind: 'property' | 'meeting' | 'contractor';
  label: string;
  sub: string;
  to: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  onOpen: () => void;
}

const GlobalSearch: React.FC<Props> = ({ open, onClose, onOpen }) => {
  const { complexes, contractors, loadMeetings, meetingsLoaded } = useData();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  // Ctrl+K / Cmd+K → open; Escape → close (guarded so Escape only fires when open)
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        onOpen();
      } else if (e.key === 'Escape' && open) {
        onClose();
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [open, onOpen, onClose]);

  // Focus input and kick off meeting load when opening
  useEffect(() => {
    if (open) {
      inputRef.current?.focus();
      loadMeetings(); // idempotent — exits early if meetingsLoaded is already true
      setQuery('');
      setActiveIdx(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]); // loadMeetings intentionally omitted to avoid harmless double-call loop

  const results = useMemo((): SearchResult[] => {
    const q = query.trim().toLowerCase();
    if (!q) return [];

    const props: SearchResult[] = complexes
      .filter(c =>
        c.name?.toLowerCase().includes(q) ||
        c.bcNumber?.toLowerCase().includes(q) ||
        c.address?.toLowerCase().includes(q)
      )
      .slice(0, 5)
      .map(c => ({
        kind: 'property',
        label: c.name || '(unnamed)',
        sub: c.bcNumber || '',
        to: `/complexes?id=${c.id}`,
      }));

    const meetings: SearchResult[] = !meetingsLoaded ? [] :
      complexes
        .flatMap(c => (c.meetings || []).map(m => ({ c, m })))
        .filter(({ m }) =>
          m.type?.toLowerCase().includes(q)
        )
        .slice(0, 4)
        .map(({ c, m }) => ({
          kind: 'meeting',
          label: `${m.type} — ${c.name}`,
          sub: m.date || '',
          to: `/complexes?id=${c.id}&tab=meetings`,
        }));

    const ctrs: SearchResult[] = contractors
      .filter(c =>
        c.name?.toLowerCase().includes(q) ||
        c.category?.toLowerCase().includes(q) ||
        c.contactPerson?.toLowerCase().includes(q)
      )
      .slice(0, 3)
      .map(c => ({
        kind: 'contractor',
        label: c.name,
        sub: c.category || '',
        to: '/contractors',
      }));

    return [...props, ...meetings, ...ctrs];
  }, [query, complexes, contractors, meetingsLoaded]);

  const handleSelect = (result: SearchResult) => {
    navigate(result.to);
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!results.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx(i => Math.min(i + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx(i => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' && results[activeIdx]) {
      handleSelect(results[activeIdx]);
    }
  };

  if (!open) return null;

  const kindIcon = (kind: string) => {
    if (kind === 'property') return <Building2 size={14} className="text-pink-600 dark:text-pink-400 shrink-0" />;
    if (kind === 'meeting') return <Calendar size={14} className="text-blue-600 dark:text-blue-400 shrink-0" />;
    return <HardHat size={14} className="text-amber-700 dark:text-amber-400 shrink-0" />;
  };

  // Build grouped results, assigning a stable global index to each item
  const propResults = results.filter(r => r.kind === 'property');
  const meetResults = results.filter(r => r.kind === 'meeting');
  const ctrResults  = results.filter(r => r.kind === 'contractor');
  const groups = [
    { label: 'PROPERTIES', items: propResults, offset: 0 },
    { label: 'MEETINGS',   items: meetResults, offset: propResults.length },
    { label: 'CONTRACTORS', items: ctrResults, offset: propResults.length + meetResults.length },
  ].filter(g => g.items.length > 0);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-24 px-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/40" aria-hidden="true" />
      <div
        className="relative w-full max-w-lg bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Search input */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-100 dark:border-slate-800">
          <Search size={16} className="text-slate-500 dark:text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={e => { setQuery(e.target.value); setActiveIdx(0); }}
            onKeyDown={handleKeyDown}
            placeholder="Search properties, meetings, contractors…"
            className="flex-1 bg-transparent text-sm text-slate-800 dark:text-white placeholder-slate-400 outline-none"
          />
          {query && (
            <button onClick={() => setQuery('')} className="text-slate-500 dark:text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
              <X size={14} />
            </button>
          )}
          <kbd className="hidden sm:flex items-center text-[12px] font-mono text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700">Esc</kbd>
        </div>

        {/* Results body */}
        {query.trim() === '' ? (
          <div className="px-4 py-6 text-center text-sm text-slate-500 dark:text-slate-400">
            Start typing to search…
          </div>
        ) : results.length === 0 ? (
          <div className="px-4 py-6 text-center text-sm text-slate-500 dark:text-slate-400">
            No results for "<span className="font-medium text-slate-600 dark:text-slate-300">{query}</span>"
          </div>
        ) : (
          <div className="max-h-80 overflow-y-auto py-2">
            {groups.map(group => (
              <div key={group.label}>
                <div className="px-4 py-1.5 text-[12px] font-bold text-slate-500 dark:text-slate-400">
                  {group.label}
                </div>
                {group.items.map((result, i) => {
                  const idx = group.offset + i;
                  return (
                    <button
                      key={`${result.kind}-${idx}`}
                      onClick={() => handleSelect(result)}
                      onMouseEnter={() => setActiveIdx(idx)}
                      className={`w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors ${
                        activeIdx === idx
                          ? 'bg-pink-50 dark:bg-pink-950/30'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      {kindIcon(result.kind)}
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium text-slate-800 dark:text-white truncate">{result.label}</div>
                        {result.sub && <div className="text-[12px] text-slate-500 dark:text-slate-400 truncate">{result.sub}</div>}
                      </div>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        )}

        {/* Keyboard hint footer */}
        <div className="flex items-center gap-4 px-4 py-2 border-t border-slate-100 dark:border-slate-800 text-[12px] text-slate-500 dark:text-slate-400">
          <span><kbd className="font-mono">↑↓</kbd> navigate</span>
          <span><kbd className="font-mono">↵</kbd> open</span>
          <span><kbd className="font-mono">Esc</kbd> close</span>
          {!meetingsLoaded && <span className="ml-auto italic">Loading meetings…</span>}
        </div>
      </div>
    </div>
  );
};

export default GlobalSearch;
