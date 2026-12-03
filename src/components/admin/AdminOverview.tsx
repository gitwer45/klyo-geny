import { useCallback, useEffect, useState } from 'react';
import { Activity, Award, Coins, ShieldCheck, ShoppingCart, TrendingUp, Users } from 'lucide-react';
import { motion } from 'motion/react';
import { apiFetch, ApiError } from '../../api/client';
import type {
  AdminHealthAlert,
  GenyAccountSummary,
  GenySyncLogRecord,
  KlyoRealtimeEvent,
  ResilienceStatus,
  WebhookEventRecord,
} from '../../shared/types';
import { formatUnixDate, formatXaf } from '../common/StatusBadge';
import {
  OperatorSplitBar,
  QuotaProgressMeter,
  SevenDayActivityChart,
  type DailyActivityPoint,
} from '../common/FintechCharts';
import { AlertBanner, EmptyState, MetricCard } from '../common/SurfacePrimitives';

interface OverviewResponse {
  resellers: { active: number; suspended: number };
  summary: {
    total_orders: number;
    pending: number;
    succeeded: number;
    failed: number;
    expired: number;
    total_wholesale_xaf: number;
    total_customer_price_sent_xaf: number;
    total_geny_margin_xaf: number;
    total_tenant_margin_xaf?: number;
    total_declared_reseller_sales_xaf: number;
    total_estimated_reseller_margin_xaf: number;
    mtn_count: number;
    orange_count: number;
    today_revenue_xaf?: number;
    today_succeeded?: number;
    today_margin_xaf?: number;
  };
  daily_7d?: DailyActivityPoint[];
  health_alerts?: AdminHealthAlert[];
  top_resellers?: Array<{
    reseller_id: number;
    name: string;
    reseller_code: string;
    succeeded_orders: number;
    volume_xaf: number;
    tier_badge: 'Or' | 'Argent' | 'Bronze';
  }>;
  pending_wallet_requests?: number;
  geny_account: GenyAccountSummary | null;
  distributor_balance_xaf?: number;
  integration: {
    integration_mode: 'remote' | 'sandbox';
    base_url: string;
    key_prefix: string | null;
    livemode: boolean;
  };
  resilience?: ResilienceStatus;
  recent_webhook_events: WebhookEventRecord[];
  recent_sync_logs: GenySyncLogRecord[];
}

