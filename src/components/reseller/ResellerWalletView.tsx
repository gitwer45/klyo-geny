import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, Clock, Send, Wallet, XCircle } from 'lucide-react';
import { apiFetch, ApiError } from '../../api/client';
import type { GenyOperatorId, WalletLedgerEntry, WalletTopupRequestRecord } from '../../shared/types';
import { OperatorLabel, OperatorMark } from '../common/KlyoLogo';
import { formatUnixDate, formatXaf } from '../common/StatusBadge';
import { AlertBanner, EmptyState, MetricCard, PageBanner, RefreshButton, TableSkeleton } from '../common/SurfacePrimitives';

interface ResellerWalletResponse {
  wallet_balance_xaf: number;
  allow_wallet: boolean;
  requests: WalletTopupRequestRecord[];
  ledger: WalletLedgerEntry[];
  support_contact: string;
  support_name: string;
}

export function ResellerWalletView({
  onBalanceUpdated,
}: {
  onBalanceUpdated?: () => void;
}) {
  const [data, setData] = useState<ResellerWalletResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [amountXaf, setAmountXaf] = useState('10000');
  const [operator, setOperator] = useState<GenyOperatorId>('mtn');
  const [payerPhone, setPayerPhone] = useState('');
  const [transactionRef, setTransactionRef] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback((silent = false) => {
    if (!silent) setLoading(true);
    apiFetch<ResellerWalletResponse>('/api/reseller/wallet')
      .then((res) => {
        setData(res);
        setError(null);
      })
      .catch((err) => {
        if (!silent) setError(err instanceof ApiError ? err.message : 'Erreur de chargement du Wallet.');
      })
      .finally(() => {
        if (!silent) setLoading(false);
      });
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  async function handleSubmitTopup(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setSubmitting(true);
    try {
      await apiFetch('/api/reseller/wallet/topup-requests', {
        method: 'POST',
        body: {
          amount_xaf: Number(amountXaf),
          operator,
          payer_phone: payerPhone.trim(),
          transaction_ref: transactionRef.trim(),
          note: note.trim(),
        },
      });
      setTransactionRef('');
      setNote('');
      setFeedback('Demande de recharge envoyée. Votre administrateur va la valider en un clic.');
      load(true);
      onBalanceUpdated?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Envoi impossible.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6 klyo-view-enter">
      <PageBanner
        icon={Wallet}
        title="Mon Wallet KLYO"
        subtitle="Approvisionnez votre solde prépayé pour livrer des codes VPN en 1 seconde sans attente USSD."
        action={<RefreshButton onRefresh={() => load(true)} />}
      />

      {error && <AlertBanner tone="error">{error}</AlertBanner>}
      {feedback && <AlertBanner tone="success">{feedback}</AlertBanner>}

      {loading ? (
        <div className="space-y-4">
          <div className="h-32 klyo-panel animate-pulse" />
          <div className="h-64 klyo-panel animate-pulse" />
        </div>
      ) : data && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <MetricCard
              variant="hero"
              icon={Wallet}
              label="Solde Wallet disponible"
              value={formatXaf(data.wallet_balance_xaf)}
              footnote={data.allow_wallet ? 'Mode Wallet activé sur vos achats' : 'Activé dès la première recharge validée'}
            />
            <MetricCard
              icon={Clock}
              label="Demandes en attente"
              value={data.requests.filter((r) => r.status === 'pending').length}
              footnote="En attente de validation admin"
            />
            <MetricCard
              icon={CheckCircle2}
              label="Mouvements enregistrés"
              value={data.ledger.length}
              footnote="Recharges, achats et remboursements"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form onSubmit={handleSubmitTopup} className="lg:col-span-5 klyo-panel p-5 sm:p-6 space-y-4">
              <div className="border-b border-slate-100 dark:border-slate-800/80 pb-3.5">
                <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
                  Demander une recharge Wallet
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Effectuez votre dépôt Mobile Money auprès de <strong>{data.support_name}</strong>
                  {data.support_contact ? ` (${data.support_contact})` : ''}, puis renseignez la référence ci-dessous.
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {[5000, 10000, 25000].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAmountXaf(String(preset))}
                    className={`py-2 px-2.5 rounded-xl border text-xs font-mono font-semibold transition-colors ${
                      Number(amountXaf) === preset
                        ? 'border-[#0B1F3A] dark:border-blue-500 bg-[#EFF4FF] dark:bg-blue-950/40 text-[#0B1F3A] dark:text-white'
                        : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-400'
                    }`}
                  >
                    {new Intl.NumberFormat('fr-FR').format(preset)} F
                  </button>
                ))}
              </div>

              <div>
                <label htmlFor="rw-amount" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Montant déposé (FCFA)
                </label>
                <input
                  id="rw-amount"
                  type="number"
                  min={500}
                  max={5000000}
                  required
                  value={amountXaf}
                  onChange={(e) => setAmountXaf(e.target.value)}
                  className="klyo-input font-mono"
                />
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Opérateur utilisé
                </span>
                <div className="grid grid-cols-2 gap-2.5">
                  {(['mtn', 'orange'] as GenyOperatorId[]).map((op) => {
                    const active = operator === op;
                    return (
                      <button
                        key={op}
                        type="button"
                        onClick={() => setOperator(op)}
                        className={`min-h-[42px] px-3 py-2 rounded-xl border flex items-center gap-2 text-xs font-semibold transition-all ${
                          active
                            ? 'border-[#0B1F3A] dark:border-blue-500 bg-[#F5F8FF] dark:bg-blue-950/40 text-[#0B1F3A] dark:text-white'
                            : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <OperatorMark operator={op} size="sm" />
                        <span>{op === 'mtn' ? 'MTN MoMo' : 'Orange Money'}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label htmlFor="rw-phone" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Votre numéro Mobile Money
                </label>
                <input
                  id="rw-phone"
                  type="text"
                  required
                  value={payerPhone}
                  onChange={(e) => setPayerPhone(e.target.value)}
                  placeholder="670000001"
                  className="klyo-input font-mono"
                />
              </div>

              <div>
                <label htmlFor="rw-txref" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  ID / Référence transaction SMS
                </label>
                <input
                  id="rw-txref"
                  type="text"
                  required
                  minLength={3}
                  value={transactionRef}
                  onChange={(e) => setTransactionRef(e.target.value)}
                  placeholder="Ex. MP261203.1415.A0912"
                  className="klyo-input font-mono"
                />
              </div>

              <div>
                <label htmlFor="rw-note" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Note (optionnel)
                </label>
                <input
                  id="rw-note"
                  type="text"
                  maxLength={200}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Précision utile pour l’administrateur"
                  className="klyo-input"
                />
              </div>

              <button type="submit" disabled={submitting} className="klyo-btn-primary w-full">
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                {submitting ? 'Envoi…' : 'Soumettre la demande de recharge'}
              </button>
            </form>

            <div className="lg:col-span-7 space-y-6">
              <section className="klyo-panel overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800">
                  <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
                    Mes demandes de recharge
                  </h2>
                </div>
                {data.requests.length === 0 ? (
                  <EmptyState
                    icon={Wallet}
                    title="Aucune demande de recharge"
                    description="Vos demandes apparaîtront ici avec leur statut de validation."
                  />
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {data.requests.map((reqItem) => (
                      <div key={reqItem.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold text-[#0B1F3A] dark:text-white">
                              {reqItem.request_ref}
                            </span>
                            <OperatorLabel operator={reqItem.operator} />
                          </div>
                          <p className="text-slate-500 dark:text-slate-400">
                            Réf. <span className="font-mono">{reqItem.transaction_ref}</span> · {reqItem.payer_phone} ·{' '}
                            {formatUnixDate(reqItem.created_at)}
                          </p>
                          {reqItem.review_note && (
                            <p className="text-[11px] text-slate-600 dark:text-slate-300">Note : {reqItem.review_note}</p>
                          )}
                        </div>
                        <div className="text-right space-y-1 shrink-0">
                          <p className="font-mono text-sm font-bold text-[#0B1F3A] dark:text-white tabular-nums">
                            +{formatXaf(reqItem.amount_xaf)}
                          </p>
                          {reqItem.status === 'approved' ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Validée
                            </span>
                          ) : reqItem.status === 'rejected' ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-rose-700 dark:text-rose-400">
                              <XCircle className="w-3.5 h-3.5" /> Refusée
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400">
                              <Clock className="w-3.5 h-3.5" /> En attente
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="klyo-panel overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800">
                  <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
                    Grand livre Wallet
                  </h2>
                </div>
                {loading ? (
                  <TableSkeleton rows={4} />
                ) : data.ledger.length === 0 ? (
                  <EmptyState title="Aucun mouvement Wallet" description="Vos crédits et débits instantanés apparaîtront ici." />
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {data.ledger.map((entry) => {
                      const positive = entry.amount_xaf >= 0;
                      return (
                        <div key={entry.id} className="px-5 py-3.5 flex items-center justify-between gap-3 text-xs">
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                                positive
                                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {positive ? <ArrowDownLeft className="w-3.5 h-3.5" /> : <ArrowUpRight className="w-3.5 h-3.5" />}
                            </span>
                            <div className="min-w-0">
                              <p className="font-semibold text-[#0B1F3A] dark:text-white truncate">{entry.note || entry.ref}</p>
                              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                {entry.ref} · {formatUnixDate(entry.created_at)}
                              </p>
                            </div>
                          </div>
                          <div className="text-right shrink-0 tabular-nums">
                            <p
                              className={`font-mono font-bold ${
                                positive ? 'text-emerald-700 dark:text-emerald-400' : 'text-[#0B1F3A] dark:text-white'
                              }`}
                            >
                              {positive ? '+' : ''}
                              {formatXaf(entry.amount_xaf)}
                            </p>
                            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              Solde : {formatXaf(entry.balance_after_xaf)}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
