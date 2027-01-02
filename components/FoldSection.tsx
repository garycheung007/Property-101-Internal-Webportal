import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, ChevronDown } from 'lucide-react';

/** A card that folds away. The heading shows what is missing, so a folded card never hides a gap. */
const FoldSection: React.FC<{
  title: string;
  description?: string;
  icon?: React.ReactNode;
  /** What is missing. An empty list shows "Filled in"; leave out when nothing is required. */
  missing?: string[];
  /** Anything else to check, such as a date that has passed. */
  warning?: string;
  defaultOpen?: boolean;
  /** Extra buttons, shown while open. */
  action?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, description, icon, missing, warning, defaultOpen = false, action, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border dark:border-slate-800">
      <div className="flex items-center gap-3 px-4 sm:px-6 py-4">
        <h3 className="flex-1 min-w-0">
          <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className="w-full flex items-center gap-3 text-left">
            {icon && <span className="hidden sm:flex w-9 h-9 flex-shrink-0 bg-pink-100 dark:bg-pink-900/30 rounded-xl items-center justify-center text-pink-700 dark:text-pink-400">{icon}</span>}
            <span className="flex-1 min-w-0">
              <span className="block font-bold text-sm text-slate-800 dark:text-white">{title}</span>
              {description && <span className="block text-xs font-normal text-slate-500 dark:text-slate-400">{description}</span>}
              {missing && missing.length > 0 && <span className="mt-1 flex items-start gap-1.5 text-[12px] font-bold text-amber-700 dark:text-amber-400"><AlertCircle size={13} className="mt-0.5 flex-shrink-0" /> Missing: {missing.join(', ')}</span>}
              {warning && <span className="mt-1 flex items-start gap-1.5 text-[12px] font-bold text-amber-700 dark:text-amber-400"><AlertCircle size={13} className="mt-0.5 flex-shrink-0" /> {warning}</span>}
            </span>
            {missing && missing.length === 0 && !warning && <span className="flex items-center gap-1 text-[12px] font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap"><CheckCircle2 size={13} /> Filled in</span>}
            <ChevronDown size={18} className={`flex-shrink-0 text-slate-500 dark:text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        </h3>
        {open && action}
      </div>
      {open && <div className="px-4 sm:px-6 pb-6 pt-4 border-t dark:border-slate-800">{children}</div>}
    </section>
  );
};

export default FoldSection;
