import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, Clock, PlusCircle, Wallet, XCircle } from 'lucide-react';
import { apiFetch, ApiError } from '../../api/client';
import type { WalletLedgerEntry, WalletTopupRequestRecord } from '../../shared/types';
import { OperatorLabel } from '../common/KlyoLogo';
import { formatUnixDate, formatXaf } from '../common/StatusBadge';
import { AlertBanner, EmptyState, PageBanner, RefreshButton, TableSkeleton } from '../common/SurfacePrimitives';

interface AdminWalletLedger extends WalletLedgerEntry {
  reseller_name?: string;
  reseller_code?: string;
}

interface ResellerBalanceItem {
  reseller_id: number;
  name: string;
  email: string;
  reseller_code: string;
  wallet_balance_xaf: number;
}

interface AdminWalletResponse {
  requests: WalletTopupRequestRecord[];
  ledger: AdminWalletLedger[];
  balances: ResellerBalanceItem[];
}

export function AdminWalletView() {
  const [data, setData] = useState<AdminWalletResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [processingId, setProcessingId] = useState<number | null>(null);

  const [creditResellerId, setCreditResellerId] = useState('');
  const [creditAmount, setCreditAmount] = useState('10000');
  const [creditNote, setCreditNote] = useState('');
  const [crediting, setCrediting] = useState(false);

  const load = useCallback((silent = false) => {
    if (!silent) setLoading(true);
    apiFetch<AdminWalletResponse>('/api/admin/wallet/requests')
      .then((res) => {
        setData(res);
        setCreditResellerId((prev) => prev || (res.balances[0] ? String(res.balances[0].reseller_id) : ''));
        setError(null);
      })
      .catch((err) => {
        if (!silent) setError(err instanceof ApiError ? err.message : 'Erreur de chargement.');
      })
      .finally(() => {
        if (!silent) setLoading(false);
      });
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  async function handleApprove(item: WalletTopupRequestRecord) {
    setError(null);
    setFeedback(null);
    setProcessingId(item.id);
    try {
      await apiFetch(`/api/admin/wallet/requests/${item.id}/approve`, { method: 'POST', body: {} });
      setFeedback(`Recharge ${item.request_ref} validée (+${formatXaf(item.amount_xaf)} crédités à ${item.reseller_name}).`);
      load(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Validation impossible.');
    } finally {
      setProcessingId(null);
    }
  }

  async function handleReject(item: WalletTopupRequestRecord) {
    setError(null);
    setFeedback(null);
    setProcessingId(item.id);
    try {
      await apiFetch(`/api/admin/wallet/requests/${item.id}/reject`, {
        method: 'POST',
        body: { review_note: 'Référence Mobile Money non retrouvée' },
      });
      setFeedback(`Demande ${item.request_ref} refusée.`);
      load(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Refus impossible.');
    } finally {
      setProcessingId(null);
    }
  }

  async function handleDirectCredit(e: FormEvent) {
    e.preventDefault();
    if (!creditResellerId) return;
    setError(null);
    setFeedback(null);
    setCrediting(true);
    try {
      const res = await apiFetch<{ ok: boolean; balance_after_xaf: number }>(
        `/api/admin/resellers/${creditResellerId}/wallet-credit`,
        {
          method: 'POST',
          body: {
            amount_xaf: Number(creditAmount),
            note: creditNote.trim(),
          },
        }
      );
      setCreditNote('');
      setFeedback(`Wallet revendeur mis à jour. Nouveau solde : ${formatXaf(res.balance_after_xaf)}.`);
      load(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Opération impossible.');
    } finally {
      setCrediting(false);
    }
  }

  const pendingRequests = data?.requests.filter((r) => r.status === 'pending') || [];
  const pastRequests = data?.requests.filter((r) => r.status !== 'pending') || [];

  return (
    <div className="space-y-6 klyo-view-enter">
      <PageBanner
        icon={Wallet}
        title="Wallets & Recharges Revendeurs"
        subtitle="Validez les dépôts Mobile Money des revendeurs en un clic ou créditez directement leurs soldes prépayés."
        action={<RefreshButton onRefresh={() => load(true)} />}
      />

      {error && <AlertBanner tone="error">{error}</AlertBanner>}
      {feedback && <AlertBanner tone="success">{feedback}</AlertBanner>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 space-y-6">
          <form onSubmit={handleDirectCredit} className="klyo-panel p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white border-b border-slate-100 dark:border-slate-800/80 pb-3.5">
              Crédit direct revendeur
            </h2>
            <div>
              <label htmlFor="aw-reseller" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Revendeur
              </label>
              <select
                id="aw-reseller"
                required
                value={creditResellerId}
                onChange={(e) => setCreditResellerId(e.target.value)}
                className="klyo-input"
              >
                {data?.balances.map((b) => (
                  <option key={b.reseller_id} value={String(b.reseller_id)}>
                    {b.name} ({b.reseller_code}) — {formatXaf(b.wallet_balance_xaf)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="aw-amount" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Montant à créditer (FCFA)
              </label>
              <input
                id="aw-amount"
                type="number"
                required
                value={creditAmount}
                onChange={(e) => setCreditAmount(e.target.value)}
                className="klyo-input font-mono"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Active automatiquement le mode Wallet pour le revendeur crédité.
              </p>
            </div>
            <div>
              <label htmlFor="aw-note" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Motif (optionnel)
              </label>
              <input
                id="aw-note"
                type="text"
                maxLength={200}
                value={creditNote}
                onChange={(e) => setCreditNote(e.target.value)}
                placeholder="Ex. Dépôt espèces ou MoMo direct"
                className="klyo-input"
              />
            </div>
            <button type="submit" disabled={crediting || !creditResellerId} className="klyo-btn-primary w-full">
              <PlusCircle className="w-3.5 h-3.5" aria-hidden="true" />
              {crediting ? 'Crédit en cours…' : 'Créditer le Wallet'}
            </button>
          </form>

          <section className="klyo-panel overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800">
              <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
                Soldes Wallet actuels
              </h2>
            </div>
            {loading ? (
              <TableSkeleton rows={4} />
            ) : !data || data.balances.length === 0 ? (
              <EmptyState title="Aucun revendeur" />
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {data.balances.map((b) => (
                  <div key={b.reseller_id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#0B1F3A] dark:text-white truncate">{b.name}</p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        {b.reseller_code} · {b.email}
                      </p>
                    </div>
                    <span className="font-mono font-bold text-[#0B1F3A] dark:text-white tabular-nums shrink-0">
                      {formatXaf(b.wallet_balance_xaf)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="lg:col-span-7 space-y-6">
          <section className="klyo-panel overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
                Demandes en attente ({pendingRequests.length})
              </h2>
            </div>
            {loading ? (
              <TableSkeleton rows={3} />
            ) : pendingRequests.length === 0 ? (
              <EmptyState
                icon={CheckCircle2}
                title="Aucune demande en attente"
                description="Toutes les demandes de recharge Wallet ont été traitées."
              />
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {pendingRequests.map((reqItem) => (
                  <div key={reqItem.id} className="p-4 sm:p-5 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-sm text-[#0B1F3A] dark:text-white">
                            {reqItem.reseller_name || `Revendeur #${reqItem.reseller_id}`}
                          </span>
                          <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                            {reqItem.reseller_code}
                          </span>
                          <OperatorLabel operator={reqItem.operator} />
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          Réf. Mobile Money : <strong className="font-mono">{reqItem.transaction_ref}</strong> · Tél :{' '}
                          <span className="font-mono">{reqItem.payer_phone}</span>
                        </p>
                        {reqItem.note && (
                          <p className="text-xs text-slate-500 dark:text-slate-400">Note : {reqItem.note}</p>
                        )}
                        <p className="text-[11px] font-mono text-slate-400 dark:text-slate-500">
                          {reqItem.request_ref} · {formatUnixDate(reqItem.created_at)}
                        </p>
                      </div>
                      <span className="font-mono text-base font-bold text-[#0B1F3A] dark:text-white tabular-nums shrink-0">
                        +{formatXaf(reqItem.amount_xaf)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        disabled={processingId === reqItem.id}
                        onClick={() => handleReject(reqItem)}
                        className="klyo-btn-secondary !min-h-[36px] !text-rose-700 dark:!text-rose-300"
                      >
                        <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        Refuser
                      </button>
                      <button
                        type="button"
                        disabled={processingId === reqItem.id}
                        onClick={() => handleApprove(reqItem)}
                        className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-xl text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 transition-colors"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        {processingId === reqItem.id ? 'Validation…' : 'Valider et créditer'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {pastRequests.length > 0 && (
            <section className="klyo-panel overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800">
                <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
                  Historique des demandes traitées
                </h2>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {pastRequests.slice(0, 15).map((item) => (
                  <div key={item.id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#0B1F3A] dark:text-white truncate">
                        {item.reseller_name} · {formatXaf(item.amount_xaf)}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {item.transaction_ref} · {formatUnixDate(item.reviewed_at || item.created_at)}
                      </p>
                    </div>
                    {item.status === 'approved' ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Validée
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-semibold text-rose-700 dark:text-rose-400 shrink-0">
                        <Clock className="w-3.5 h-3.5" /> Refusée
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="klyo-panel overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800">
              <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
                Journal des mouvements Wallet
              </h2>
            </div>
            {!data || data.ledger.length === 0 ? (
              <EmptyState title="Aucun mouvement enregistré" />
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {data.ledger.slice(0, 25).map((entry) => {
                  const positive = entry.amount_xaf >= 0;
                  return (
                    <div key={entry.id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2.5 min-w-0">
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
                          <p className="font-semibold text-[#0B1F3A] dark:text-white truncate">
                            {entry.reseller_name || `#${entry.reseller_id}`} · {entry.note || entry.ref}
                          </p>
                          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            {entry.ref} · {formatUnixDate(entry.created_at)}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <p className={`font-mono font-bold ${positive ? 'text-emerald-700 dark:text-emerald-400' : 'text-[#0B1F3A] dark:text-white'}`}>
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
    </div>
  );
}
