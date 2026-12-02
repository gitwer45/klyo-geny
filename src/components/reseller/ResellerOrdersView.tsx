import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, Eye, RotateCcw, ShoppingCart } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { apiFetch, ApiError } from '../../api/client';
import type { DecryptedTokenRecord, KlyoOrder, KlyoRealtimeEvent } from '../../shared/types';
import { formatUnixDate, formatXaf, OrderStatusLabel } from '../common/StatusBadge';
import { ClientTicketShare } from '../common/ClientTicketShare';
import { OperatorLabel } from '../common/KlyoLogo';
import { AlertBanner, EmptyState, PageBanner, RefreshButton, TableSkeleton } from '../common/SurfacePrimitives';

export function ResellerOrdersView({
  lastRealtimeEvent,
}: {
  lastRealtimeEvent?: KlyoRealtimeEvent | null;
}) {
  const [orders, setOrders] = useState<KlyoOrder[]>([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [operatorFilter, setOperatorFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [selectedOrder, setSelectedOrder] = useState<KlyoOrder | null>(null);
  const [tokenData, setTokenData] = useState<DecryptedTokenRecord | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [copied, setCopied] = useState(false);

  const loadOrders = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const qs = new URLSearchParams({
        status: statusFilter,
        operator: operatorFilter,
        q: search,
      });
      const res = await apiFetch<{ orders: KlyoOrder[] }>(`/api/reseller/orders?${qs.toString()}`);
      setOrders(res.orders);
      setSelectedOrder((prev) => {
        if (!prev) return null;
        return res.orders.find((o) => o.order_ref === prev.order_ref) || prev;
      });
    } finally {
      if (!silent) setLoading(false);
    }
  }, [statusFilter, operatorFilter, search]);

  useEffect(() => {
    loadOrders(false);
  }, [statusFilter, operatorFilter]);

  useEffect(() => {
    if (lastRealtimeEvent?.type === 'order.updated') {
      loadOrders(true);
    }
  }, [lastRealtimeEvent, loadOrders]);

  async function handleRefresh(orderRef: string) {
    setActionMsg(null);
    try {
      const res = await apiFetch<{ order: KlyoOrder }>(
        `/api/reseller/orders/${encodeURIComponent(orderRef)}/refresh`,
        { method: 'POST' }
      );
      setSelectedOrder(res.order);
      await loadOrders();
    } catch (err) {
      setActionMsg(err instanceof ApiError ? err.message : 'Erreur lors du rafraîchissement.');
    }
  }

  async function handleReplay(orderRef: string) {
    setActionMsg(null);
    try {
      const res = await apiFetch<{ order: KlyoOrder }>(
        `/api/reseller/orders/${encodeURIComponent(orderRef)}/replay`,
        { method: 'POST' }
      );
      setSelectedOrder(res.order);
      await loadOrders();
    } catch (err) {
      setActionMsg(err instanceof ApiError ? err.message : 'Conflit ou erreur lors du rejeu.');
    }
  }

  async function handleViewToken(orderRef: string) {
    setActionMsg(null);
    try {
      const tok = await apiFetch<DecryptedTokenRecord>(
        `/api/reseller/orders/${encodeURIComponent(orderRef)}/token`
      );
      setTokenData(tok);
    } catch (err) {
      setActionMsg(err instanceof ApiError ? err.message : 'Token indisponible.');
    }
  }

  async function handleOtp(e: FormEvent) {
    e.preventDefault();
    if (!selectedOrder) return;
    setActionMsg(null);
    try {
      const res = await apiFetch<{ order: KlyoOrder }>(
        `/api/reseller/orders/${encodeURIComponent(selectedOrder.order_ref)}/otp`,
        { method: 'POST', body: { otp: otpInput.trim() } }
      );
      setSelectedOrder(res.order);
      setOtpInput('');
      await loadOrders();
    } catch (err) {
      setActionMsg(err instanceof ApiError ? err.message : 'OTP refusé.');
    }
  }

  return (
    <div className="space-y-5 klyo-view-enter">
      <PageBanner
        icon={ShoppingCart}
        title="Historique de mes commandes"
        subtitle="Suivez vos paiements Mobile Money, vérifiez les statuts ou déchiffrez un code VPN."
        action={
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {orders.length} commande(s)
          </span>
        }
      />

      <div className="klyo-panel p-4 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadOrders(false)}
            placeholder="Référence, téléphone, forfait…"
            aria-label="Rechercher dans mes commandes"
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

        <RefreshButton onRefresh={() => loadOrders(false)} loading={loading} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 klyo-panel overflow-hidden">
          {loading ? (
            <TableSkeleton rows={6} />
          ) : orders.length === 0 ? (
            <EmptyState
              icon={ShoppingCart}
              title="Aucune commande trouvée"
              description="Ajustez vos filtres ou lancez une nouvelle vente."
            />
          ) : (
            <>
              {/* Mobile Cards */}
              <div className="sm:hidden divide-y divide-slate-100 dark:divide-slate-800/80">
                {orders.map((order) => (
                  <div
                    key={order.order_ref}
                    className={`p-4 space-y-2.5 transition-colors ${
                      selectedOrder?.order_ref === order.order_ref
                        ? 'bg-[#EFF4FF]/60 dark:bg-blue-950/35'
                        : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-[#0B1F3A] dark:text-white">
                        {order.order_ref}
                      </span>
                      <OrderStatusLabel status={order.status} />
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-800 dark:text-slate-200">{order.plan_name}</span>
                      <span className="font-mono font-semibold text-[#0B1F3A] dark:text-white tabular-nums">
                        {formatXaf(order.customer_price_sent_to_geny)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <OperatorLabel operator={order.operator} />
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedOrder(order);
                          setTokenData(null);
                          setActionMsg(null);
                        }}
                        className="text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 hover:text-[#0B1F3A] dark:hover:text-blue-300 py-1 transition-colors"
                      >
                        Détails
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="klyo-table-head">
                      <th className="py-2.5 px-4">Référence</th>
                      <th className="py-2.5 px-4">Forfait</th>
                      <th className="py-2.5 px-4">Opérateur</th>
                      <th className="py-2.5 px-4">Téléphone</th>
                      <th className="py-2.5 px-4 text-right">Montant</th>
                      <th className="py-2.5 px-4">Statut</th>
                      <th className="py-2.5 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                    {orders.map((order) => (
                      <tr
                        key={order.order_ref}
                        className={`klyo-row-hover ${
                          selectedOrder?.order_ref === order.order_ref
                            ? 'bg-[#EFF4FF]/65 dark:bg-blue-950/35'
                            : ''
                        }`}
                      >
                        <td className="py-3.5 px-4 font-mono text-xs font-medium text-[#0B1F3A] dark:text-white">
                          {order.order_ref}
                        </td>
                        <td className="py-3.5 px-4 text-slate-700 dark:text-slate-300">{order.plan_name}</td>
                        <td className="py-3.5 px-4">
                          <OperatorLabel operator={order.operator} />
                        </td>
                        <td className="py-3.5 px-4 font-mono text-xs text-slate-600 dark:text-slate-400">
                          {order.payer_phone}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-xs font-semibold text-[#0B1F3A] dark:text-white tabular-nums">
                          {formatXaf(order.customer_price_sent_to_geny)}
                        </td>
                        <td className="py-3.5 px-4">
                          <OrderStatusLabel status={order.status} />
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedOrder(order);
                              setTokenData(null);
                              setActionMsg(null);
                            }}
                            className="text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 hover:text-[#0B1F3A] dark:hover:text-blue-300 whitespace-nowrap transition-colors"
                          >
                            Détails
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        <aside className="lg:col-span-4 lg:sticky lg:top-22 klyo-panel p-5 sm:p-6 space-y-4">
          <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white border-b border-slate-100 dark:border-slate-800/80 pb-3.5">
            Détail de la commande
          </h2>
          <AnimatePresence mode="wait" initial={false}>
            {!selectedOrder ? (
              <motion.div
                key="empty-reseller-detail"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              >
                <EmptyState
                  title="Aucune sélection"
                  description="Sélectionnez une commande pour consulter ses détails ou récupérer son code."
                />
              </motion.div>
            ) : (
              <motion.div
                key={selectedOrder.order_ref}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-4"
              >
                {actionMsg && <AlertBanner tone="error">{actionMsg}</AlertBanner>}

                <dl className="grid grid-cols-2 gap-y-2.5 text-xs">
                  <dt className="text-slate-500 dark:text-slate-400">Order ref</dt>
                  <dd className="text-right font-mono font-medium text-[#0B1F3A] dark:text-white">
                    {selectedOrder.order_ref}
                  </dd>
                  <dt className="text-slate-500 dark:text-slate-400">Réf. Geny</dt>
                  <dd className="text-right font-mono text-slate-700 dark:text-slate-300">
                    {selectedOrder.geny_reference || '—'}
                  </dd>
                  <dt className="text-slate-500 dark:text-slate-400">Opérateur</dt>
                  <dd className="flex justify-end">
                    <OperatorLabel operator={selectedOrder.operator} />
                  </dd>
                  <dt className="text-slate-500 dark:text-slate-400">Statut</dt>
                  <dd className="flex justify-end">
                    <OrderStatusLabel status={selectedOrder.status} />
                  </dd>
                  <dt className="text-slate-500 dark:text-slate-400">Fournisseur</dt>
                  <dd className="text-right font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                    {formatXaf(selectedOrder.wholesale_price)}
                  </dd>
                  <dt className="text-slate-500 dark:text-slate-400">Payé à Geny</dt>
                  <dd className="text-right font-mono font-semibold text-[#0B1F3A] dark:text-white tabular-nums">
                    {formatXaf(selectedOrder.customer_price_sent_to_geny)}
                  </dd>
                  <dt className="text-slate-500 dark:text-slate-400">Prix client déclaré</dt>
                  <dd className="text-right font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                    {formatXaf(selectedOrder.reseller_declared_sale_price)}
                  </dd>
                  <dt className="text-slate-500 dark:text-slate-400">Créée le</dt>
                  <dd className="text-right font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                    {formatUnixDate(selectedOrder.created_at)}
                  </dd>
                </dl>

                {selectedOrder.status === 'pending' && selectedOrder.requires_otp && (
                  <form
                    onSubmit={handleOtp}
                    className="border border-blue-200 dark:border-blue-800/70 bg-[#F4F7FF] dark:bg-blue-950/35 rounded-xl p-3.5 space-y-2.5"
                  >
                    <p className="text-xs font-medium text-[#0B1F3A] dark:text-white">
                      {selectedOrder.otp_instruction}
                    </p>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        required
                        value={otpInput}
                        onChange={(e) => setOtpInput(e.target.value)}
                        placeholder="Code OTP"
                        className="klyo-input !min-h-[36px] !py-1 flex-1 font-mono"
                      />
                      <button type="submit" className="klyo-btn-primary !min-h-[36px] shrink-0">
                        Envoyer
                      </button>
                    </div>
                  </form>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  <RefreshButton
                    label="Vérifier"
                    onRefresh={() => handleRefresh(selectedOrder.order_ref)}
                  />
                  {selectedOrder.status === 'pending' && (
                    <button
                      type="button"
                      onClick={() => handleReplay(selectedOrder.order_ref)}
                      className="klyo-btn-secondary"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      Rejouer
                    </button>
                  )}
                  {selectedOrder.has_token && (
                    <button
                      type="button"
                      onClick={() => handleViewToken(selectedOrder.order_ref)}
                      className="klyo-btn-primary !min-h-[38px]"
                    >
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                      Afficher le code
                    </button>
                  )}
                </div>

                {tokenData && (
                  <div className="space-y-4">
                    <AlertBanner tone="success">
                      <p className="font-semibold mb-2">
                        Code déchiffré ({tokenData.code_kind === 'topup' ? 'Recharge' : 'Nouveau'})
                      </p>
                      <div className="flex items-center justify-between gap-2 bg-white dark:bg-[#0B1221] border border-emerald-200 dark:border-emerald-800/70 rounded-lg px-2.5 py-2">
                        <code className="text-xs font-mono font-semibold text-[#0B1F3A] dark:text-white break-all">
                          {tokenData.code}
                        </code>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(tokenData.code);
                            setCopied(true);
                            setTimeout(() => setCopied(false), 2000);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-emerald-900 dark:text-emerald-200 bg-emerald-100 dark:bg-emerald-900/50 rounded-md shrink-0"
                        >
                          {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          {copied ? 'Copié' : 'Copier'}
                        </button>
                      </div>
                    </AlertBanner>
                    <ClientTicketShare
                      compact
                      planName={tokenData.plan_name}
                      code={tokenData.code}
                      codeKind={tokenData.code_kind}
                      orderRef={tokenData.order_ref}
                      defaultCustomerName={selectedOrder.customer_ref || null}
                    />
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </aside>
      </div>
    </div>
  );
}
