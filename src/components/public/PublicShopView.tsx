import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, CheckCircle2, Clock, Copy, Download, ExternalLink, ShieldCheck, Smartphone, XCircle } from 'lucide-react';
import {
  buildWhatsAppShareUrl,
  detectOperatorFromPhone,
  formatDurationLabel,
  formatPlanPriceLabel,
  formatQuotaBytes,
  normalizeCameroonPhone,
} from '../../shared/genyRules';
import { notifyBrowserPaymentConfirmed, playPaymentConfirmedChime } from '../../shared/notifyAudio';
import { getSameOriginDownloadPath, triggerInPageDownload, type ClientDownloadKind } from '../../shared/downloadClient';
import type { AppDownloadsConfig, GenyOperatorId, GenyOperatorInfo, KlyoOrder } from '../../shared/types';
import { KlyoLogo, OperatorLabel, OperatorMark } from '../common/KlyoLogo';
import { ThemeToggle } from '../common/ThemeToggle';
import { AlertBanner } from '../common/SurfacePrimitives';

interface PublicPlan {
  geny_plan_id: string;
  name: string;
  quota_bytes: number | null;
  duration_value: number;
  duration_unit: 'hours' | 'days' | 'months';
  window: string | null;
  device_limit: number | null;
  operators: GenyOperatorInfo[];
  available_modes: string[];
  applicable_geny_price: number;
}

interface PublicOrderDto {
  order_ref: string;
  plan_name: string;
  operator: GenyOperatorId;
  payer_phone: string;
  amount_xaf: number;
  status: KlyoOrder['status'];
  requires_otp: boolean;
  otp_instruction: string;
  failure_message: string | null;
  created_at: number;
  updated_at: number;
  succeeded_at: number | null;
}

interface ShopResponse {
  shop: {
    reseller_code: string;
    reseller_name: string;
    brand_name: string;
    support_whatsapp: string;
    app_downloads: AppDownloadsConfig;
  };
  plans: PublicPlan[];
}

