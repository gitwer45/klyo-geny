import { Fragment, useCallback, useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Laptop, MessageSquare } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { apiFetch, ApiError } from '../../api/client';
import { formatQuotaBytes } from '../../shared/genyRules';
import type { CodeLookupResult, DecryptedTokenRecord, KlyoRealtimeEvent } from '../../shared/types';
import { formatUnixDate, formatXaf } from '../common/StatusBadge';
import { ClientTicketShare } from '../common/ClientTicketShare';
import { CodeDevicesPanel } from '../common/CodeDevicesPanel';
import { EmptyState, PageBanner, TableSkeleton } from '../common/SurfacePrimitives';

export function ResellerTokensView({
  lastRealtimeEvent,
}: {
  lastRealtimeEvent?: KlyoRealtimeEvent | null;
}) {
  const [tokens, setTokens] = useState<DecryptedTokenRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [copiedRef, setCopiedRef] = useState<string | null>(null);
  const [expandedShareRef, setExpandedShareRef] = useState<string | null>(null);
  const [expandedLookupRef, setExpandedLookupRef] = useState<string | null>(null);
  const [lookupByRef, setLookupByRef] = useState<Record<string, CodeLookupResult>>({});
  const [lookupLoadingRef, setLookupLoadingRef] = useState<string | null>(null);
  const [lookupErrorByRef, setLookupErrorByRef] = useState<Record<string, string>>({});

  const loadTokens = useCallback((silent = false) => {
    if (!silent) setLoading(true);
    apiFetch<{ tokens: DecryptedTokenRecord[] }>('/api/reseller/tokens')
      .then((res) => setTokens(res.tokens))
      .finally(() => {
        if (!silent) setLoading(false);
      });
  }, []);

  useEffect(() => {
    loadTokens(false);
  }, [loadTokens]);

  useEffect(() => {
    if (lastRealtimeEvent?.type === 'order.updated') {
      loadTokens(true);
    }
  }, [lastRealtimeEvent, loadTokens]);

  function handleCopy(orderRef: string, code: string) {
    navigator.clipboard.writeText(code);
    setCopiedRef(orderRef);
    setTimeout(() => setCopiedRef(null), 2000);
  }

  async function handleInspectCode(orderRef: string, code: string) {
    if (expandedLookupRef === orderRef) {
      setExpandedLookupRef(null);
      return;
    }
    setExpandedLookupRef(orderRef);
    setLookupLoadingRef(orderRef);
    setLookupErrorByRef((prev) => {
      const next = { ...prev };
      delete next[orderRef];
      return next;
    });
    try {
      const res = await apiFetch<CodeLookupResult>('/api/reseller/codes/lookup', {
        method: 'POST',
        body: { code },
      });
      setLookupByRef((prev) => ({ ...prev, [orderRef]: res }));
    } catch (err) {
      setLookupErrorByRef((prev) => ({
        ...prev,
        [orderRef]: err instanceof ApiError ? err.message : 'Vérification impossible.',
      }));
    } finally {
      setLookupLoadingRef(null);
    }
  }

  function renderLookupBox(orderRef: string) {
    if (lookupLoadingRef === orderRef) {
      return <p className="text-xs text-slate-500 dark:text-slate-400">Interrogation du code et des appareils…</p>;
    }
    if (lookupErrorByRef[orderRef]) {
      return <p className="text-xs text-rose-700 dark:text-rose-400">{lookupErrorByRef[orderRef]}</p>;
    }
    const res = lookupByRef[orderRef];
    if (!res) return null;
    return (
      <div className="border-t border-slate-200/80 dark:border-slate-800 pt-3 text-xs text-slate-700 dark:text-slate-300 space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold text-[#0B1F3A] dark:text-white">
            {res.balance.plan_name} · {res.balance.status}
          </p>
          <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            Restant : {formatQuotaBytes(res.balance.remaining_bytes)} · Expire : {formatUnixDate(res.balance.expires_at)}
          </span>
        </div>
        <CodeDevicesPanel
          devicesOnline={res.balance.devices_online}
          deviceLimit={res.balance.device_limit}
          devices={res.balance.devices}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5 klyo-view-enter">
      <PageBanner
        icon={KeyRound}
        title="Mes tokens VPN"
        subtitle="Codes sauvegardés et chiffrés automatiquement après chaque commande confirmée."
        action={
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {tokens.length} code(s)
          </span>
        }
      />

      <div className="klyo-panel overflow-hidden">
        {loading ? (
          <TableSkeleton rows={5} />
        ) : tokens.length === 0 ? (
          <EmptyState
            icon={KeyRound}
            title="Aucun token disponible"
            description="Les codes apparaissent ici dès la confirmation d’une commande."
          />
        ) : (
          <>
            {/* Mobile Token Cards */}
            <div className="sm:hidden divide-y divide-slate-100 dark:divide-slate-800/80">
              {tokens.map((tok) => {
                const shareOpen = expandedShareRef === tok.order_ref;
                const lookupOpen = expandedLookupRef === tok.order_ref;
                return (
                  <div key={tok.order_ref} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono text-sm font-semibold text-[#0B1F3A] dark:text-white break-all">
                          {tok.code}
                        </p>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                          {tok.plan_name} · {tok.code_kind === 'topup' ? 'Recharge' : 'Nouveau'}
                        </p>
                      </div>
                      <span className="font-mono text-xs font-semibold text-[#0B1F3A] dark:text-white tabular-nums shrink-0">
                        {formatXaf(tok.customer_price_sent_to_geny)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      <span>{tok.order_ref}</span>
                      <span className="tabular-nums">{formatUnixDate(tok.retrieved_at)}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleCopy(tok.order_ref, tok.code)}
                        aria-label={`Copier le code ${tok.order_ref}`}
                        className="inline-flex items-center gap-1 min-h-[36px] px-3 py-1.5 text-xs font-semibold text-[#0B1F3A] dark:text-blue-300 bg-[#EFF4FF] dark:bg-blue-500/15 hover:bg-blue-100 dark:hover:bg-blue-500/25 rounded-lg whitespace-nowrap transition-colors"
                      >
                        {copiedRef === tok.order_ref ? (
                          <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copiedRef === tok.order_ref ? 'Copié' : 'Copier'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleInspectCode(tok.order_ref, tok.code)}
                        aria-expanded={lookupOpen}
                        className="klyo-btn-secondary !min-h-[36px]"
                      >
                        <Laptop className="w-3.5 h-3.5" aria-hidden="true" />
                        Appareils
                      </button>
                      <button
                        type="button"
                        onClick={() => setExpandedShareRef(shareOpen ? null : tok.order_ref)}
                        aria-expanded={shareOpen}
                        className="inline-flex items-center gap-1 min-h-[36px] px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 rounded-lg whitespace-nowrap transition-colors"
                      >
                        <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                        WhatsApp
                      </button>
                    </div>
                    <AnimatePresence initial={false}>
                      {lookupOpen && (
                        <motion.div
                          key="mob-lookup"
                          initial={{ opacity: 0, y: -4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -4 }}
                          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                        >
                          {renderLookupBox(tok.order_ref)}
                        </motion.div>
                      )}
                      {shareOpen && (
                        <motion.div
                          key="mob-share"
                          initial={{ opacity: 0, y: -4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -4 }}
                          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                        >
                          <ClientTicketShare
                            compact
                            planName={tok.plan_name}
                            code={tok.code}
                            codeKind={tok.code_kind}
                            orderRef={tok.order_ref}
                          />
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="klyo-table-head">
                    <th className="py-2.5 px-4">Code d’accès VPN</th>
                    <th className="py-2.5 px-4">Forfait</th>
                    <th className="py-2.5 px-4">Type</th>
                    <th className="py-2.5 px-4">Référence</th>
                    <th className="py-2.5 px-4 text-right">Montant</th>
                    <th className="py-2.5 px-4">Récupéré le</th>
                    <th className="py-2.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                  {tokens.map((tok) => {
                    const shareOpen = expandedShareRef === tok.order_ref;
                    const lookupOpen = expandedLookupRef === tok.order_ref;
                    return (
                      <Fragment key={tok.order_ref}>
                        <tr className="klyo-row-hover">
                          <td className="py-3.5 px-4 font-mono text-xs font-semibold text-[#0B1F3A] dark:text-white">
                            {tok.code}
                          </td>
                          <td className="py-3.5 px-4 text-slate-700 dark:text-slate-300">{tok.plan_name}</td>
                          <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-400">
                            {tok.code_kind === 'topup' ? 'Recharge' : 'Nouveau'}
                          </td>
                          <td className="py-3.5 px-4 font-mono text-xs text-slate-500 dark:text-slate-400">
                            {tok.order_ref}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono text-xs text-[#0B1F3A] dark:text-white tabular-nums">
                            {formatXaf(tok.customer_price_sent_to_geny)}
                          </td>
                          <td className="py-3.5 px-4 font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            {formatUnixDate(tok.retrieved_at)}
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleCopy(tok.order_ref, tok.code)}
                                aria-label={`Copier le code ${tok.order_ref}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#0B1F3A] dark:text-blue-300 bg-[#EFF4FF] dark:bg-blue-500/15 hover:bg-blue-100 dark:hover:bg-blue-500/25 rounded-lg whitespace-nowrap transition-colors"
                              >
                                {copiedRef === tok.order_ref ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                                {copiedRef === tok.order_ref ? 'Copié' : 'Copier'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleInspectCode(tok.order_ref, tok.code)}
                                aria-expanded={lookupOpen}
                                className="klyo-btn-secondary !min-h-[30px] !px-2.5"
                              >
                                <Laptop className="w-3.5 h-3.5" aria-hidden="true" />
                                Appareils
                              </button>
                              <button
                                type="button"
                                onClick={() => setExpandedShareRef(shareOpen ? null : tok.order_ref)}
                                aria-expanded={shareOpen}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 rounded-lg whitespace-nowrap transition-colors"
                              >
                                <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                                WhatsApp
                              </button>
                            </div>
                          </td>
                        </tr>
                        {lookupOpen && (
                          <tr className="bg-[#FAFBFD] dark:bg-[#152036]">
                            <td colSpan={7} className="px-4 py-3">
                              {renderLookupBox(tok.order_ref)}
                            </td>
                          </tr>
                        )}
                        {shareOpen && (
                          <tr className="bg-[#FAFBFD] dark:bg-[#152036]">
                            <td colSpan={7} className="px-4 py-4">
                              <ClientTicketShare
                                compact
                                planName={tok.plan_name}
                                code={tok.code}
                                codeKind={tok.code_kind}
                                orderRef={tok.order_ref}
                              />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
