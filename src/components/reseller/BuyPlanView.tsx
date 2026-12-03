import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, CheckCircle2, Clock, Copy, Search, Wallet, XCircle } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { apiFetch, ApiError } from '../../api/client';
import { notifyBrowserPaymentConfirmed, playPaymentConfirmedChime } from '../../shared/notifyAudio';
import {
  computeEffectiveGenyPrice,
  detectOperatorFromPhone,
  filterPlansByCategory,
  formatDurationLabel,
  formatPlanPriceLabel,
  formatQuotaBytes,
  normalizeCameroonPhone,
  sanitizeCustomerRef,
} from '../../shared/genyRules';
import type {
  CodeLookupResult,
  DecryptedTokenRecord,
  GenyOperatorId,
  KlyoOrder,
  KlyoPlan,
  KlyoRealtimeEvent,
  PaymentMode,
  PlanCategoryFilter,
  ResellerCustomer,
  ResellerPricingPolicy,
} from '../../shared/types';
import { formatUnixDate, formatXaf, OrderStatusLabel } from '../common/StatusBadge';
import { ClientTicketShare } from '../common/ClientTicketShare';
import { CodeDevicesPanel } from '../common/CodeDevicesPanel';
import { OperatorLabel, OperatorMark } from '../common/KlyoLogo';
import { AlertBanner, EmptyState, RefreshButton } from '../common/SurfacePrimitives';

interface PlanWithPrice extends KlyoPlan {
  applicable_geny_price: number;
}

interface BuyPlanViewProps {
  defaultPhone?: string;
  walletBalanceXaf?: number;
  preselectedCustomer?: ResellerCustomer | null;
  onClearPreselectedCustomer?: () => void;
  preselectedTopupCode?: string | null;
  onClearPreselectedTopupCode?: () => void;
  onRefreshUser?: () => void;
  lastRealtimeEvent?: KlyoRealtimeEvent | null;
}

const CATEGORY_TABS: Array<{ id: PlanCategoryFilter; label: string }> = [
  { id: 'all', label: 'Tous' },
  { id: 'short', label: 'Court / Nuit' },
  { id: 'week', label: 'Semaine' },
  { id: 'month', label: 'Mensuel' },
  { id: 'unlimited', label: 'Illimité' },
];