export function PublicShopView({ resellerCode }: { resellerCode: string }) {
  const [shopData, setShopData] = useState<ShopResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [phone, setPhone] = useState('');
  const [operator, setOperator] = useState<GenyOperatorId>('mtn');
  const [payerName, setPayerName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [activeOrder, setActiveOrder] = useState<PublicOrderDto | null>(null);
  const [shopAccessToken, setShopAccessToken] = useState<string | null>(null);
  const [deliveredToken, setDeliveredToken] = useState<string | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [otpSubmitting, setOtpSubmitting] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [downloadingKind, setDownloadingKind] = useState<ClientDownloadKind | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const chimedOrderRef = useRef<string | null>(null);

  async function handleInPageDownload(kind: ClientDownloadKind, version?: string) {
    setDownloadError(null);
    setDownloadingKind(kind);
    const res = await triggerInPageDownload(kind, version);
    setDownloadingKind(null);
    if (!res.ok) {
      setDownloadError(res.error);
    }
  }

  useEffect(() => {
    setLoading(true);
    fetch(`/api/public/shop/${encodeURIComponent(resellerCode)}`)
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json?.error || 'Boutique introuvable.');
        return json as ShopResponse;
      })
      .then((res) => {
        setShopData(res);
        if (res.plans.length > 0) {
          setSelectedPlanId(res.plans[0].geny_plan_id);
        }
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Boutique indisponible.');
      })
      .finally(() => setLoading(false));
  }, [resellerCode]);

  const selectedPlan = shopData?.plans.find((p) => p.geny_plan_id === selectedPlanId) || null;

  useEffect(() => {
    const norm = normalizeCameroonPhone(phone);
    if (norm.valid && selectedPlan) {
      const detected = detectOperatorFromPhone(norm.local9, selectedPlan.operators);
      if (detected) setOperator(detected);
    }
  }, [phone, selectedPlan]);

  useEffect(() => {
    if (deliveredToken && activeOrder && chimedOrderRef.current !== activeOrder.order_ref) {
      chimedOrderRef.current = activeOrder.order_ref;
      playPaymentConfirmedChime();
      notifyBrowserPaymentConfirmed('Code VPN prêt !', `Votre code ${activeOrder.plan_name} est affiché.`);
    }
  }, [deliveredToken, activeOrder]);

  const refreshOrder = useCallback(async (orderRef: string, accessToken: string) => {
    try {
      const r = await fetch(
        `/api/public/shop/${encodeURIComponent(resellerCode)}/orders/${encodeURIComponent(orderRef)}/refresh`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-shop-token': accessToken },
          body: JSON.stringify({ shop_access_token: accessToken }),
        }
      );
      if (!r.ok) return;
      const json = (await r.json()) as { order: PublicOrderDto; token: string | null };
      setActiveOrder(json.order);
      if (json.token) setDeliveredToken(json.token);
    } catch {
      // keep polling gracefully
    }
  }, [resellerCode]);

  useEffect(() => {
    if (!activeOrder || !shopAccessToken || activeOrder.status !== 'pending') return;
    const started = Date.now();
    const timer = window.setInterval(() => {
      if (Date.now() - started > 5 * 60 * 1000) {
        window.clearInterval(timer);
        return;
      }
      refreshOrder(activeOrder.order_ref, shopAccessToken);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [activeOrder, shopAccessToken, refreshOrder]);

  async function handleSubmitOrder(e: FormEvent) {
    e.preventDefault();
    if (!selectedPlan) return;
    setSubmitError(null);
    setOtpError(null);
    setDeliveredToken(null);
    setSubmitting(true);
    try {
      const r = await fetch(`/api/public/shop/${encodeURIComponent(resellerCode)}/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plan_id: selectedPlan.geny_plan_id,
          phone: phone.trim(),
          operator,
          payer_name: payerName.trim(),
        }),
      });
      const json = await r.json();
      if (json.order) setActiveOrder(json.order);
      if (json.shop_access_token) setShopAccessToken(json.shop_access_token);
      if (json.token) setDeliveredToken(json.token);
      if (!r.ok) {
        setSubmitError(json.error || 'Paiement impossible.');
      }
    } catch {
      setSubmitError('Impossible de joindre le serveur.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitOtp(e: FormEvent) {
    e.preventDefault();
    if (!activeOrder || !shopAccessToken) return;
    setOtpError(null);
    setOtpSubmitting(true);
    try {
      const r = await fetch(
        `/api/public/shop/${encodeURIComponent(resellerCode)}/orders/${encodeURIComponent(activeOrder.order_ref)}/otp`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-shop-token': shopAccessToken },
          body: JSON.stringify({ otp: otpInput.trim(), shop_access_token: shopAccessToken }),
        }
      );
      const json = await r.json();
      if (!r.ok) throw new Error(json?.error || 'Code OTP refusé.');
      if (json.order) setActiveOrder(json.order);
      if (json.token) setDeliveredToken(json.token);
    } catch (err) {
      setOtpError(err instanceof Error ? err.message : 'Erreur OTP.');
    } finally {
      setOtpSubmitting(false);
    }
  }

  function handleCopyToken() {
    if (!deliveredToken) return;
    navigator.clipboard.writeText(deliveredToken);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F4F6FA] dark:bg-[#080E1A] flex items-center justify-center p-6">
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Chargement de la boutique…</p>
      </div>
    );
  }

  if (loadError || !shopData) {
    return (
      <div className="min-h-screen bg-[#F4F6FA] dark:bg-[#080E1A] flex items-center justify-center p-6">
        <div className="max-w-md w-full klyo-panel p-6 space-y-4 text-center">
          <KlyoLogo size="md" />
          <AlertBanner tone="error">{loadError || 'Boutique introuvable.'}</AlertBanner>
        </div>
      </div>
    );
  }

  const { shop, plans } = shopData;
  const waSupportUrl = shop.support_whatsapp
    ? buildWhatsAppShareUrl(`Bonjour ${shop.reseller_name}, j'ai besoin d'aide sur votre boutique KLYO (${shop.reseller_code}).`, shop.support_whatsapp)
    : null;

  return (
    <div className="min-h-screen bg-[#F4F6FA] dark:bg-[#080E1A] text-[#0B1F3A] dark:text-slate-100 pb-14">
      <header className="sticky top-0 z-20 bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-xl border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <KlyoLogo size="sm" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#0B1F3A] dark:text-white truncate">{shop.brand_name}</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Boutique {shop.reseller_name} · {shop.reseller_code}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {waSupportUrl && (
              <a
                href={waSupportUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="klyo-btn-secondary !min-h-[36px] !px-3 !text-xs"
              >
                Support WhatsApp
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            )}
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        <div className="klyo-panel p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-display text-lg sm:text-xl font-bold text-[#0B1F3A] dark:text-white">
              Achetez votre accès VPN en 1 étape
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              Choisissez un forfait, payez par Mobile Money, votre code d’accès s’affiche automatiquement ici dès confirmation.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            Livraison instantanée
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form onSubmit={handleSubmitOrder} className="lg:col-span-7 klyo-panel p-5 sm:p-6 space-y-5">
            {submitError && <AlertBanner tone="error">{submitError}</AlertBanner>}

            <div className="space-y-3">
              <p className="text-xs font-semibold text-[#0B1F3A] dark:text-white">1. Choisissez votre forfait</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {plans.map((plan) => {
                  const selected = plan.geny_plan_id === selectedPlanId;
                  return (
                    <button
                      key={plan.geny_plan_id}
                      type="button"
                      onClick={() => setSelectedPlanId(plan.geny_plan_id)}
                      className={`text-left p-4 rounded-2xl border transition-all ${
                        selected
                          ? 'border-[#0B1F3A] dark:border-blue-500 bg-[#F5F8FF] dark:bg-blue-950/35 shadow-[0_0_0_1px_#0B1F3A] dark:shadow-[0_0_0_1px_#3B82F6]'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] hover:border-slate-400'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-sm font-bold text-[#0B1F3A] dark:text-white">{plan.name}</span>
                        <span className="font-mono text-sm font-bold text-[#1D4ED8] dark:text-blue-400 whitespace-nowrap">
                          {formatPlanPriceLabel(plan.applicable_geny_price)}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2">
                        {formatQuotaBytes(plan.quota_bytes)} · {formatDurationLabel(plan.duration_value, plan.duration_unit)}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-4 border-t border-slate-100 dark:border-slate-800 pt-4">
              <div>
                <label htmlFor="shop-phone" className="block text-xs font-semibold text-[#0B1F3A] dark:text-white mb-1.5">
                  2. Numéro Mobile Money (MTN ou Orange)
                </label>
                <input
                  id="shop-phone"
                  type="text"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Ex. 670000001"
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
                      className={`min-h-[44px] py-2 px-3 rounded-xl border flex items-center gap-2.5 text-left ${
                        active
                          ? 'border-[#0B1F3A] dark:border-blue-500 bg-[#F5F8FF] dark:bg-blue-950/40 text-[#0B1F3A] dark:text-white'
                          : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <OperatorMark operator={op} size="md" />
                      <span className="text-xs font-semibold">{op === 'mtn' ? 'MTN MoMo' : 'Orange Money'}</span>
                    </button>
                  );
                })}
              </div>

              <div>
                <label htmlFor="shop-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Votre nom (optionnel)
                </label>
                <input
                  id="shop-name"
                  type="text"
                  maxLength={60}
                  value={payerName}
                  onChange={(e) => setPayerName(e.target.value)}
                  placeholder="Ex. Jean"
                  className="klyo-input"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || !selectedPlan}
              className="klyo-btn-primary w-full !min-h-[46px]"
            >
              {submitting
                ? 'Initialisation du paiement…'
                : selectedPlan
                ? `Payer ${formatPlanPriceLabel(selectedPlan.applicable_geny_price)} et recevoir mon code`
                : 'Payer'}
            </button>
          </form>

          <aside className="lg:col-span-5 space-y-5">
            <div className="klyo-panel p-5 sm:p-6 space-y-4">
              <h2 className="font-display text-sm font-bold text-[#0B1F3A] dark:text-white border-b border-slate-100 dark:border-slate-800 pb-3">
                Votre code d’accès VPN
              </h2>

              {!activeOrder ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed py-4">
                  Validez le paiement à gauche puis confirmez sur votre téléphone : le code apparaîtra automatiquement ici sans quitter cette page.
                </p>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-semibold">{activeOrder.order_ref}</span>
                    <OperatorLabel operator={activeOrder.operator} />
                  </div>

                  {activeOrder.status === 'pending' && !activeOrder.requires_otp && (
                    <AlertBanner tone="warning">
                      <div className="flex items-center gap-2 font-semibold">
                        <Clock className="w-4 h-4 shrink-0" />
                        <span>Confirmez sur {activeOrder.payer_phone}</span>
                      </div>
                      <p className="mt-1">
                        Tapez votre code secret Mobile Money sur la fenêtre USSD. Votre code VPN s’affichera automatiquement (attente max 5 min).
                      </p>
                    </AlertBanner>
                  )}

                  {activeOrder.status === 'pending' && activeOrder.requires_otp && (
                    <form onSubmit={handleSubmitOtp} className="space-y-2.5 p-3.5 rounded-xl border border-blue-200 dark:border-blue-800 bg-[#F4F7FF] dark:bg-blue-950/35">
                      <p className="text-xs font-semibold">{activeOrder.otp_instruction || 'Saisissez le code OTP reçu'}</p>
                      {otpError && <p className="text-xs text-rose-700 dark:text-rose-400">{otpError}</p>}
                      <div className="flex gap-2">
                        <input
                          type="text"
                          required
                          value={otpInput}
                          onChange={(e) => setOtpInput(e.target.value)}
                          placeholder="Code OTP"
                          className="klyo-input !min-h-[38px] !py-1.5 flex-1 font-mono"
                        />
                        <button type="submit" disabled={otpSubmitting} className="klyo-btn-primary !min-h-[38px]">
                          Valider
                        </button>
                      </div>
                    </form>
                  )}

                  {(activeOrder.status === 'failed' || activeOrder.status === 'expired') && (
                    <AlertBanner tone="error">
                      <div className="flex items-center gap-2 font-semibold">
                        <XCircle className="w-4 h-4 shrink-0" />
                        <span>{activeOrder.status === 'expired' ? 'Paiement expiré' : 'Paiement refusé'}</span>
                      </div>
                      <p className="mt-1">{activeOrder.failure_message || 'Veuillez relancer une commande.'}</p>
                    </AlertBanner>
                  )}

                  {activeOrder.status === 'succeeded' && deliveredToken && (
                    <AlertBanner tone="success">
                      <div className="flex items-center gap-1.5 font-semibold mb-2">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Paiement confirmé · Votre code VPN</span>
                      </div>
                      <div className="flex items-center justify-between gap-2 bg-white dark:bg-[#0B1221] border border-emerald-200 dark:border-emerald-800 rounded-lg px-3 py-2.5">
                        <code className="text-sm font-mono font-bold text-[#0B1F3A] dark:text-white break-all">
                          {deliveredToken}
                        </code>
                        <button
                          type="button"
                          onClick={handleCopyToken}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-emerald-600 text-white rounded-md shrink-0"
                        >
                          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          {copied ? 'Copié' : 'Copier'}
                        </button>
                      </div>
                    </AlertBanner>
                  )}
                </div>
              )}
            </div>

            <div className="klyo-panel p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-[#1D4ED8] dark:text-blue-400" aria-hidden="true" />
                <h3 className="font-display text-xs font-bold text-[#0B1F3A] dark:text-white">
                  Applications de connexion
                </h3>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {shop.app_downloads.support_note}
              </p>
              {downloadError && <AlertBanner tone="error">{downloadError}</AlertBanner>}
              <div className="flex flex-wrap gap-2">
                {shop.app_downloads.android_apk_url && (
                  <a
                    href={getSameOriginDownloadPath('android')}
                    download
                    onClick={(e) => {
                      e.preventDefault();
                      void handleInPageDownload('android', shop.app_downloads.android_apk_version);
                    }}
                    className="klyo-btn-secondary !min-h-[36px] !text-xs"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {downloadingKind === 'android'
                      ? 'Préparation…'
                      : `Android (${shop.app_downloads.android_apk_version})`}
                  </a>
                )}
                {shop.app_downloads.windows_exe_url && (
                  <a
                    href={getSameOriginDownloadPath('windows')}
                    download
                    onClick={(e) => {
                      e.preventDefault();
                      void handleInPageDownload('windows', shop.app_downloads.windows_exe_version);
                    }}
                    className="klyo-btn-secondary !min-h-[36px] !text-xs"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {downloadingKind === 'windows'
                      ? 'Préparation…'
                      : `Windows (${shop.app_downloads.windows_exe_version})`}
                  </a>
                )}
              </div>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
