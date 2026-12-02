import { useEffect, useState } from 'react';
import { BarChart3, CheckCircle2, TrendingUp, Wallet } from 'lucide-react';
import { motion } from 'motion/react';
import { apiFetch } from '../../api/client';
import type { KlyoOrder } from '../../shared/types';
import { formatXaf } from '../common/StatusBadge';
import { HorizontalBreakdownList, OperatorSplitBar } from '../common/FintechCharts';
import { EmptyState, MetricCard, PageBanner, TableSkeleton } from '../common/SurfacePrimitives';

export function ResellerStatsView() {
  const [orders, setOrders] = useState<KlyoOrder[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ orders: KlyoOrder[] }>('/api/reseller/orders')
      .then((res) => setOrders(res.orders))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="space-y-6 klyo-view-enter">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-[124px] klyo-panel animate-pulse" />
          ))}
        </div>
        <div className="klyo-panel overflow-hidden">
          <TableSkeleton rows={4} />
        </div>
      </div>
    );
  }

  const succeeded = orders.filter((o) => o.status === 'succeeded');
  const totalPaidToGeny = succeeded.reduce((s, o) => s + o.customer_price_sent_to_geny, 0);
  const totalDeclared = succeeded.reduce((s, o) => s + (o.reseller_declared_sale_price ?? 0), 0);
  const declaredCount = succeeded.filter((o) => o.reseller_declared_sale_price !== null).length;
  const declaredPaidSubset = succeeded
    .filter((o) => o.reseller_declared_sale_price !== null)
    .reduce((s, o) => s + o.customer_price_sent_to_geny, 0);
  const estimatedMargin = totalDeclared - declaredPaidSubset;

  const byPlan = new Map<string, { id: string; name: string; count: number; paid: number }>();
  for (const o of succeeded) {
    const cur = byPlan.get(o.geny_plan_id) || {
      id: o.geny_plan_id,
      name: o.plan_name,
      count: 0,
      paid: 0,
    };
    cur.count += 1;
    cur.paid += o.customer_price_sent_to_geny;
    byPlan.set(o.geny_plan_id, cur);
  }

  const mtnOrders = succeeded.filter((o) => o.operator === 'mtn');
  const orangeOrders = succeeded.filter((o) => o.operator === 'orange');
  const mtnAmount = mtnOrders.reduce((s, o) => s + o.customer_price_sent_to_geny, 0);
  const orangeAmount = orangeOrders.reduce((s, o) => s + o.customer_price_sent_to_geny, 0);
  const successRate = orders.length > 0 ? Math.round((succeeded.length / orders.length) * 100) : 0;

  const kpis = [
    {
      key: 'margin',
      variant: 'hero' as const,
      icon: TrendingUp,
      label: 'Marge commerciale estimée',
      value: formatXaf(estimatedMargin),
      footnote: 'Sur ventes avec prix final saisi',
    },
    {
      key: 'rate',
      variant: 'default' as const,
      icon: CheckCircle2,
      label: 'Taux de réussite',
      value: `${successRate}%`,
      footnote: `${succeeded.length} réussie(s) sur ${orders.length}`,
    },
    {
      key: 'paid',
      variant: 'default' as const,
      icon: Wallet,
      label: 'Total payé à Geny',
      value: formatXaf(totalPaidToGeny),
      footnote: 'Débit Mobile Money cumulé',
    },
    {
      key: 'declared',
      variant: 'default' as const,
      icon: BarChart3,
      label: 'Ventes clients déclarées',
      value: formatXaf(totalDeclared),
      footnote: `${declaredCount} vente(s) renseignée(s)`,
    },
  ];

  return (
    <div className="space-y-6 klyo-view-enter">
      <PageBanner
        icon={BarChart3}
        title="Statistiques de ventes"
        subtitle="Performance commerciale, taux de réussite Mobile Money et répartition par forfait."
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((card, i) => (
          <motion.div
            key={card.key}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, delay: i * 0.045, ease: [0.16, 1, 0.3, 1] }}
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="klyo-panel overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
              Volume par forfait
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {byPlan.size} forfait(s)
            </span>
          </div>
          {byPlan.size === 0 ? (
            <EmptyState
              icon={BarChart3}
              title="Aucune vente réussie"
              description="Vos volumes par forfait apparaîtront après votre première transaction confirmée."
            />
          ) : (
            <HorizontalBreakdownList
              items={[...byPlan.values()]
                .sort((a, b) => b.count - a.count)
                .map((item) => ({
                  id: item.id,
                  label: item.name,
                  countLabel: `${item.count} cmd`,
                  amountXaf: item.paid,
                  valueForBar: item.count,
                }))}
            />
          )}
        </section>

        <section className="klyo-panel p-5 sm:p-6 space-y-4">
          <div className="border-b border-slate-100 dark:border-slate-800/80 pb-3.5 flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
              Répartition par opérateur Mobile Money
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {succeeded.length} réussie(s)
            </span>
          </div>
          <OperatorSplitBar
            mtnCount={mtnOrders.length}
            orangeCount={orangeOrders.length}
            mtnAmountXaf={mtnAmount}
            orangeAmountXaf={orangeAmount}
          />
        </section>
      </div>
    </div>
  );
}
