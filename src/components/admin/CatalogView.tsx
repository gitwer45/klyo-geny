import { useCallback, useEffect, useState } from 'react';
import { Package } from 'lucide-react';
import { apiFetch, ApiError } from '../../api/client';
import { formatDurationLabel, formatPlanPriceLabel, formatQuotaBytes } from '../../shared/genyRules';
import type { KlyoPlan, KlyoRealtimeEvent } from '../../shared/types';
import { formatUnixDate, formatXaf } from '../common/StatusBadge';
import { AlertBanner, EmptyState, PageBanner, RefreshButton, TableSkeleton } from '../common/SurfacePrimitives';

export function CatalogView({
  canManage,
  lastRealtimeEvent,
}: {
  canManage: boolean;
  lastRealtimeEvent?: KlyoRealtimeEvent | null;
}) {
  const [plans, setPlans] = useState<KlyoPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [editingPrices, setEditingPrices] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiFetch<{ plans: KlyoPlan[] }>('/api/admin/plans');
      setPlans(res.plans);
      if (!silent) {
        const map: Record<string, string> = {};
        for (const p of res.plans) {
          map[p.geny_plan_id] = p.klyo_recommended_price !== null ? String(p.klyo_recommended_price) : '';
        }
        setEditingPrices(map);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  useEffect(() => {
    if (lastRealtimeEvent?.type === 'catalog.synced') {
      load(true);
    }
  }, [lastRealtimeEvent, load]);

  async function handleSync() {
    setSyncing(true);
    setMsg(null);
    setError(null);
    try {
      const res = await apiFetch<{ synced_count: number }>('/api/admin/plans/sync', { method: 'POST' });
      setMsg(`${res.synced_count} forfait(s) synchronisé(s) depuis Geny.`);
      await load(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erreur de synchronisation.');
    } finally {
      setSyncing(false);
    }
  }

  async function handleSavePrice(planId: string) {
    setMsg(null);
    setError(null);
    try {
      const val = editingPrices[planId]?.trim();
      await apiFetch(`/api/admin/plans/${encodeURIComponent(planId)}`, {
        method: 'PUT',
        body: { klyo_recommended_price: val !== undefined && val !== '' ? Number(val) : null },
      });
      setMsg('Prix conseillé KLYO enregistré.');
      await load(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Prix hors fourchette Geny.');
    }
  }

  return (
    <div className="space-y-5 klyo-view-enter">
      <PageBanner
        icon={Package}
        title="Catalogue synchronisé Geny"
        subtitle="Tarifs fournisseur et fourchettes autorisées en direct."
        action={
          canManage ? (
            <RefreshButton
              variant="primary"
              label="Synchroniser"
              loadingLabel="Synchronisation…"
              loading={syncing}
              onRefresh={handleSync}
            />
          ) : null
        }
      />

      {msg && <AlertBanner tone="success">{msg}</AlertBanner>}
      {error && <AlertBanner tone="error">{error}</AlertBanner>}

      <div className="klyo-panel overflow-hidden">
        {loading ? (
          <TableSkeleton rows={6} />
        ) : plans.length === 0 ? (
          <EmptyState
            icon={Package}
            title="Aucun forfait synchronisé"
            description="Lancez une synchronisation pour importer le catalogue partenaire."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="klyo-table-head">
                  <th className="py-2.5 px-4">Forfait &amp; ID</th>
                  <th className="py-2.5 px-4">Volume / Durée</th>
                  <th className="py-2.5 px-4 text-right">Fournisseur</th>
                  <th className="py-2.5 px-4 text-right">Fourchette</th>
                  <th className="py-2.5 px-4 text-right">Défaut</th>
                  <th className="py-2.5 px-4">Prix KLYO (FCFA)</th>
                  <th className="py-2.5 px-4 text-right">Synchro</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                {plans.map((p) => (
                  <tr key={p.geny_plan_id} className="klyo-row-hover">
                    <td className="py-3.5 px-4">
                      <p className="font-medium text-[#0B1F3A] dark:text-white">{p.name}</p>
                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{p.geny_plan_id}</p>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {formatQuotaBytes(p.quota_bytes)} · {formatDurationLabel(p.duration_value, p.duration_unit)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs text-[#0B1F3A] dark:text-slate-200 tabular-nums whitespace-nowrap">
                      {formatPlanPriceLabel(p.wholesale_price)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {new Intl.NumberFormat('fr-FR').format(p.customer_price_min)} –{' '}
                      {new Intl.NumberFormat('fr-FR').format(p.customer_price_max)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs text-[#0B1F3A] dark:text-slate-200 tabular-nums whitespace-nowrap">
                      {formatPlanPriceLabel(p.customer_price_default)}
                    </td>
                    <td className="py-3.5 px-4">
                      {canManage ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            aria-label={`Prix conseillé pour ${p.name}`}
                            min={p.customer_price_min}
                            max={p.customer_price_max}
                            value={editingPrices[p.geny_plan_id] ?? ''}
                            onChange={(e) =>
                              setEditingPrices({ ...editingPrices, [p.geny_plan_id]: e.target.value })
                            }
                            placeholder={String(p.customer_price_default)}
                            className="klyo-input !w-24 !min-h-[32px] !py-1 !px-2.5 !text-xs font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => handleSavePrice(p.geny_plan_id)}
                            className="px-2.5 min-h-[32px] text-xs font-semibold text-[#0B1F3A] dark:text-blue-300 bg-[#EFF4FF] dark:bg-blue-500/15 hover:bg-blue-100 dark:hover:bg-blue-500/25 rounded-lg transition-colors"
                          >
                            OK
                          </button>
                        </div>
                      ) : (
                        <span className="font-mono text-xs text-[#0B1F3A] dark:text-slate-200 tabular-nums">
                          {p.klyo_recommended_price !== null
                            ? formatXaf(p.klyo_recommended_price)
                            : 'Défaut Geny'}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {formatUnixDate(p.synced_at)}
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
