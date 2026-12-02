import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Coins, KeyRound, Layers, ShoppingCart, TrendingUp } from 'lucide-react';
import { motion } from 'motion/react';
import { apiFetch, ApiError } from '../../api/client';
import type { KlyoNotification, KlyoOrder, KlyoRealtimeEvent } from '../../shared/types';
import klyoResellerDesk from '../../assets/images/klyo_reseller_desk_1796252654820.jpg';
import { formatUnixDate, formatXaf, OrderStatusLabel } from '../common/StatusBadge';
import { OperatorLabel } from '../common/KlyoLogo';
import { AlertBanner, EmptyState, MetricCard } from '../common/SurfacePrimitives';

interface DashboardData {
  stats: {
    total_orders: number;
    pending: number;
    succeeded: number;
    failed: number;
    expired: number;
    total_paid_to_geny: number;
    total_wholesale: number;
    total_declared_revenue: number;
    declared_orders_count: number;
    estimated_commercial_margin: number;
  };
  recent_orders: KlyoOrder[];
  notifications: KlyoNotification[];
}

export function ResellerDashboard({
  onNavigate,
  lastRealtimeEvent,
}: {
  onNavigate: (tab: string) => void;
  lastRealtimeEvent?: KlyoRealtimeEvent | null;
}) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback((silent = false) => {
    if (!silent) setLoading(true);
    apiFetch<DashboardData>('/api/reseller/dashboard')
      .then((res) => {
        setData(res);
        setError(null);
      })
      .catch((err) => {
        if (!silent) setError(err instanceof ApiError ? err.message : 'Chargement impossible.');
      })
      .finally(() => {
        if (!silent) setLoading(false);
      });
  }, []);

  useEffect(() => {
    loadDashboard(false);
  }, [loadDashboard]);

  useEffect(() => {
    if (!lastRealtimeEvent) return;
    if (lastRealtimeEvent.type === 'order.updated' || lastRealtimeEvent.type === 'notification.created') {
      loadDashboard(true);
    }
  }, [lastRealtimeEvent, loadDashboard]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-40 klyo-panel animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-[124px] klyo-panel animate-pulse" />
          ))}
        </div>
        <div className="h-64 klyo-panel animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return <AlertBanner tone="error">{error || 'Données indisponibles.'}</AlertBanner>;
  }

  const { stats, recent_orders, notifications } = data;

  const kpiCards = [
    {
      key: 'margin',
      variant: 'hero' as const,
      icon: TrendingUp,
      label: 'Marge commerciale',
      value: formatXaf(stats.estimated_commercial_margin),
      footnote: 'Déclaré client − payé à Geny',
    },
    {
      key: 'orders',
      variant: 'default' as const,
      icon: CheckCircle2,
      label: 'Commandes réussies',
      value: stats.succeeded,
      footnote: `${stats.pending} en attente · ${stats.failed + stats.expired} échec`,
    },
    {
      key: 'paid',
      variant: 'default' as const,
      icon: Layers,
      label: 'Montant payé à Geny',
      value: formatXaf(stats.total_paid_to_geny),
      footnote: `Fournisseur : ${formatXaf(stats.total_wholesale)}`,
    },
    {
      key: 'declared',
      variant: 'default' as const,
      icon: Coins,
      label: 'Ventes déclarées',
      value: formatXaf(stats.total_declared_revenue),
      footnote: `Sur ${stats.declared_orders_count} vente(s)`,
    },
  ];

  return (
    <div className="space-y-6 klyo-view-enter">
      {/* Editorial Reseller Hero Card */}
      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 sm:p-7 shadow-[0_1px_3px_rgba(11,31,58,0.03)] dark:shadow-[0_12px_30px_-10px_rgba(0,0,0,0.45)]"
      >
        <img
          src={klyoResellerDesk}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-right opacity-85 dark:opacity-55"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-white/98 via-white/92 to-white/25 dark:from-[#0F172A]/98 dark:via-[#0F172A]/90 dark:to-[#0F172A]/30"
        />
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-end justify-between gap-5">
          <div className="space-y-2 max-w-xl">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
              <span className="font-semibold text-[#0B1F3A] dark:text-white">Espace revendeur KLYO</span> · Mobile Money &amp; Wallet
            </p>
            <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[#0B1F3A] dark:text-white [text-wrap:balance]">
              Forfaits Internet KLYO, activés en un instant.
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Émettez un nouveau code ou rechargez un abonnement existant avec livraison immédiate.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('buy')}
              className="klyo-btn-primary !min-h-[44px]"
            >
              <ShoppingCart className="w-4 h-4" aria-hidden="true" />
              Acheter un forfait
            </button>
            <button
              type="button"
              onClick={() => onNavigate('tokens')}
              className="klyo-btn-secondary !min-h-[44px]"
            >
              <KeyRound className="w-4 h-4" aria-hidden="true" />
              Mes tokens ({stats.succeeded})
            </button>
          </div>
        </div>
      </motion.section>

      {/* KPI Band */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {kpiCards.map((card, index) => (
          <motion.div
            key={card.key}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, delay: index * 0.045, ease: [0.16, 1, 0.3, 1] }}
          >
            <MetricCard
              variant={card.variant}
              icon={card.icon}
              label={card.label}
              value={card.value}
              footnote={card.footnote}
            />
          </motion.div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 klyo-panel overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-4">
            <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
              Commandes récentes
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('buy')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 hover:text-[#0B1F3A] dark:hover:text-blue-300 whitespace-nowrap transition-colors"
            >
              Nouvelle commande
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {recent_orders.length === 0 ? (
            <EmptyState
              icon={ShoppingCart}
              title="Aucune commande enregistrée"
              description="Lancez votre première commande Mobile Money en quelques secondes."
              action={
                <button
                  type="button"
                  onClick={() => onNavigate('buy')}
                  className="klyo-btn-primary"
                >
                  Acheter un forfait
                </button>
              }
            />
          ) : (
            <>
              {/* Mobile stacked cards */}
              <div className="sm:hidden divide-y divide-slate-100 dark:divide-slate-800/80">
                {recent_orders.map((order) => (
                  <div key={order.order_ref} className="p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-[#0B1F3A] dark:text-white">
                        {order.order_ref}
                      </span>
                      <OrderStatusLabel status={order.status} />
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-700 dark:text-slate-300 font-medium">{order.plan_name}</span>
                      <span className="font-mono font-semibold text-[#0B1F3A] dark:text-white tabular-nums">
                        {formatXaf(order.customer_price_sent_to_geny)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <OperatorLabel operator={order.operator} />
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {order.payer_phone}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="klyo-table-head">
                      <th className="py-2.5 px-4">Référence</th>
                      <th className="py-2.5 px-4">Forfait</th>
                      <th className="py-2.5 px-4">Opérateur</th>
                      <th className="py-2.5 px-4 text-right">Montant Geny</th>
                      <th className="py-2.5 px-4">Statut</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                    {recent_orders.map((order) => (
                      <tr key={order.order_ref} className="klyo-row-hover">
                        <td className="py-3.5 px-4 font-mono text-xs font-medium text-[#0B1F3A] dark:text-white">
                          {order.order_ref}
                        </td>
                        <td className="py-3.5 px-4 text-slate-700 dark:text-slate-300">{order.plan_name}</td>
                        <td className="py-3.5 px-4">
                          <OperatorLabel operator={order.operator} />
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-xs font-semibold text-[#0B1F3A] dark:text-white tabular-nums">
                          {formatXaf(order.customer_price_sent_to_geny)}
                        </td>
                        <td className="py-3.5 px-4">
                          <OrderStatusLabel status={order.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>

        <section className="klyo-panel overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
              Activité récente
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 hover:text-[#0B1F3A] dark:hover:text-blue-300 transition-colors"
            >
              Tout voir
            </button>
          </div>
          {notifications.length === 0 ? (
            <EmptyState title="Aucune activité récente" />
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {notifications.slice(0, 6).map((n) => (
                <li key={n.id} className="px-5 py-3.5 space-y-1 klyo-row-hover">
                  <p className="text-xs font-semibold text-[#0B1F3A] dark:text-white">{n.title}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{n.message}</p>
                  <p className="text-[11px] font-mono text-slate-400 dark:text-slate-500 tabular-nums">
                    {formatUnixDate(n.created_at)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
