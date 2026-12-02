import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { buildClientTicketMessage, buildWhatsAppShareUrl } from '../../shared/genyRules';

interface ClientTicketShareProps {
  planName: string;
  code: string;
  codeKind?: 'new' | 'topup' | null;
  orderRef?: string | null;
  defaultCustomerName?: string | null;
  defaultClientPhone?: string | null;
  quotaLabel?: string | null;
  durationLabel?: string | null;
  compact?: boolean;
}

export function ClientTicketShare({
  planName,
  code,
  codeKind,
  orderRef,
  defaultCustomerName,
  defaultClientPhone,
  quotaLabel,
  durationLabel,
  compact = false,
}: ClientTicketShareProps) {
  const [clientPhone, setClientPhone] = useState(defaultClientPhone || '');
  const [message, setMessage] = useState(() =>
    buildClientTicketMessage({
      planName,
      code,
      codeKind,
      customerName: defaultCustomerName,
      orderRef,
      quotaLabel,
      durationLabel,
    })
  );
  const [copiedMsg, setCopiedMsg] = useState(false);

  useEffect(() => {
    setClientPhone(defaultClientPhone || '');
  }, [defaultClientPhone, code]);

  useEffect(() => {
    setMessage(
      buildClientTicketMessage({
        planName,
        code,
        codeKind,
        customerName: defaultCustomerName,
        orderRef,
        quotaLabel,
        durationLabel,
      })
    );
  }, [planName, code, codeKind, orderRef, defaultCustomerName, quotaLabel, durationLabel]);

  function handleCopyMessage() {
    navigator.clipboard.writeText(message);
    setCopiedMsg(true);
    setTimeout(() => setCopiedMsg(false), 2000);
  }

  const waUrl = buildWhatsAppShareUrl(message, clientPhone);

  return (
    <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-[#0B1F3A] dark:text-white">Ticket client WhatsApp</p>
        <span className="text-[11px] text-slate-500 dark:text-slate-400">Modifiable</span>
      </div>

      <div>
        <label
          htmlFor={`wa-phone-${orderRef || code}`}
          className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
        >
          Numéro WhatsApp (optionnel)
        </label>
        <input
          id={`wa-phone-${orderRef || code}`}
          type="text"
          value={clientPhone}
          onChange={(e) => setClientPhone(e.target.value)}
          placeholder="677001122"
          className="klyo-input !min-h-[38px] !py-1.5 !text-xs font-mono"
        />
      </div>

      <div>
        <label
          htmlFor={`wa-msg-${orderRef || code}`}
          className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
        >
          Contenu du message
        </label>
        <textarea
          id={`wa-msg-${orderRef || code}`}
          rows={compact ? 4 : 5}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          className="klyo-input !min-h-0 !py-2 !text-xs leading-relaxed"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={handleCopyMessage} className="klyo-btn-secondary">
          {copiedMsg ? (
            <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
          ) : (
            <Copy className="w-3.5 h-3.5" />
          )}
          {copiedMsg ? 'Message copié' : 'Copier'}
        </button>

        <a
          href={waUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 rounded-xl whitespace-nowrap shrink-0 transition-colors"
        >
          Envoyer sur WhatsApp
          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
        </a>
      </div>
    </div>
  );
}
