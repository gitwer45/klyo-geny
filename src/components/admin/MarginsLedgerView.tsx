import { useEffect, useState } from 'react';
import { Coins, Layers, TrendingUp, Wallet } from 'lucide-react';
import { motion } from 'motion/react';
import { apiFetch } from '../../api/client';
import type { GenyAccountSummary, GenyLedgerEntry } from '../../shared/types';
import { formatUnixDate, formatXaf } from '../common/StatusBadge';
import { EmptyState, MetricCard, PageBanner } from '../common/SurfacePrimitives';

interface LedgerResponse {
  account: GenyAccountSummary | null;
  earnings_balance: number;
  ledger_entries: GenyLedgerEntry[];
  klyo_reconciliation: {
    local_wholesale_total: number;
    local_geny_billed_total: number;
    local_geny_margin_total: number;
    local_tenant_margin_total?: number;
    local_declared_sales_total: number;
    local_estimated_reseller_margin: number;
  };
}

export function MarginsLedgerView() {
  const [data, setData] = useState<LedgerResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<LedgerResponse>('/api/admin/ledger')
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  if (loading || !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-[124px] klyo-panel animate-pulse" />
          ))}
        </div>
        <div className="h-64 klyo-panel animate-pulse" />
      </div>
    );
  }

  const { account, earnings_balance, ledger_entries, klyo_reconciliation } = data;
  const isDistributor = account === null;

  const cards = [
    {
      key: 'balance',
      variant: 'hero' as const,
      valueTone: 'navy' as const,
      icon: Wallet,
      label: isDistributor ? 'Solde net distributeur' : 'Solde earnings Geny',
      value: formatXaf(earnings_balance),
      footnote: isDistributor ? 'Disponible pour retrait 24h/24' : 'Source : relevé officiel API',
    },
    {
      key: 'margins',
      variant: 'default' as const,
      valueTone: 'navy' as const,
      icon: Coins,
      label: isDistributor ? 'Marges nettes distributeur' : 'Marges commandes KLYO',
      value: formatXaf(
        isDistributor
          ? klyo_reconciliation.local_tenant_margin_total || 0
          : klyo_reconciliation.local_geny_margin_total
      ),
      footnote: `Fournisseur : ${formatXaf(klyo_reconciliation.local_wholesale_total)}`,
    },
    {
      key: 'declared',
      variant: 'default' as const,
      valueTone: 'navy' as const,
      icon: Layers,
      label: 'Ventes déclarées revendeurs',
      value: formatXaf(klyo_reconciliation.local_declared_sales_total),
      footnote: 'Déclaratif interne uniquement',
    },
    {
      key: 'estimated',
      variant: 'default' as const,
      valueTone: 'emerald' as const,
      icon: TrendingUp,
      label: 'Marge commerciale estimée',
      value: formatXaf(klyo_reconciliation.local_estimated_reseller_margin),
      footnote: 'Prix déclaré − montant facturé',
    },
  ];

  return (
    <div className="space-y-6 klyo-view-enter">
      <PageBanner
        icon={Wallet}
        title={isDistributor ? 'Trésorerie & Marges distributeur' : 'Marges & Relevé Geny'}
        subtitle={
          isDistributor
            ? 'Marges nettes cumulées par vente réussie, disponibles pour retrait 24h/24.'
            : 'Solde earnings certifié (customer_price − wholesale_price), distinct du déclaratif revendeurs.'
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((card, i) => (
          <motion.div
            key={card.key}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, delay: i * 0.045, ease: [0.16, 1, 0.3, 1] }}
          >
            <MetricCard
              variant={card.variant}
              valueTone={card.valueTone}
              icon={card.icon}
              label={card.label}
              value={card.value}
              footnote={card.footnote}
            />
          </motion.div>
        ))}
      </div>

      <div className="klyo-panel overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
            {isDistributor
              ? 'Journal des écritures distributeur'
              : 'Relevé officiel des mouvements earnings'}
          </h2>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {ledger_entries.length} mouvement(s)
          </span>
        </div>
        {ledger_entries.length === 0 ? (
          <EmptyState
            icon={Wallet}
            title="Aucun mouvement enregistré"
            description={
              isDistributor
                ? 'Vos écritures apparaîtront après les premières ventes ou retraits.'
                : 'Les mouvements de marge apparaîtront après les premières commandes confirmées.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="klyo-table-head">
                  <th className="py-2.5 px-4">ID</th>
                  <th className="py-2.5 px-4">Type</th>
                  <th className="py-2.5 px-4">Référence</th>
                  <th className="py-2.5 px-4">Note</th>
                  <th className="py-2.5 px-4 text-right">Montant</th>
                  <th className="py-2.5 px-4 text-right">Solde après</th>
                  <th className="py-2.5 px-4 text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                {ledger_entries.map((entry) => (
                  <tr key={entry.id} className="klyo-row-hover">
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-500 dark:text-slate-400">
                      #{entry.id}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-[#0B1F3A] dark:text-white">
                      {entry.kind}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-700 dark:text-slate-300">
                      {entry.ref}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-400">
                      {entry.note || '—'}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      +{formatXaf(entry.amount)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs text-[#0B1F3A] dark:text-slate-200 tabular-nums">
                      {formatXaf(entry.balance_after)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {formatUnixDate(entry.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
