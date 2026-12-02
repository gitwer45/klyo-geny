import { useEffect, useState } from 'react';
import { BarChart3, Download } from 'lucide-react';
import { apiFetch, downloadCsv } from '../../api/client';
import { formatXaf } from '../common/StatusBadge';
import { HorizontalBreakdownList, OperatorSplitBar } from '../common/FintechCharts';
import { OperatorLabel } from '../common/KlyoLogo';
import { EmptyState, PageBanner } from '../common/SurfacePrimitives';

interface ReportsResponse {
  by_reseller: Array<{
    reseller_id: number;
    reseller_name: string;
    reseller_code: string;
    total_orders: number;
    succeeded_orders: number;
    wholesale_xaf: number;
    paid_to_geny_xaf: number;
    geny_margin_xaf: number;
    declared_sales_xaf: number;
  }>;
  by_plan: Array<{
    geny_plan_id: string;
    plan_name: string;
    total_orders: number;
    succeeded_orders: number;
    paid_to_geny_xaf: number;
    geny_margin_xaf: number;
  }>;
  by_operator: Array<{
    operator: string;
    total_orders: number;
    succeeded_orders: number;
    paid_to_geny_xaf: number;
  }>;
}

export function ReportsView() {
  const [data, setData] = useState<ReportsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<ReportsResponse>('/api/admin/reports')
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  if (loading || !data) {
    return (
      <div className="space-y-6">
        <div className="h-20 klyo-panel animate-pulse" />
        <div className="h-64 klyo-panel animate-pulse" />
      </div>
    );
  }

  const mtnOp = data.by_operator.find((op) => op.operator === 'mtn');
  const orangeOp = data.by_operator.find((op) => op.operator === 'orange');

  return (
    <div className="space-y-6 klyo-view-enter">
      <PageBanner
        icon={BarChart3}
        title="Rapports commerciaux KLYO"
        subtitle="Ventilation des performances par revendeur, forfait et opérateur."
        action={
          <button
            type="button"
            onClick={() => downloadCsv('/api/admin/reports/export.csv', 'klyo-commandes-rapport.csv')}
            className="klyo-btn-primary whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Exporter CSV
          </button>
        }
      />

      <section className="klyo-panel overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800">
          <h3 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
            Ventes par revendeur
          </h3>
        </div>
        {data.by_reseller.length === 0 ? (
          <EmptyState
            icon={BarChart3}
            title="Aucune donnée revendeur"
            description="Les statistiques par revendeur apparaîtront après les premières ventes."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="klyo-table-head">
                  <th className="py-2.5 px-4">Revendeur</th>
                  <th className="py-2.5 px-4 text-right">Réussies / Total</th>
                  <th className="py-2.5 px-4 text-right">Fournisseur</th>
                  <th className="py-2.5 px-4 text-right">Payé Geny</th>
                  <th className="py-2.5 px-4 text-right">Marge Geny</th>
                  <th className="py-2.5 px-4 text-right">Déclaré clients</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {data.by_reseller.map((r) => (
                  <tr key={r.reseller_id} className="klyo-row-hover">
                    <td className="py-3.5 px-4">
                      <span className="font-medium text-[#0B1F3A] dark:text-white">{r.reseller_name}</span>{' '}
                      <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                        ({r.reseller_code})
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                      {r.succeeded_orders} / {r.total_orders}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                      {formatXaf(r.wholesale_xaf)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs font-medium text-[#0B1F3A] dark:text-white tabular-nums">
                      {formatXaf(r.paid_to_geny_xaf)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {formatXaf(r.geny_margin_xaf)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                      {formatXaf(r.declared_sales_xaf)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="klyo-panel overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800">
            <h3 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
              Ventes par forfait
            </h3>
          </div>
          {data.by_plan.length === 0 ? (
            <EmptyState title="Aucune commande enregistrée" />
          ) : (
            <HorizontalBreakdownList
              items={[...data.by_plan]
                .sort((a, b) => b.paid_to_geny_xaf - a.paid_to_geny_xaf)
                .map((p) => ({
                  id: p.geny_plan_id,
                  label: p.plan_name,
                  countLabel: `${p.succeeded_orders}/${p.total_orders}`,
                  amountXaf: p.paid_to_geny_xaf,
                  valueForBar: p.paid_to_geny_xaf || p.total_orders,
                }))}
            />
          )}
        </section>

        <section className="klyo-panel p-5 sm:p-6 space-y-4">
          <div className="border-b border-slate-100 dark:border-slate-800/80 pb-3.5 flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
              Ventes par opérateur
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400">Commandes réussies &amp; volume</span>
          </div>
          <OperatorSplitBar
            mtnCount={mtnOp?.succeeded_orders ?? 0}
            orangeCount={orangeOp?.succeeded_orders ?? 0}
            mtnAmountXaf={mtnOp?.paid_to_geny_xaf ?? 0}
            orangeAmountXaf={orangeOp?.paid_to_geny_xaf ?? 0}
          />
          {data.by_operator.length > 0 && (
            <div className="overflow-x-auto border-t border-slate-100 dark:border-slate-800/80 pt-3">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="text-slate-500 dark:text-slate-400">
                    <th className="py-1.5 pr-3 font-medium">Opérateur</th>
                    <th className="py-1.5 px-3 text-right font-medium">Réussies / Total</th>
                    <th className="py-1.5 pl-3 text-right font-medium">Payé Geny</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {data.by_operator.map((op) => (
                    <tr key={op.operator}>
                      <td className="py-2.5 pr-3">
                        <OperatorLabel operator={op.operator} />
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                        {op.succeeded_orders} / {op.total_orders}
                      </td>
                      <td className="py-2.5 pl-3 text-right font-mono font-semibold text-[#0B1F3A] dark:text-white tabular-nums">
                        {formatXaf(op.paid_to_geny_xaf)}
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
