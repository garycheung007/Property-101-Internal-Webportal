import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

interface DialogOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface OpenDialog extends DialogOptions {
  kind: 'confirm' | 'notice' | 'prompt';
  placeholder?: string;
  resolve: (value: string | null) => void;
}

interface DialogContextType {
  /** Asks a yes/no question. Resolves to true only when the person confirms. */
  confirm: (options: DialogOptions) => Promise<boolean>;
  /** Shows a message with an OK button. */
  notice: (options: DialogOptions) => Promise<void>;
  /** Asks for a line of text. Resolves to null when cancelled. */
  prompt: (options: DialogOptions & { placeholder?: string }) => Promise<string | null>;
}

const DialogContext = createContext<DialogContextType | undefined>(undefined);

export const DialogProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [queue, setQueue] = useState<OpenDialog[]>([]);
  const [text, setText] = useState('');
  const boxRef = useRef<HTMLFormElement>(null);
  const current = queue[0];

  const open = useCallback((dialog: Omit<OpenDialog, 'resolve'>) => new Promise<string | null>(resolve => {
    setQueue(q => [...q, { ...dialog, resolve }]);
  }), []);

  const confirm = useCallback(async (o: DialogOptions) => (await open({ ...o, kind: 'confirm' })) !== null, [open]);
  const notice = useCallback(async (o: DialogOptions) => { await open({ ...o, kind: 'notice' }); }, [open]);
  const prompt = useCallback((o: DialogOptions & { placeholder?: string }) => open({ ...o, kind: 'prompt' }), [open]);

  const close = (value: string | null) => {
    current?.resolve(value);
    setQueue(q => q.slice(1));
  };
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    if (!current) return;
    setText('');
    const before = document.activeElement as HTMLElement | null;
    // Deleting and overwriting start on Cancel, so pressing Enter by habit does no harm.
    boxRef.current?.querySelector<HTMLElement>(current.kind === 'prompt' ? 'input' : current.danger ? '[data-cancel]' : '[type=submit]')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' && e.key !== 'Tab') return;
      // Keep these keys from also closing a window underneath.
      e.stopImmediatePropagation();
      if (e.key === 'Escape') { e.preventDefault(); closeRef.current(null); return; }
      const els = Array.from(boxRef.current?.querySelectorAll<HTMLElement>('input, button') || []);
      const i = els.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      els[(i + (e.shiftKey ? -1 : 1) + els.length) % els.length]?.focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => { window.removeEventListener('keydown', onKey, true); before?.focus?.(); };
  }, [current]);

  return (
    <DialogContext.Provider value={{ confirm, notice, prompt }}>
      {children}
      {current && (
        <div className="fixed inset-0 z-[9000] bg-black/50 flex items-center justify-center p-4">
          <form
            ref={boxRef}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="dialog-title"
            onSubmit={e => { e.preventDefault(); close(current.kind === 'prompt' ? text : 'ok'); }}
            className="bg-white dark:bg-slate-900 rounded-2xl p-6 shadow-2xl w-full max-w-md max-h-[85vh] overflow-y-auto border dark:border-slate-800"
          >
            <h3 id="dialog-title" className="text-base font-bold text-slate-800 dark:text-white">{current.title}</h3>
            {current.message && <p className="text-sm text-slate-600 dark:text-slate-300 mt-2 whitespace-pre-line break-words">{current.message}</p>}
            {current.kind === 'prompt' && (
              <input
                type="text" value={text} onChange={e => setText(e.target.value)} placeholder={current.placeholder} aria-label={current.title}
                className="w-full mt-4 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-pink-500"
              />
            )}
            <div className="flex gap-3 justify-end mt-5">
              {current.kind !== 'notice' && (
                <button type="button" data-cancel onClick={() => close(null)} className="px-4 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors focus:outline-none focus:ring-2 focus:ring-pink-500">
                  {current.cancelLabel || 'Cancel'}
                </button>
              )}
              <button type="submit" className={`px-4 py-2 text-sm text-white rounded-xl font-bold transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2 ${current.danger ? 'bg-red-600 hover:bg-red-700 focus:ring-red-500' : 'bg-pink-600 hover:bg-pink-700 focus:ring-pink-500'}`}>
                {current.confirmLabel || 'OK'}
              </button>
            </div>
          </form>
        </div>
      )}
    </DialogContext.Provider>
  );
};

export const useDialog = () => {
  const context = useContext(DialogContext);
  if (!context) throw new Error('useDialog must be used within a DialogProvider');
  return context;
};