export function AdminOverview({
  lastRealtimeEvent,
}: {
  lastRealtimeEvent?: KlyoRealtimeEvent | null;
}) {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback((silent = false) => {
    if (!silent) setLoading(true);
    apiFetch<OverviewResponse>('/api/admin/overview')
      .then(setData)
      .catch((err) => {
        if (!silent) setError(err instanceof ApiError ? err.message : 'Erreur de chargement.');
      })
      .finally(() => {
        if (!silent) setLoading(false);
      });
  }, []);

  useEffect(() => {
    loadOverview(false);
  }, [loadOverview]);

  useEffect(() => {
    if (
      lastRealtimeEvent &&
      (lastRealtimeEvent.type === 'order.updated' ||
        lastRealtimeEvent.type === 'webhook.received' ||
        lastRealtimeEvent.type === 'catalog.synced' ||
        lastRealtimeEvent.type === 'payout.updated')
    ) {
      loadOverview(true);
    }
  }, [lastRealtimeEvent, loadOverview]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-[124px] klyo-panel animate-pulse" />
          ))}
        </div>
        <div className="h-72 klyo-panel animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return <AlertBanner tone="error">{error || 'Impossible de charger la vue d’ensemble.'}</AlertBanner>;
  }

  const {
    resellers,
    summary,
    daily_7d = [],
    health_alerts = [],
    top_resellers = [],
    geny_account,
    distributor_balance_xaf = 0,
    integration,
    resilience,
    recent_webhook_events,
    recent_sync_logs,
  } = data;

  const isDistributorView = !geny_account;
  const primaryBalance = geny_account ? geny_account.balances.earnings : distributor_balance_xaf;

  return (
    <div className="space-y-6 klyo-view-enter">
      {resilience && resilience.circuit_state !== 'closed' && (
        <AlertBanner tone="warning">
          <p className="font-semibold">
            Mode secours actif ({resilience.circuit_state === 'rate_limited' ? 'Limite 429' : 'Disjoncteur'})
          </p>
          <p className="mt-0.5">
            Catalogue servi depuis le cache disque ({resilience.catalog_cache_plans_count} forfaits). Reprise automatique dès rétablissement.
          </p>
        </AlertBanner>
      )}

      {health_alerts.length > 0 && (
        <div className="space-y-2.5">
          {health_alerts.map((alert) => (
            <AlertBanner key={alert.id} tone={alert.severity}>
              <p className="font-semibold">{alert.title}</p>
              <p className="mt-0.5">{alert.message}</p>
            </AlertBanner>
          ))}
        </div>
      )}

      {/* KPI Band */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        {[
          {
            key: 'balance',
            el: (
              <MetricCard
                variant="hero"
                icon={Coins}
                label={isDistributorView ? 'Solde distributeur' : 'Solde earnings Geny'}
                value={formatXaf(primaryBalance)}
                footnote={
                  isDistributorView
                    ? `Marges : ${formatXaf(summary.total_tenant_margin_xaf || 0)}`
                    : `Marges : ${formatXaf(summary.total_geny_margin_xaf)}`
                }
              />
            ),
          },
          {
            key: 'today',
            el: (
              <MetricCard
                icon={TrendingUp}
                label="Ventes aujourd’hui"
                value={formatXaf(summary.today_revenue_xaf || 0)}
                footnote={`${summary.today_succeeded || 0} réussie(s) · +${formatXaf(summary.today_margin_xaf || 0)}`}
              />
            ),
          },
          {
            key: 'volume',
            el: (
              <MetricCard
                icon={ShoppingCart}
                label="Volume encaissé"
                value={formatXaf(summary.total_customer_price_sent_xaf)}
                footnote={`${summary.succeeded} / ${summary.total_orders} cmd · ${summary.pending} attente`}
              />
            ),
          },
          {
            key: 'resellers',
            el: (
              <MetricCard
                icon={Users}
                label="Revendeurs actifs"
                value={resellers.active}
                footnote={`${resellers.suspended} suspendu(s) · ${summary.failed + summary.expired} échec(s)`}
              />
            ),
          },
        ].map((card, idx) => (
          <motion.div
            key={card.key}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, delay: idx * 0.04, ease: [0.16, 1, 0.3, 1] }}
          >
            {card.el}
          </motion.div>
        ))}
      </div>

      {/* 7-Day Activity Chart + Operator & Resilience Panel */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] gap-6 items-stretch">
        <section className="klyo-panel p-5 sm:p-6 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
                Activité des 7 derniers jours
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Volume encaissé et marge nette générée par jour
              </p>
            </div>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {integration.livemode ? 'Production' : 'Sandbox'}
            </span>
          </div>

          <SevenDayActivityChart days={daily_7d} />
        </section>

        <section className="klyo-panel p-5 sm:p-6 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white border-b border-slate-100 dark:border-slate-800/80 pb-3.5">
              Opérateurs &amp; résilience
            </h2>
            <OperatorSplitBar mtnCount={summary.mtn_count} orangeCount={summary.orange_count} compact />
            {geny_account && (
              <div className="border-t border-slate-100 dark:border-slate-800/80 pt-3.5">
                <QuotaProgressMeter
                  label="Commandes directes aujourd’hui"
                  used={geny_account.limits.direct_opened_today}
                  cap={geny_account.limits.direct_daily_cap}
                />
              </div>
            )}
            <div className="grid grid-cols-3 border border-slate-200/80 dark:border-slate-800 rounded-xl divide-x divide-slate-200/80 dark:divide-slate-800 bg-[#F8FAFC] dark:bg-[#152036] text-xs tabular-nums">
              <div className="px-3 py-2">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Réussies</span>
                <strong className="font-mono text-emerald-700 dark:text-emerald-400">{summary.succeeded}</strong>
              </div>
              <div className="px-3 py-2">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">En attente</span>
                <strong className="font-mono text-amber-700 dark:text-amber-400">{summary.pending}</strong>
              </div>
              <div className="px-3 py-2">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Échecs</span>
                <strong className="font-mono text-slate-700 dark:text-slate-300">{summary.failed + summary.expired}</strong>
              </div>
            </div>
          </div>

          {resilience && (
            <div className="border-t border-slate-100 dark:border-slate-800/80 pt-3 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#0B1F3A] dark:text-white">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                {resilience.db_engine === 'postgresql' ? 'PostgreSQL' : 'SQLite'} ·{' '}
                {resilience.catalog_cache_exists ? `${resilience.catalog_cache_plans_count} forfaits` : 'Cache vide'}
              </span>
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                {resilience.circuit_state === 'closed' ? 'API nominale' : resilience.circuit_state}
              </span>
            </div>
          )}
        </section>
      </div>

      {/* Financial Clarification */}
      <section className="klyo-panel p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800/80 pb-3.5">
          <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
            {isDistributorView
              ? 'Ventilation financière distributeur'
              : 'Comptabilité Geny vs déclaratif revendeurs'}
          </h2>
          <Activity className="w-4 h-4 text-slate-400 dark:text-slate-500" aria-hidden="true" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 sm:gap-0 sm:divide-x divide-slate-200/80 dark:divide-slate-800 text-sm">
          <div className="sm:pr-6 space-y-2.5">
            <p className="text-xs font-semibold text-[#0B1F3A] dark:text-white">
              {isDistributorView ? 'Espace distributeur' : 'Données certifiées Geny'}
            </p>
            <div className="flex justify-between text-xs">
              <span className="text-slate-500 dark:text-slate-400">Base fournisseur</span>
              <span className="font-mono text-[#0B1F3A] dark:text-slate-200 tabular-nums">
                {formatXaf(summary.total_wholesale_xaf)}
              </span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-slate-500 dark:text-slate-400">Facturé aux clients</span>
              <span className="font-mono text-[#0B1F3A] dark:text-slate-200 tabular-nums">
                {formatXaf(summary.total_customer_price_sent_xaf)}
              </span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-slate-500 dark:text-slate-400">
                {isDistributorView ? 'Solde net (retraits 24h/24)' : 'Earnings partenaire'}
              </span>
              <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {formatXaf(primaryBalance)}
              </span>
            </div>
          </div>

          <div className="sm:pl-6 space-y-2.5">
            <p className="text-xs font-semibold text-[#0B1F3A] dark:text-white">Déclaratif revendeurs</p>
            <div className="flex justify-between text-xs">
              <span className="text-slate-500 dark:text-slate-400">CA déclaré aux clients</span>
              <span className="font-mono text-[#0B1F3A] dark:text-slate-200 tabular-nums">
                {formatXaf(summary.total_declared_reseller_sales_xaf)}
              </span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-slate-500 dark:text-slate-400">Marge commerciale estimée</span>
              <span className="font-mono text-[#0B1F3A] dark:text-slate-200 tabular-nums">
                {formatXaf(summary.total_estimated_reseller_margin_xaf)}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 dark:text-slate-500 pt-1">
              Suivi interne hors flux automatisé Geny.
            </p>
          </div>
        </div>
      </section>

      {/* Top Resellers Monthly Leaderboard */}
      <section className="klyo-panel overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Award className="w-4 h-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
              Classement mensuel des revendeurs
            </h2>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">Or ≥ 30 · Argent ≥ 10 · Bronze ≥ 1</span>
        </div>
        {top_resellers.length === 0 ? (
          <EmptyState title="Aucune vente ce mois-ci" description="Les meilleurs revendeurs du mois apparaîtront ici." />
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {top_resellers.map((tr, idx) => (
              <div key={tr.reseller_id} className="px-5 py-3 flex items-center justify-between gap-4 text-xs">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-6 h-6 rounded-lg bg-[#EFF4FF] dark:bg-blue-500/15 text-[#1D4ED8] dark:text-blue-400 font-mono font-bold flex items-center justify-center shrink-0">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold text-[#0B1F3A] dark:text-white truncate">{tr.name}</p>
                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      {tr.reseller_code} · {tr.succeeded_orders} vente(s)
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                      tr.tier_badge === 'Or'
                        ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
                        : tr.tier_badge === 'Argent'
                        ? 'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200'
                        : 'bg-orange-100 text-orange-900 dark:bg-orange-950/50 dark:text-orange-300'
                    }`}
                  >
                    Palier {tr.tier_badge}
                  </span>
                  <span className="font-mono font-bold text-[#0B1F3A] dark:text-white tabular-nums">
                    {formatXaf(tr.volume_xaf)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Recent Webhooks & Geny Sync Calls */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="klyo-panel overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800">
            <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
              Derniers webhooks reçus
            </h2>
          </div>
          {recent_webhook_events.length === 0 ? (
            <EmptyState title="Aucun webhook reçu" description="Les événements signés apparaîtront ici en temps réel." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="klyo-table-head">
                    <th className="py-2.5 px-4">Type</th>
                    <th className="py-2.5 px-4">Commande</th>
                    <th className="py-2.5 px-4">Statut</th>
                    <th className="py-2.5 px-4 text-right">Reçu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {recent_webhook_events.map((ev) => (
                    <tr key={ev.geny_event_id} className="klyo-row-hover">
                      <td className="py-3 px-4 font-mono text-[#0B1F3A] dark:text-white">{ev.event_type}</td>
                      <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-400">
                        {ev.order_ref || '—'}
                      </td>
                      <td className="py-3 px-4 text-slate-700 dark:text-slate-300">{ev.processing_status}</td>
                      <td className="py-3 px-4 text-right font-mono text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {formatUnixDate(ev.received_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="klyo-panel overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800">
            <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
              Derniers appels API
            </h2>
          </div>
          {recent_sync_logs.length === 0 ? (
            <EmptyState title="Aucun appel enregistré" description="Le journal des requêtes API apparaîtra ici." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="klyo-table-head">
                    <th className="py-2.5 px-4">Opération</th>
                    <th className="py-2.5 px-4">HTTP</th>
                    <th className="py-2.5 px-4">Request ID</th>
                    <th className="py-2.5 px-4 text-right">Durée</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {recent_sync_logs.map((log) => (
                    <tr key={log.id} className="klyo-row-hover">
                      <td className="py-3 px-4 font-mono text-[#0B1F3A] dark:text-white">{log.operation}</td>
                      <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                        {log.http_status}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-500 dark:text-slate-400">
                        {log.request_id || '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {log.duration_ms} ms
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
