import { useCallback, useEffect, useState } from 'react';
import { Eye, ShoppingCart } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { apiFetch, ApiError } from '../../api/client';
import type { KlyoOrder, KlyoRealtimeEvent } from '../../shared/types';
import { formatUnixDate, formatXaf, OrderStatusLabel } from '../common/StatusBadge';
import { OperatorLabel } from '../common/KlyoLogo';
import { AlertBanner, EmptyState, PageBanner, RefreshButton, TableSkeleton } from '../common/SurfacePrimitives';

export function AdminOrdersView({
  canHandleIncidents,
  lastRealtimeEvent,
}: {
  canHandleIncidents: boolean;
  lastRealtimeEvent?: KlyoRealtimeEvent | null;
}) {
  const [orders, setOrders] = useState<KlyoOrder[]>([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [operatorFilter, setOperatorFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<KlyoOrder | null>(null);
  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const qs = new URLSearchParams({
        status: statusFilter,
        operator: operatorFilter,
        q: search,
      });
      const res = await apiFetch<{ orders: KlyoOrder[] }>(`/api/admin/orders?${qs.toString()}`);
      setOrders(res.orders);
      setSelected((prev) => {
        if (!prev) return null;
        return res.orders.find((o) => o.order_ref === prev.order_ref) || prev;
      });
    } finally {
      if (!silent) setLoading(false);
    }
  }, [statusFilter, operatorFilter, search]);

  useEffect(() => {
    load(false);
  }, [statusFilter, operatorFilter]);

  useEffect(() => {
    if (lastRealtimeEvent?.type === 'order.updated') {
      load(true);
    }
  }, [lastRealtimeEvent, load]);

  async function handleRefresh(orderRef: string) {
    setMsg(null);
    await apiFetch(`/api/admin/orders/${encodeURIComponent(orderRef)}/refresh`, { method: 'POST' });
    await load(false);
  }

  async function handleSimulate(orderRef: string, outcome: 'succeeded' | 'failed' | 'expired') {
    setMsg(null);
    try {
      await apiFetch(`/api/admin/orders/${encodeURIComponent(orderRef)}/simulate`, {
        method: 'POST',
        body: { outcome },
      });
      setMsg(`Simulation "${outcome}" appliquée sur ${orderRef}.`);
      await load(false);
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Simulation impossible.');
    }
  }

  async function handleViewToken(orderRef: string) {
    try {
      const res = await apiFetch<{ code: string }>(`/api/admin/orders/${encodeURIComponent(orderRef)}/token`);
      setRevealedToken(res.code);
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Token introuvable.');
    }
  }

  return (
    <div className="space-y-5 klyo-view-enter">
      <PageBanner
        icon={ShoppingCart}
        title="Supervision des commandes"
        subtitle="Inspectez les transactions, forcez une relecture Geny ou auditez un token livré."
        action={
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {orders.length} commande(s)
          </span>
        }
      />

      <div className="klyo-panel p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load(false)}
            placeholder="Référence, revendeur, numéro…"
            aria-label="Rechercher dans les commandes"
            className="klyo-input sm:!w-64"
          />
          <select
            aria-label="Filtrer par statut"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="klyo-input sm:!w-40"
          >
            <option value="all">Tous statuts</option>
            <option value="pending">En attente</option>
            <option value="succeeded">Réussies</option>
            <option value="failed">Échouées</option>
            <option value="expired">Expirées</option>
          </select>
          <select
            aria-label="Filtrer par opérateur"
            value={operatorFilter}
            onChange={(e) => setOperatorFilter(e.target.value)}
            className="klyo-input sm:!w-44"
          >
            <option value="all">Tous opérateurs</option>
            <option value="mtn">MTN MoMo</option>
            <option value="orange">Orange Money</option>
          </select>
        </div>

        <RefreshButton onRefresh={() => load(false)} loading={loading} />
      </div>

      {msg && <AlertBanner tone="info">{msg}</AlertBanner>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 klyo-panel overflow-hidden">
          {loading ? (
            <TableSkeleton rows={6} />
          ) : orders.length === 0 ? (
            <EmptyState
              icon={ShoppingCart}
              title="Aucune commande enregistrée"
              description="Les commandes apparaîtront ici dès les premières ventes."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="klyo-table-head">
                    <th className="py-2.5 px-4">Référence</th>
                    <th className="py-2.5 px-4">Revendeur</th>
                    <th className="py-2.5 px-4">Forfait</th>
                    <th className="py-2.5 px-4">Opérateur</th>
                    <th className="py-2.5 px-4 text-right">Envoyé Geny</th>
                    <th className="py-2.5 px-4 text-right">Marge</th>
                    <th className="py-2.5 px-4">Statut</th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                  {orders.map((o) => (
                    <tr
                      key={o.order_ref}
                      className={`klyo-row-hover ${
                        selected?.order_ref === o.order_ref
                          ? 'bg-[#EFF4FF]/65 dark:bg-blue-950/35'
                          : ''
                      }`}
                    >
                      <td className="py-3.5 px-4 font-mono text-xs font-medium text-[#0B1F3A] dark:text-white">
                        {o.order_ref}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-700 dark:text-slate-300">{o.reseller_name}</td>
                      <td className="py-3.5 px-4 text-xs text-slate-700 dark:text-slate-300">{o.plan_name}</td>
                      <td className="py-3.5 px-4">
                        <OperatorLabel operator={o.operator} />
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs text-[#0B1F3A] dark:text-slate-200 tabular-nums">
                        {formatXaf(o.customer_price_sent_to_geny)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        {formatXaf(o.geny_margin)}
                      </td>
                      <td className="py-3.5 px-4">
                        <OrderStatusLabel status={o.status} />
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setSelected(o);
                            setRevealedToken(null);
                          }}
                          className="text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 hover:text-[#0B1F3A] dark:hover:text-blue-300 whitespace-nowrap transition-colors"
                        >
                          Inspecter
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <aside className="lg:col-span-4 lg:sticky lg:top-22 klyo-panel p-5 sm:p-6 space-y-4">
          <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white border-b border-slate-100 dark:border-slate-800/80 pb-3.5">
            Inspection commande
          </h2>
          <AnimatePresence mode="wait" initial={false}>
            {!selected ? (
              <motion.div
                key="empty-admin-inspect"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              >
                <EmptyState
                  title="Aucune sélection"
                  description="Sélectionnez une commande pour consulter son détail ou auditer son code."
                />
              </motion.div>
            ) : (
              <motion.div
                key={selected.order_ref}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-4"
              >
                <dl className="grid grid-cols-2 gap-y-2.5 text-xs">
                  <dt className="text-slate-500 dark:text-slate-400">Order ref</dt>
                  <dd className="text-right font-mono font-medium text-[#0B1F3A] dark:text-white">
                    {selected.order_ref}
                  </dd>
                  <dt className="text-slate-500 dark:text-slate-400">Réf. Geny</dt>
                  <dd className="text-right font-mono text-slate-700 dark:text-slate-300">
                    {selected.geny_reference || '—'}
                  </dd>
                  <dt className="text-slate-500 dark:text-slate-400">Opérateur</dt>
                  <dd className="flex justify-end">
                    <OperatorLabel operator={selected.operator} />
                  </dd>
                  <dt className="text-slate-500 dark:text-slate-400">Payeur</dt>
                  <dd className="text-right font-mono text-[#0B1F3A] dark:text-slate-200">
                    {selected.payer_phone}
                  </dd>
                  <dt className="text-slate-500 dark:text-slate-400">Fournisseur</dt>
                  <dd className="text-right font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                    {formatXaf(selected.wholesale_price)}
                  </dd>
                  <dt className="text-slate-500 dark:text-slate-400">Encaissé Geny</dt>
                  <dd className="text-right font-mono font-semibold text-[#0B1F3A] dark:text-white tabular-nums">
                    {formatXaf(selected.customer_price_sent_to_geny)}
                  </dd>
                  <dt className="text-slate-500 dark:text-slate-400">Marge Geny</dt>
                  <dd className="text-right font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {formatXaf(selected.geny_margin)}
                  </dd>
                  <dt className="text-slate-500 dark:text-slate-400">Déclaré client</dt>
                  <dd className="text-right font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                    {formatXaf(selected.reseller_declared_sale_price)}
                  </dd>
                  <dt className="text-slate-500 dark:text-slate-400">Request ID</dt>
                  <dd className="text-right font-mono text-slate-500 dark:text-slate-400">
                    {selected.request_id || '—'}
                  </dd>
                  <dt className="text-slate-500 dark:text-slate-400">Créée le</dt>
                  <dd className="text-right font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                    {formatUnixDate(selected.created_at)}
                  </dd>
                </dl>

                {selected.failure_code && (
                  <AlertBanner tone="error">
                    <strong>{selected.failure_code}</strong> : {selected.failure_message}
                  </AlertBanner>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  {canHandleIncidents && (
                    <RefreshButton
                      label="Relire Geny"
                      onRefresh={() => handleRefresh(selected.order_ref)}
                    />
                  )}
                  {selected.has_token && (
                    <button
                      type="button"
                      onClick={() => handleViewToken(selected.order_ref)}
                      className="klyo-btn-primary !min-h-[38px]"
                    >
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                      Voir token
                    </button>
                  )}
                </div>

                {canHandleIncidents && !selected.livemode && selected.status !== 'succeeded' && (
                  <div className="border-t border-slate-100 dark:border-slate-800/80 pt-3.5 space-y-2">
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Simulation sandbox
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {(['succeeded', 'failed', 'expired'] as const).map((outcome) => (
                        <button
                          key={outcome}
                          type="button"
                          onClick={() => handleSimulate(selected.order_ref, outcome)}
                          className="px-2.5 py-1 text-xs font-mono text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors"
                        >
                          {outcome}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {revealedToken && (
                  <AlertBanner tone="success">
                    <p className="font-semibold mb-1">Token audité (consultation journalisée)</p>
                    <code className="text-xs font-mono font-semibold text-[#0B1F3A] dark:text-white break-all">
                      {revealedToken}
                    </code>
                  </AlertBanner>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </aside>
      </div>
    </div>
  );
}