export function BuyPlanView({
  defaultPhone,
  walletBalanceXaf = 0,
  preselectedCustomer,
  onClearPreselectedCustomer,
  preselectedTopupCode,
  onClearPreselectedTopupCode,
  onRefreshUser,
  lastRealtimeEvent,
}: BuyPlanViewProps) {
  const [plans, setPlans] = useState<PlanWithPrice[]>([]);
  const [policy, setPolicy] = useState<ResellerPricingPolicy | null>(null);
  const [customers, setCustomers] = useState<ResellerCustomer[]>([]);
  const [category, setCategory] = useState<PlanCategoryFilter>('all');
  const [selectedPlanId, setSelectedPlanId] = useState<string>('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [selectedClientName, setSelectedClientName] = useState<string>('');
  const [selectedClientPhone, setSelectedClientPhone] = useState<string>('');

  const [purchaseIntent, setPurchaseIntent] = useState<'new' | 'topup'>('new');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('direct');
  const [phone, setPhone] = useState(defaultPhone || '');
  const [operator, setOperator] = useState<GenyOperatorId>('mtn');
  const [autoDetectedOp, setAutoDetectedOp] = useState<GenyOperatorId | null>(null);
  const [payerName, setPayerName] = useState('');
  const [customerRef, setCustomerRef] = useState('');
  const [customPrice, setCustomPrice] = useState<string>('');
  const [declaredSalePrice, setDeclaredSalePrice] = useState<string>('');
  const [topupCode, setTopupCode] = useState('');
  const [lookupResult, setLookupResult] = useState<CodeLookupResult | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [checkingLookup, setCheckingLookup] = useState(false);

  const [loadingPlans, setLoadingPlans] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [activeOrder, setActiveOrder] = useState<KlyoOrder | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [otpSubmitting, setOtpSubmitting] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [tokenRecord, setTokenRecord] = useState<DecryptedTokenRecord | null>(null);
  const [copied, setCopied] = useState(false);
  const chimedOrderRef = useRef<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiFetch<{ plans: PlanWithPrice[]; pricing_policy: ResellerPricingPolicy }>('/api/reseller/plans'),
      apiFetch<{ customers: ResellerCustomer[] }>('/api/reseller/customers').catch(() => ({
        customers: [] as ResellerCustomer[],
      })),
    ])
      .then(([plansRes, customersRes]) => {
        setPlans(plansRes.plans);
        setPolicy(plansRes.pricing_policy);
        if (plansRes.pricing_policy?.locked_payment_phone?.trim()) {
          setPhone(plansRes.pricing_policy.locked_payment_phone.trim());
        }
        setCustomers(customersRes.customers);
        if (plansRes.plans.length > 0) {
          setSelectedPlanId(plansRes.plans[0].geny_plan_id);
          setCustomPrice(String(plansRes.plans[0].applicable_geny_price));
        }
      })
      .finally(() => setLoadingPlans(false));
  }, []);

  useEffect(() => {
    if (!preselectedCustomer) return;
    setSelectedCustomerId(String(preselectedCustomer.id));
    setSelectedClientName(preselectedCustomer.full_name);
    setSelectedClientPhone(preselectedCustomer.phone);
    setCustomerRef(sanitizeCustomerRef(preselectedCustomer.full_name));
    onClearPreselectedCustomer?.();
  }, [preselectedCustomer, onClearPreselectedCustomer]);

  useEffect(() => {
    if (!preselectedTopupCode) return;
    setPurchaseIntent('topup');
    setTopupCode(preselectedTopupCode);
    setLookupResult(null);
    setLookupError(null);
    onClearPreselectedTopupCode?.();
  }, [preselectedTopupCode, onClearPreselectedTopupCode]);

  useEffect(() => {
    if (tokenRecord && activeOrder && chimedOrderRef.current !== activeOrder.order_ref) {
      chimedOrderRef.current = activeOrder.order_ref;
      playPaymentConfirmedChime();
      notifyBrowserPaymentConfirmed('Paiement KLYO confirmé', `Code ${tokenRecord.plan_name} prêt : ${tokenRecord.code}`);
    }
  }, [tokenRecord, activeOrder]);

  const filteredPlans = filterPlansByCategory(plans, category);
  const selectedPlan = plans.find((p) => p.geny_plan_id === selectedPlanId) || null;

  useEffect(() => {
    const norm = normalizeCameroonPhone(phone);
    if (norm.valid && selectedPlan) {
      const detected = detectOperatorFromPhone(norm.local9, selectedPlan.operators);
      if (detected) {
        setOperator(detected);
        setAutoDetectedOp(detected);
        return;
      }
    }
    setAutoDetectedOp(null);
  }, [phone, selectedPlan]);

  const syncActiveOrderFromServer = useCallback(async (orderRef: string) => {
    try {
      const res = await apiFetch<{ order: KlyoOrder }>(
        `/api/reseller/orders/${encodeURIComponent(orderRef)}/refresh`,
        { method: 'POST' }
      );
      setActiveOrder(res.order);
      if (res.order.status === 'succeeded' && res.order.has_token) {
        const tok = await apiFetch<DecryptedTokenRecord>(
          `/api/reseller/orders/${encodeURIComponent(res.order.order_ref)}/token`
        );
        setTokenRecord(tok);
      }
    } catch {
      // Keep graceful state
    }
  }, []);

  useEffect(() => {
    if (
      lastRealtimeEvent?.type === 'order.updated' &&
      activeOrder &&
      lastRealtimeEvent.order_ref === activeOrder.order_ref
    ) {
      syncActiveOrderFromServer(activeOrder.order_ref);
    }
  }, [lastRealtimeEvent, activeOrder, syncActiveOrderFromServer]);

  useEffect(() => {
    if (!activeOrder || activeOrder.status !== 'pending') return;
    const startTime = Date.now();
    const maxDurationMs = 5 * 60 * 1000; // 5 minutes max automatic waiting
    const timer = setInterval(() => {
      if (Date.now() - startTime > maxDurationMs) {
        clearInterval(timer);
        return;
      }
      syncActiveOrderFromServer(activeOrder.order_ref);
    }, 4000);
    return () => clearInterval(timer);
  }, [activeOrder, syncActiveOrderFromServer]);

  function handleSelectCategory(nextCat: PlanCategoryFilter) {
    setCategory(nextCat);
    const nextList = filterPlansByCategory(plans, nextCat);
    if (nextList.length > 0 && !nextList.some((p) => p.geny_plan_id === selectedPlanId)) {
      setSelectedPlanId(nextList[0].geny_plan_id);
      setCustomPrice(String(nextList[0].applicable_geny_price));
      if (!nextList[0].available_modes.includes(paymentMode)) {
        setPaymentMode('direct');
      }
    }
  }

  function handleSelectCustomer(customerIdStr: string) {
    setSelectedCustomerId(customerIdStr);
    if (!customerIdStr) {
      setSelectedClientName('');
      setSelectedClientPhone('');
      return;
    }
    const found = customers.find((c) => String(c.id) === customerIdStr);
    if (found) {
      setSelectedClientName(found.full_name);
      setSelectedClientPhone(found.phone);
      setCustomerRef(sanitizeCustomerRef(found.full_name));
    }
  }

  async function handleLookupCode() {
    setLookupError(null);
    setLookupResult(null);
    if (!topupCode.trim()) return;
    setCheckingLookup(true);
    try {
      const res = await apiFetch<CodeLookupResult>('/api/reseller/codes/lookup', {
        method: 'POST',
        body: { code: topupCode.trim() },
      });
      setLookupResult(res);
    } catch (err) {
      setLookupError(err instanceof ApiError ? err.message : 'Vérification impossible.');
    } finally {
      setCheckingLookup(false);
    }
  }

  async function handleSubmitOrder(e: FormEvent) {
    e.preventDefault();
    if (!selectedPlan) return;
    setSubmitError(null);
    setOtpError(null);
    setTokenRecord(null);
    setSubmitting(true);

    try {
      const body: Record<string, unknown> = {
        mode: paymentMode,
        plan_id: selectedPlan.geny_plan_id,
        phone: phone.trim(),
        operator,
        payer_name: payerName.trim(),
        customer_ref: customerRef.trim(),
      };
      if (policy?.allow_custom_price || policy?.mode === 'custom_within_bounds') {
        body.customer_price = Number(customPrice);
      }
      if (declaredSalePrice.trim() !== '') {
        body.reseller_declared_sale_price = Number(declaredSalePrice);
      }
      if (purchaseIntent === 'topup' && topupCode.trim() !== '') {
        body.topup_code = topupCode.trim();
      }

      const res = await apiFetch<{ order: KlyoOrder; warning?: string }>('/api/reseller/orders', {
        method: 'POST',
        body,
      });
      setActiveOrder(res.order);
      if (paymentMode === 'wallet') {
        onRefreshUser?.();
      }

      if (res.order.status === 'succeeded' && res.order.has_token) {
        const tok = await apiFetch<DecryptedTokenRecord>(
          `/api/reseller/orders/${encodeURIComponent(res.order.order_ref)}/token`
        );
        setTokenRecord(tok);
      }
    } catch (err) {
      if (err instanceof ApiError && err.data?.order) {
        setActiveOrder(err.data.order as unknown as KlyoOrder);
      }
      setSubmitError(err instanceof ApiError ? err.message : 'Erreur lors de la création de la commande.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitOtp(e: FormEvent) {
    e.preventDefault();
    if (!activeOrder) return;
    setOtpError(null);
    setOtpSubmitting(true);
    try {
      const res = await apiFetch<{ order: KlyoOrder }>(
        `/api/reseller/orders/${encodeURIComponent(activeOrder.order_ref)}/otp`,
        { method: 'POST', body: { otp: otpInput.trim() } }
      );
      setActiveOrder(res.order);
      if (res.order.status === 'succeeded' && res.order.has_token) {
        const tok = await apiFetch<DecryptedTokenRecord>(
          `/api/reseller/orders/${encodeURIComponent(res.order.order_ref)}/token`
        );
        setTokenRecord(tok);
      }
    } catch (err) {
      setOtpError(err instanceof ApiError ? err.message : 'OTP invalide.');
    } finally {
      setOtpSubmitting(false);
    }
  }

  function copyCode() {
    if (!tokenRecord) return;
    navigator.clipboard.writeText(tokenRecord.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  if (loadingPlans) {
    return (
      <div className="space-y-5">
        <div className="h-14 klyo-panel animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 h-96 klyo-panel animate-pulse" />
          <div className="lg:col-span-5 h-64 klyo-panel animate-pulse" />
        </div>
      </div>
    );
  }

  const priceEval = selectedPlan
    ? computeEffectiveGenyPrice(
        selectedPlan,
        policy,
        policy?.allow_custom_price || policy?.mode === 'custom_within_bounds'
          ? Number(customPrice || selectedPlan.applicable_geny_price)
          : null
      )
    : null;

  const declaredNumeric = declaredSalePrice.trim() !== '' ? Number(declaredSalePrice) : null;
  const estimatedProfit =
    priceEval && declaredNumeric !== null && !Number.isNaN(declaredNumeric)
      ? declaredNumeric - priceEval.customerPrice
      : null;

  const activePlanDetails = activeOrder
    ? plans.find((p) => p.geny_plan_id === activeOrder.geny_plan_id) || selectedPlan
    : selectedPlan;

  const step2State: 'done' | 'active' | 'error' | 'idle' = !activeOrder
    ? 'idle'
    : activeOrder.status === 'succeeded'
    ? 'done'
    : activeOrder.status === 'failed' || activeOrder.status === 'expired'
    ? 'error'
    : 'active';

  const step3State: 'done' | 'idle' =
    activeOrder?.status === 'succeeded' && (Boolean(tokenRecord) || activeOrder.has_token) ? 'done' : 'idle';

  return (
    <div className="space-y-5 klyo-view-enter">
      {/* Architectural 3-Step Flow Strip with dynamic visual state */}
      <div className="klyo-panel grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 dark:divide-slate-800/80 text-xs overflow-hidden">
        <div className="px-5 py-3 flex items-center justify-between gap-3 bg-[#EFF4FF]/45 dark:bg-blue-950/25">
          <div className="flex items-center gap-2.5">
            <span className="font-mono font-bold text-[#1D4ED8] dark:text-blue-400">01</span>
            <span className="font-semibold text-[#0B1F3A] dark:text-white">Choix du forfait</span>
          </div>
          {selectedPlan && (
            <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 truncate max-w-[130px]">
              {selectedPlan.name}
            </span>
          )}
        </div>
        <div
          className={`px-5 py-3 flex items-center justify-between gap-3 transition-colors ${
            step2State === 'active'
              ? 'bg-amber-50/60 dark:bg-amber-950/25'
              : step2State === 'done'
              ? 'bg-emerald-50/50 dark:bg-emerald-950/25'
              : step2State === 'error'
              ? 'bg-rose-50/50 dark:bg-rose-950/25'
              : ''
          }`}
        >
          <div className="flex items-center gap-2.5">
            <span className="font-mono font-bold text-[#1D4ED8] dark:text-blue-400">02</span>
            <span className="font-semibold text-[#0B1F3A] dark:text-white">
              {paymentMode === 'wallet' ? 'Débit Wallet instantané' : 'Paiement Mobile Money'}
            </span>
          </div>
          {step2State !== 'idle' && (
            <span
              className={`text-[11px] font-semibold ${
                step2State === 'done'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : step2State === 'error'
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              {step2State === 'done' ? 'Confirmé' : step2State === 'error' ? 'Échec' : 'En cours'}
            </span>
          )}
        </div>
        <div
          className={`px-5 py-3 flex items-center justify-between gap-3 transition-colors ${
            step3State === 'done' ? 'bg-emerald-50/50 dark:bg-emerald-950/25' : ''
          }`}
        >
          <div className="flex items-center gap-2.5">
            <span className="font-mono font-bold text-[#1D4ED8] dark:text-blue-400">03</span>
            <span className="font-semibold text-[#0B1F3A] dark:text-white">Code VPN &amp; ticket WhatsApp</span>
          </div>
          {step3State === 'done' && (
            <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">Livré</span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleSubmitOrder} className="lg:col-span-7 klyo-panel p-5 sm:p-6 space-y-6">
          {/* Header + Segmented Intent & Payment Mode */}
          <div className="space-y-4 border-b border-slate-100 dark:border-slate-800/80 pb-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">
                  Nouvelle commande
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {purchaseIntent === 'topup'
                    ? 'Recharge directe sur un code VPN existant.'
                    : 'Émission d’un nouveau code d’accès internet.'}
                </p>
              </div>

              {policy?.allow_wallet && selectedPlan?.available_modes.includes('wallet') && (
                <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 p-1 bg-[#F5F7FA] dark:bg-[#0B1221]">
                  {(['direct', 'wallet'] as PaymentMode[]).map((m) => {
                    const active = paymentMode === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setPaymentMode(m)}
                        className={`relative px-3 min-h-[34px] text-xs font-semibold rounded-lg whitespace-nowrap inline-flex items-center gap-1.5 transition-colors ${
                          active
                            ? 'text-[#0B1F3A] dark:text-white'
                            : 'text-slate-600 dark:text-slate-400 hover:text-[#0B1F3A] dark:hover:text-white'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="klyo-buy-payment-mode"
                            transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                            className="absolute inset-0 rounded-lg bg-white dark:bg-[#1E293B] shadow-xs"
                          />
                        )}
                        <span className="relative z-10 inline-flex items-center gap-1.5">
                          {m === 'wallet' && <Wallet className="w-3.5 h-3.5" aria-hidden="true" />}
                          {m === 'direct' ? 'Mobile Money Direct' : `Wallet (${formatXaf(walletBalanceXaf)})`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#F5F7FA] dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800">
              {([
                { id: 'new', label: 'Nouveau code' },
                { id: 'topup', label: 'Recharger un code' },
              ] as const).map((intent) => {
                const active = purchaseIntent === intent.id;
                return (
                  <button
                    key={intent.id}
                    type="button"
                    onClick={() => {
                      if (intent.id === 'new') {
                        setPurchaseIntent('new');
                        setTopupCode('');
                        setLookupResult(null);
                        setLookupError(null);
                      } else {
                        setPurchaseIntent('topup');
                      }
                    }}
                    className={`relative min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                      active
                        ? 'text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:text-[#0B1F3A] dark:hover:text-white'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="klyo-buy-intent"
                        transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                        className="absolute inset-0 rounded-lg bg-[#0B1F3A] dark:bg-[#2563EB] shadow-xs"
                      />
                    )}
                    <span className="relative z-10">{intent.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {submitError && <AlertBanner tone="error">{submitError}</AlertBanner>}

          {/* Topup Lookup Section */}
          <AnimatePresence initial={false}>
            {purchaseIntent === 'topup' && (
              <motion.div
                key="topup-lookup"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-3 border-b border-slate-100 dark:border-slate-800/80 pb-5"
              >
                <label htmlFor="buy-topup-code" className="block text-xs font-semibold text-[#0B1F3A] dark:text-white">
                  Code à recharger
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="buy-topup-code"
                    type="text"
                    required
                    value={topupCode}
                    onChange={(e) => {
                      setTopupCode(e.target.value);
                      if (lookupResult) setLookupResult(null);
                      if (lookupError) setLookupError(null);
                    }}
                    placeholder="GENY-…"
                    className="klyo-input flex-1 font-mono"
                  />
                  <button
                    type="button"
                    onClick={handleLookupCode}
                    disabled={checkingLookup || !topupCode.trim()}
                    className="klyo-btn-secondary shrink-0"
                  >
                    <Search className="w-3.5 h-3.5" aria-hidden="true" />
                    {checkingLookup ? 'Vérification…' : 'Vérifier'}
                  </button>
                </div>
                {lookupError && <p className="text-xs text-rose-700 dark:text-rose-400">{lookupError}</p>}
                {lookupResult && (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 text-xs text-slate-700 dark:text-slate-300 space-y-1.5 bg-[#F8FAFC] dark:bg-[#152036]">
                    <p className="font-semibold text-[#0B1F3A] dark:text-white">
                      {lookupResult.balance.plan_name} · {lookupResult.balance.status}
                    </p>
                    <p>
                      Restant : {formatQuotaBytes(lookupResult.balance.remaining_bytes)} · Expire :{' '}
                      {formatUnixDate(lookupResult.balance.expires_at)}
                    </p>
                    <CodeDevicesPanel
                      devicesOnline={lookupResult.balance.devices_online}
                      deviceLimit={lookupResult.balance.device_limit}
                      devices={lookupResult.balance.devices}
                    />
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Step 1: Plans Grid */}
          <div className="space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-semibold text-[#0B1F3A] dark:text-white">
                1. Sélectionnez un forfait ({filteredPlans.length})
              </label>
              <div
                className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#F5F7FA] dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800"
                role="tablist"
                aria-label="Filtrer les forfaits par catégorie"
              >
                {CATEGORY_TABS.map((tab) => {
                  const active = category === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => handleSelectCategory(tab.id)}
                      className={`relative px-2.5 min-h-[32px] py-1 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                        active
                          ? 'text-[#0B1F3A] dark:text-white'
                          : 'text-slate-600 dark:text-slate-400 hover:text-[#0B1F3A] dark:hover:text-white'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="klyo-buy-category"
                          transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                          className="absolute inset-0 rounded-lg bg-white dark:bg-[#1E293B] shadow-xs"
                        />
                      )}
                      <span className="relative z-10">{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {filteredPlans.length === 0 ? (
              <EmptyState title="Aucun forfait dans cette catégorie" />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {filteredPlans.map((plan) => {
                  const selected = plan.geny_plan_id === selectedPlanId;
                  const boundsLabel =
                    plan.customer_price_max === 0
                      ? 'Découverte gratuit'
                      : `${new Intl.NumberFormat('fr-FR').format(plan.customer_price_min)} – ${new Intl.NumberFormat('fr-FR').format(plan.customer_price_max)} F`;
                  return (
                    <motion.button
                      key={plan.geny_plan_id}
                      type="button"
                      whileTap={{ scale: 0.99 }}
                      onClick={() => {
                        setSelectedPlanId(plan.geny_plan_id);
                        setCustomPrice(String(plan.applicable_geny_price));
                        if (!plan.available_modes.includes(paymentMode)) {
                          setPaymentMode('direct');
                        }
                      }}
                      className={`text-left p-4 rounded-2xl border transition-colors ${
                        selected
                          ? 'border-[#0B1F3A] dark:border-blue-500 bg-[#F5F8FF] dark:bg-blue-950/35 shadow-[0_0_0_1px_#0B1F3A] dark:shadow-[0_0_0_1px_#3B82F6]'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] hover:border-slate-400 dark:hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            {selected && (
                              <CheckCircle2 className="w-4 h-4 text-[#0B1F3A] dark:text-blue-400 shrink-0" aria-hidden="true" />
                            )}
                            <span className="text-sm font-bold text-[#0B1F3A] dark:text-white leading-snug truncate">
                              {plan.name}
                            </span>
                          </div>
                        </div>
                        <span className="text-[15px] font-mono font-bold text-[#0B1F3A] dark:text-white tabular-nums whitespace-nowrap shrink-0">
                          {formatPlanPriceLabel(plan.applicable_geny_price)}
                        </span>
                      </div>

                      <div className="mt-3 grid grid-cols-2 border border-slate-200/80 dark:border-slate-800 rounded-xl divide-x divide-slate-200/80 dark:divide-slate-800 bg-white/80 dark:bg-[#152036]/80 text-[11px]">
                        <div className="px-2.5 py-1.5">
                          <span className="text-slate-400 dark:text-slate-400 block">Volume</span>
                          <span className="font-mono font-semibold text-[#0B1F3A] dark:text-slate-100 tabular-nums">
                            {formatQuotaBytes(plan.quota_bytes)}
                          </span>
                        </div>
                        <div className="px-2.5 py-1.5">
                          <span className="text-slate-400 dark:text-slate-400 block">Validité</span>
                          <span className="font-semibold text-[#0B1F3A] dark:text-slate-100">
                            {formatDurationLabel(plan.duration_value, plan.duration_unit)}
                          </span>
                        </div>
                      </div>

                      <div className="mt-2.5 pt-2 border-t border-slate-200/60 dark:border-slate-800/80 flex items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                        <span>Fourn. {new Intl.NumberFormat('fr-FR').format(plan.wholesale_price)} F</span>
                        <span>{boundsLabel}</span>
                      </div>
                    </motion.button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Step 2: Phone & Operator Selector */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div>
              <label htmlFor="buy-phone" className="block text-xs font-semibold text-[#0B1F3A] dark:text-white mb-1.5">
                2. Numéro Mobile Money
              </label>
              <input
                id="buy-phone"
                type="text"
                required
                disabled={Boolean(policy?.locked_payment_phone?.trim())}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="670000001 ou 237690000001"
                className="klyo-input font-mono"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                {policy?.locked_payment_phone?.trim()
                  ? 'Numéro verrouillé par votre administrateur.'
                  : 'Reçoit la demande de validation USSD / OTP.'}
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="block text-xs font-semibold text-[#0B1F3A] dark:text-white">Opérateur</span>
                {autoDetectedOp && (
                  <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                    Détecté auto.
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {(['mtn', 'orange'] as GenyOperatorId[]).map((op) => {
                  const active = operator === op;
                  return (
                    <button
                      key={op}
                      type="button"
                      onClick={() => setOperator(op)}
                      className={`min-h-[44px] py-2 px-3 rounded-xl border transition-all flex items-center gap-2.5 text-left whitespace-nowrap ${
                        active
                          ? 'border-[#0B1F3A] dark:border-blue-500 bg-[#F5F8FF] dark:bg-blue-950/40 text-[#0B1F3A] dark:text-white shadow-[0_0_0_1px_#0B1F3A] dark:shadow-[0_0_0_1px_#3B82F6]'
                          : 'bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600'
                      }`}
                    >
                      <OperatorMark operator={op} size="md" />
                      <span className="text-xs font-semibold">
                        {op === 'mtn' ? 'MTN MoMo' : 'Orange Money'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {customers.length > 0 && (
            <div>
              <label htmlFor="buy-customer-picker" className="block text-xs font-semibold text-[#0B1F3A] dark:text-white mb-1.5">
                Client du carnet (optionnel)
              </label>
              <select
                id="buy-customer-picker"
                value={selectedCustomerId}
                onChange={(e) => handleSelectCustomer(e.target.value)}
                className="klyo-input"
              >
                <option value="">Saisie libre</option>
                {customers.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.full_name} — {c.phone}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="buy-geny-price" className="block text-xs font-semibold text-[#0B1F3A] dark:text-white mb-1.5">
                Montant transmis à Geny (FCFA)
              </label>
              <input
                id="buy-geny-price"
                type="number"
                required
                disabled={
                  selectedPlan?.customer_price_max === 0 ||
                  (!policy?.allow_custom_price && policy?.mode !== 'custom_within_bounds')
                }
                value={customPrice}
                min={selectedPlan?.customer_price_min}
                max={selectedPlan?.customer_price_max}
                onChange={(e) => setCustomPrice(e.target.value)}
                className="klyo-input font-mono"
              />
              {selectedPlan && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                  {selectedPlan.customer_price_max === 0
                    ? 'Forfait découverte gratuit'
                    : `Fourchette : ${new Intl.NumberFormat('fr-FR').format(selectedPlan.customer_price_min)} – ${new Intl.NumberFormat('fr-FR').format(selectedPlan.customer_price_max)} FCFA`}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="buy-declared-price" className="block text-xs font-semibold text-[#0B1F3A] dark:text-white mb-1.5">
                Prix de vente client (optionnel)
              </label>
              <input
                id="buy-declared-price"
                type="number"
                min={0}
                value={declaredSalePrice}
                onChange={(e) => setDeclaredSalePrice(e.target.value)}
                placeholder="FCFA"
                className="klyo-input font-mono"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Pour le calcul de votre marge nette.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="buy-payer-name" className="block text-xs font-semibold text-[#0B1F3A] dark:text-white mb-1.5">
                Nom du payeur (optionnel)
              </label>
              <input
                id="buy-payer-name"
                type="text"
                maxLength={80}
                value={payerName}
                onChange={(e) => setPayerName(e.target.value)}
                placeholder="Nom affiché"
                className="klyo-input"
              />
            </div>
            <div>
              <label htmlFor="buy-customer-ref" className="block text-xs font-semibold text-[#0B1F3A] dark:text-white mb-1.5">
                Référence client (optionnel)
              </label>
              <input
                id="buy-customer-ref"
                type="text"
                maxLength={30}
                value={customerRef}
                onChange={(e) => setCustomerRef(e.target.value)}
                placeholder="Ex. Client Douala"
                className="klyo-input"
              />
            </div>
          </div>

          {/* Pre-submit summary footer */}
          <div className="border-t border-slate-200 dark:border-slate-800 pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1 text-xs">
              {priceEval && selectedPlan && (
                <>
                  <div className="flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-400">
                    <OperatorLabel operator={operator} />
                    <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                    <span className="font-semibold text-[#0B1F3A] dark:text-white">{selectedPlan.name}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
                    <span className="text-slate-600 dark:text-slate-400">
                      Montant :{' '}
                      <strong className="text-[#0B1F3A] dark:text-white font-mono text-sm">
                        {formatPlanPriceLabel(priceEval.customerPrice)}
                      </strong>
                    </span>
                    {estimatedProfit !== null && (
                      <span
                        className={
                          estimatedProfit >= 0
                            ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                            : 'text-rose-700 dark:text-rose-400 font-semibold'
                        }
                      >
                        Marge : <span className="font-mono">{formatXaf(estimatedProfit)}</span>
                      </span>
                    )}
                  </div>
                </>
              )}
            </div>
            <button
              type="submit"
              disabled={submitting || !selectedPlan}
              className="klyo-btn-primary !min-h-[46px] !px-6 whitespace-nowrap shrink-0"
            >
              {submitting ? 'Envoi…' : 'Lancer le paiement'}
            </button>
          </div>
        </form>

        {/* Right panel: Live 3-step Progress, OTP, Token Delivery & WhatsApp Share */}
        <aside className="lg:col-span-5 lg:sticky lg:top-22 klyo-panel p-5 sm:p-6 space-y-5">
          <div className="border-b border-slate-100 dark:border-slate-800/80 pb-4 flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">
              Suivi en direct
            </h2>
            {activeOrder && (
              <RefreshButton
                variant="link"
                onRefresh={() => syncActiveOrderFromServer(activeOrder.order_ref)}
              />
            )}
          </div>

          <AnimatePresence mode="wait" initial={false}>
            {!activeOrder ? (
              <motion.div
                key="empty-order"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              >
                <EmptyState
                  title="Aucune commande en cours"
                  description="Sélectionnez un forfait et validez votre numéro Mobile Money pour recevoir votre code instantanément."
                />
              </motion.div>
            ) : (
              <motion.div
                key={activeOrder.order_ref}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-[#0B1F3A] dark:text-white">
                    {activeOrder.order_ref}
                  </span>
                  <OrderStatusLabel status={activeOrder.status} />
                </div>

                {/* Clean Architectural 3-Step Tracker */}
                <ol
                  className="grid grid-cols-3 border border-slate-200 dark:border-slate-800 rounded-xl divide-x divide-slate-200 dark:divide-slate-800 bg-[#F8FAFC] dark:bg-[#152036] text-[11px]"
                  aria-label="Progression de la commande"
                >
                  <li className="px-3 py-2.5 space-y-0.5">
                    <div className="flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>1. Demande</span>
                    </div>
                    <span className="text-slate-600 dark:text-slate-300 block">Envoyée</span>
                  </li>
                  <li className="px-3 py-2.5 space-y-0.5">
                    <div
                      className={`flex items-center gap-1 font-semibold ${
                        step2State === 'done'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : step2State === 'error'
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {step2State === 'done' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      ) : step2State === 'error' ? (
                        <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>2. Paiement</span>
                    </div>
                    <span className="text-slate-600 dark:text-slate-300 block">
                      {step2State === 'done'
                        ? 'Confirmé'
                        : step2State === 'error'
                        ? activeOrder.status === 'expired'
                          ? 'Expiré'
                          : 'Refusé'
                        : activeOrder.requires_otp
                        ? 'OTP requis'
                        : 'En attente'}
                    </span>
                  </li>
                  <li className="px-3 py-2.5 space-y-0.5">
                    <div
                      className={`flex items-center gap-1 font-semibold ${
                        step3State === 'done'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {step3State === 'done' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>3. Code</span>
                    </div>
                    <span className="text-slate-600 dark:text-slate-300 block">
                      {step3State === 'done' ? 'Livré' : 'En attente'}
                    </span>
                  </li>
                </ol>

                <dl className="grid grid-cols-2 gap-y-2.5 text-xs border-y border-slate-100 dark:border-slate-800/80 py-3">
                  <dt className="text-slate-500 dark:text-slate-400">Forfait</dt>
                  <dd className="text-[#0B1F3A] dark:text-white font-medium text-right">{activeOrder.plan_name}</dd>
                  <dt className="text-slate-500 dark:text-slate-400">Opérateur</dt>
                  <dd className="flex justify-end">
                    <OperatorLabel operator={activeOrder.operator} />
                  </dd>
                  <dt className="text-slate-500 dark:text-slate-400">Payeur</dt>
                  <dd className="text-[#0B1F3A] dark:text-slate-200 font-mono text-right">{activeOrder.payer_phone}</dd>
                  <dt className="text-slate-500 dark:text-slate-400">Montant</dt>
                  <dd className="text-[#0B1F3A] dark:text-white font-mono font-semibold text-right tabular-nums">
                    {formatPlanPriceLabel(activeOrder.customer_price_sent_to_geny)}
                  </dd>
                  {activeOrder.geny_reference && (
                    <>
                      <dt className="text-slate-500 dark:text-slate-400">Réf. Geny</dt>
                      <dd className="text-slate-700 dark:text-slate-300 font-mono text-right">
                        {activeOrder.geny_reference}
                      </dd>
                    </>
                  )}
                </dl>

                {activeOrder.status === 'pending' && !activeOrder.requires_otp && (
                  <AlertBanner tone="warning">
                    <p className="font-semibold">Validation attendue sur {activeOrder.payer_phone}</p>
                    <p className="mt-0.5">Confirmez la demande USSD. Le code s'affichera automatiquement ici en 1 étape (vérification auto pendant 5 min max).</p>
                  </AlertBanner>
                )}

                {activeOrder.status === 'pending' && activeOrder.requires_otp && (
                  <form
                    onSubmit={handleSubmitOtp}
                    className="border border-blue-200 dark:border-blue-800/70 bg-[#F4F7FF] dark:bg-blue-950/35 rounded-xl p-4 space-y-3"
                  >
                    <p className="text-xs font-semibold text-[#0B1F3A] dark:text-white">
                      Confirmation OTP requise
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300">{activeOrder.otp_instruction}</p>
                    {otpError && <p className="text-xs text-rose-700 dark:text-rose-400 font-medium">{otpError}</p>}
                    <div className="flex gap-2">
                      <input
                        type="text"
                        required
                        value={otpInput}
                        onChange={(e) => setOtpInput(e.target.value)}
                        placeholder="Code OTP"
                        aria-label="Code OTP de confirmation"
                        className="klyo-input !min-h-[38px] !py-1.5 flex-1 font-mono"
                      />
                      <button type="submit" disabled={otpSubmitting} className="klyo-btn-primary !min-h-[38px] shrink-0">
                        {otpSubmitting ? 'Envoi…' : 'Valider'}
                      </button>
                    </div>
                  </form>
                )}

                {(activeOrder.status === 'failed' || activeOrder.status === 'expired') && (
                  <AlertBanner tone="error">
                    <p className="font-semibold">
                      {activeOrder.status === 'failed' ? 'Paiement refusé' : 'Paiement expiré'}
                    </p>
                    <p className="mt-0.5">{activeOrder.failure_message || 'La transaction n’a pas abouti.'}</p>
                  </AlertBanner>
                )}

                {activeOrder.status === 'succeeded' && tokenRecord && (
                  <div className="space-y-4">
                    <AlertBanner tone="success">
                      <div className="flex items-center justify-between mb-2">
                        <span className="font-semibold">
                          Code VPN ({tokenRecord.code_kind === 'topup' ? 'Recharge' : 'Nouveau'})
                        </span>
                        <span className="text-[11px]">Sauvegardé</span>
                      </div>
                      <div className="flex items-center justify-between gap-2 bg-white dark:bg-[#0B1221] border border-emerald-200 dark:border-emerald-800/70 rounded-lg px-3 py-2">
                        <code className="text-sm font-mono font-semibold text-[#0B1F3A] dark:text-white break-all">
                          {tokenRecord.code}
                        </code>
                        <button
                          type="button"
                          onClick={copyCode}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-emerald-900 dark:text-emerald-200 bg-emerald-100 dark:bg-emerald-900/50 hover:bg-emerald-200 dark:hover:bg-emerald-900/80 rounded-md shrink-0 transition-colors"
                        >
                          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          {copied ? 'Copié' : 'Copier'}
                        </button>
                      </div>
                    </AlertBanner>

                    <ClientTicketShare
                      planName={tokenRecord.plan_name}
                      code={tokenRecord.code}
                      codeKind={tokenRecord.code_kind}
                      orderRef={tokenRecord.order_ref}
                      defaultCustomerName={selectedClientName || activeOrder.customer_ref || null}
                      defaultClientPhone={selectedClientPhone || null}
                      quotaLabel={activePlanDetails ? formatQuotaBytes(activePlanDetails.quota_bytes) : null}
                      durationLabel={
                        activePlanDetails
                          ? formatDurationLabel(activePlanDetails.duration_value, activePlanDetails.duration_unit)
                          : null
                      }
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
