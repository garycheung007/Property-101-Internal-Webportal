import React, { useState } from 'react';
import { Check, Copy, Mail } from 'lucide-react';
import { useToast } from '../contexts/ToastContext';
import { mailLink } from '../utils/email';

/** Copy and "Open in email" for a drafted email. Staff attach the documents and send it themselves. */
const EmailButtons: React.FC<{ subject: string; body: string }> = ({ subject, body }) => {
  const { showToast } = useToast();
  const [copied, setCopied] = useState(false);
  const link = mailLink(subject, body);

  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); return true; }
    catch { showToast('The text could not be copied. Select it and press Ctrl+C.', 'error'); return false; }
  };

  return (
    <div className="flex items-center gap-2 shrink-0">
      <button
        type="button"
        onClick={async () => {
          if (!await copy(`Subject: ${subject}\n\n${body}`)) return;
          setCopied(true);
          setTimeout(() => setCopied(false), 2200);
        }}
        className={`flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl border transition-colors ${copied ? 'bg-emerald-700 border-emerald-700 text-white' : 'border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'}`}
      >
        {copied ? <><Check size={13} /> Copied!</> : <><Copy size={13} /> Copy</>}
      </button>
      {/* A new tab, so the portal stays open and never asks about unsaved changes. */}
      <a
        href={link.href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={async e => {
          if (!link.tooLong) return;
          // Copy first: the browser refuses once the email program is in front.
          e.preventDefault();
          if (!await copy(body)) return;
          window.open(link.href, '_blank', 'noopener,noreferrer');
          showToast('This email is too long to open filled in. The text is copied, so paste it into the email.', 'info');
        }}
        className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl bg-pink-600 hover:bg-pink-700 text-white transition-colors"
      >
        <Mail size={13} /> Open in email
      </a>
    </div>
  );
};

export default EmailButtons;
