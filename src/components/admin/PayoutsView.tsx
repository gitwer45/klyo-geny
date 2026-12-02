import { useEffect, useState, type FormEvent } from 'react';
import { Banknote, ShieldAlert } from 'lucide-react';
import { motion } from 'motion/react';
import { apiFetch, ApiError } from '../../api/client';
import type { GenyOperatorId, KlyoRealtimeEvent, PayoutSummary } from '../../shared/types';
import { formatUnixDate, formatXaf } from '../common/StatusBadge';
import { QuotaProgressMeter } from '../common/FintechCharts';
import { OperatorLabel, OperatorMark } from '../common/KlyoLogo';
import { detectOperatorFromPhone, normalizeCameroonPhone } from '../../shared/genyRules';
import { AlertBanner, EmptyState, MetricCard, PageBanner, RefreshButton } from '../common/SurfacePrimitives';

export function PayoutsView({ lastRealtimeEvent }: { lastRealtimeEvent?: KlyoRealtimeEvent | null }) {
  const [summary, setSummary] = useState<PayoutSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [phone, setPhone] = useState('');
  const [operator, setOperator] = useState<GenyOperatorId>('mtn');
  const [amount, setAmount] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Settings panel state
  const [dailyCap, setDailyCap] = useState('500000');
  const [perPhoneCap, setPerPhoneCap] = useState('250000');
  const [cooldownSec, setCooldownSec] = useState('120');
  const [minAmount, setMinAmount] = useState('500');
  const [savingSettings, setSavingSettings] = useState(false);

  async function load(silent = false) {
    if (!silent) setLoading(true);
    try {
      const res = await apiFetch<PayoutSummary>('/api/payouts');
      setSummary(res);
      setDailyCap(String(res.daily_cap_xaf));
      setPerPhoneCap(String(res.per_phone_cap_xaf));
      setCooldownSec(String(res.cooldown_sec));
      setMinAmount(String(res.min_amount_xaf));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erreur de chargement des retraits.');
    } finally {
      if (!silent) setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (lastRealtimeEvent?.type === 'payout.updated') {
      load(true);
    }
  }, [lastRealtimeEvent]);

  useEffect(() => {
    const norm = normalizeCameroonPhone(phone);
    if (norm.valid) {
      const detected = detectOperatorFromPhone(norm.local9);
      if (detected) setOperator(detected);
    }
  }, [phone]);

  async function handleRequestPayout(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setSubmitting(true);
    try {
      await apiFetch('/api/payouts', {
        method: 'POST',
        body: {
          phone: phone.trim(),
          operator,
          amount_xaf: Number(amount),
        },
      });
      setAmount('');
      setFeedback('Demande de retrait Mobile Money exécutée.');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Retrait refusé.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    setError(null);
    setFeedback(null);
    try {
      await apiFetch('/api/payouts/settings', {
        method: 'PUT',
        body: {
          daily_cap_xaf: Number(dailyCap),
          per_phone_cap_xaf: Number(perPhoneCap),
          cooldown_sec: Number(cooldownSec),
          min_amount_xaf: Number(minAmount),
        },
      });
      setFeedback('Plafonds de sécurité des retraits enregistrés.');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Sauvegarde impossible.');
    } finally {
      setSavingSettings(false);
    }
  }

  if (loading || !summary) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-[124px] klyo-panel animate-pulse" />
          ))}
        </div>
        <div className="h-72 klyo-panel animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6 klyo-view-enter">
      <PageBanner
        icon={Banknote}
        title="Retraits Mobile Money 24h/24"
        subtitle="Transférez votre solde disponible vers MTN MoMo ou Orange Money et configurez vos plafonds."
      />

      {feedback && <AlertBanner tone="success">{feedback}</AlertBanner>}
      {error && <AlertBanner tone="error">{error}</AlertBanner>}

      {/* Liquidity & Daily Quota Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        >
          <MetricCard
            variant="hero"
            icon={Banknote}
            label="Liquidité disponible 24h/24"
            value={formatXaf(summary.available_balance_xaf)}
            footnote={
              summary.source_scope === 'distributor_balance'
                ? 'Solde net distributeur'
                : 'Solde earnings partenaire'
            }
          />
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.045, ease: [0.16, 1, 0.3, 1] }}
          className="klyo-panel p-5 flex flex-col justify-between min-h-[124px]"
        >
          <QuotaProgressMeter
            label="Plafond journalier utilisé"
            used={summary.daily_used_xaf}
            cap={summary.daily_cap_xaf}
            unit="FCFA"
          />
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 tabular-nums">
            Plafond par numéro : {formatXaf(summary.per_phone_cap_xaf)} / jour
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.09, ease: [0.16, 1, 0.3, 1] }}
        >
          <MetricCard
            icon={ShieldAlert}
            label="Garde-fous anti-spam"
            value={`Min. ${formatXaf(summary.min_amount_xaf)}`}
            footnote={`Délai ${summary.cooldown_sec}s · Dernier : ${
              summary.last_payout_at ? formatUnixDate(summary.last_payout_at) : 'Aucun'
            }`}
          />
        </motion.div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 space-y-6">
          <form onSubmit={handleRequestPayout} className="klyo-panel p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800/80 pb-3.5">
              <Banknote className="w-4 h-4 text-[#1D4ED8] dark:text-blue-400" aria-hidden="true" />
              <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
                Initier un retrait 24h/24
              </h2>
            </div>

            <div>
              <label htmlFor="pay-phone" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Numéro bénéficiaire
              </label>
              <input
                id="pay-phone"
                type="text"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="67XXXXXXX ou 69XXXXXXX"
                className="klyo-input font-mono"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {(['mtn', 'orange'] as GenyOperatorId[]).map((op) => {
                const active = operator === op;
                return (
                  <button
                    key={op}
                    type="button"
                    onClick={() => setOperator(op)}
                    className={`min-h-[42px] py-2 px-3 rounded-[10px] border flex items-center gap-2.5 text-xs font-semibold transition-colors ${
                      active
                        ? op === 'mtn'
                          ? 'border-[#CA8A04] bg-[#FEFCE8]/70 text-[#0B1F3A] dark:border-yellow-500/80 dark:bg-yellow-950/35 dark:text-yellow-100'
                          : 'border-[#EA580C] bg-[#FFF7ED]/70 text-[#0B1F3A] dark:border-orange-500/80 dark:bg-orange-950/35 dark:text-orange-100'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#0B1221] dark:text-slate-300 dark:hover:bg-[#152036]'
                    }`}
                  >
                    <OperatorMark operator={op} size="sm" />
                    {op === 'mtn' ? 'MTN MoMo' : 'Orange Money'}
                  </button>
                );
              })}
            </div>

            <div>
              <label htmlFor="pay-amount" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Montant à retirer (FCFA)
              </label>
              <input
                id="pay-amount"
                type="number"
                required
                min={summary.min_amount_xaf}
                max={Math.max(summary.min_amount_xaf, summary.available_balance_xaf)}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder={`Min. ${summary.min_amount_xaf}`}
                className="klyo-input font-mono"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || !summary.payouts_enabled || summary.available_balance_xaf < summary.min_amount_xaf}
              className="klyo-btn-primary w-full"
            >
              {submitting ? 'Exécution du retrait…' : 'Transférer vers Mobile Money'}
            </button>
          </form>

          <form onSubmit={handleSaveSettings} className="klyo-panel p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800/80 pb-3.5">
              <ShieldAlert className="w-4 h-4 text-[#1D4ED8] dark:text-blue-400" aria-hidden="true" />
              <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
                Plafonds &amp; sécurité
              </h2>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="set-dcap" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Plafond / jour (FCFA)
                </label>
                <input
                  id="set-dcap"
                  type="number"
                  min={5000}
                  value={dailyCap}
                  onChange={(e) => setDailyCap(e.target.value)}
                  className="klyo-input !min-h-[38px] !py-1.5 !text-xs font-mono"
                />
              </div>
              <div>
                <label htmlFor="set-pcap" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Plafond / numéro (FCFA)
                </label>
                <input
                  id="set-pcap"
                  type="number"
                  min={5000}
                  value={perPhoneCap}
                  onChange={(e) => setPerPhoneCap(e.target.value)}
                  className="klyo-input !min-h-[38px] !py-1.5 !text-xs font-mono"
                />
              </div>
              <div>
                <label htmlFor="set-cool" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Délai anti-spam (sec)
                </label>
                <input
                  id="set-cool"
                  type="number"
                  min={0}
                  value={cooldownSec}
                  onChange={(e) => setCooldownSec(e.target.value)}
                  className="klyo-input !min-h-[38px] !py-1.5 !text-xs font-mono"
                />
              </div>
              <div>
                <label htmlFor="set-min" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Montant min. (FCFA)
                </label>
                <input
                  id="set-min"
                  type="number"
                  min={500}
                  value={minAmount}
                  onChange={(e) => setMinAmount(e.target.value)}
                  className="klyo-input !min-h-[38px] !py-1.5 !text-xs font-mono"
                />
              </div>
            </div>
            <button type="submit" disabled={savingSettings} className="klyo-btn-secondary">
              {savingSettings ? 'Sauvegarde…' : 'Enregistrer les plafonds'}
            </button>
          </form>
        </div>

        {/* Dedicated Payout History Journal */}
        <div className="lg:col-span-7 klyo-panel overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
              Journal des retraits ({summary.payouts.length})
            </h2>
            <RefreshButton variant="link" onRefresh={() => load(true)} />
          </div>

          {summary.payouts.length === 0 ? (
            <EmptyState
              icon={Banknote}
              title="Aucun retrait enregistré"
              description="Vos transferts Mobile Money apparaîtront ici dès le premier retrait."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="klyo-table-head">
                    <th className="py-2.5 px-4">Référence</th>
                    <th className="py-2.5 px-4">Bénéficiaire</th>
                    <th className="py-2.5 px-4 text-right">Montant</th>
                    <th className="py-2.5 px-4">Statut</th>
                    <th className="py-2.5 px-4 text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  {summary.payouts.map((p) => (
                    <tr key={p.id} className="klyo-row-hover">
                      <td className="py-3.5 px-4 font-mono text-[#0B1F3A] dark:text-white">
                        <div>{p.payout_ref}</div>
                        {p.owner_name && (
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 font-sans">
                            {p.owner_name}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <OperatorLabel operator={p.operator} />
                        <div className="font-mono text-slate-600 dark:text-slate-400 mt-0.5">{p.phone}</div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-semibold text-[#0B1F3A] dark:text-white tabular-nums">
                        {formatXaf(p.amount_xaf)}
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`font-semibold ${
                            p.status === 'succeeded'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : p.status === 'failed'
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {p.status === 'succeeded'
                            ? 'Payé'
                            : p.status === 'failed'
                            ? 'Échoué'
                            : 'En cours'}
                        </span>
                        {p.failure_message && (
                          <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-0.5 max-w-[180px]">
                            {p.failure_message}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {formatUnixDate(p.created_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
