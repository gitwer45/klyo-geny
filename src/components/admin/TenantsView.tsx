import { useEffect, useState, type FormEvent } from 'react';
import { Activity, AlertTriangle, Building2, Check, CheckCircle2, Copy, ExternalLink, KeyRound, ShieldCheck } from 'lucide-react';
import { apiFetch, ApiError } from '../../api/client';
import { buildWhatsAppShareUrl } from '../../shared/genyRules';
import type { UserAccount } from '../../shared/types';
import { AccountStatusLabel, formatXaf } from '../common/StatusBadge';
import { AlertBanner, EmptyState, PageBanner, RefreshButton, TableSkeleton } from '../common/SurfacePrimitives';

interface TenantWithStats extends UserAccount {
  stats: {
    resellers_count: number;
    total_orders: number;
    succeeded_orders: number;
    revenue_xaf: number;
    tenant_margin_xaf: number;
    failover_orders: number;
    available_balance_xaf: number;
  };
}

export function TenantsView({ currentUserRole }: { currentUserRole: string }) {
  const isSuper = currentUserRole === 'super_admin';
  const [tenants, setTenants] = useState<TenantWithStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [tenantType, setTenantType] = useState<'distributor' | 'partner_admin'>('distributor');
  const [name, setName] = useState('');
  const [brandName, setBrandName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [markupXaf, setMarkupXaf] = useState('0');
  const [allowWallet, setAllowWallet] = useState(false);
  const [externalBaseUrl, setExternalBaseUrl] = useState('https://geny.pagnol.xyz/api/v1/partner');
  const [externalApiKey, setExternalApiKey] = useState('');
  const [externalPayoutKey, setExternalPayoutKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [resettingId, setResettingId] = useState<number | null>(null);
  const [generatedCredentials, setGeneratedCredentials] = useState<{
    name: string;
    roleLabel: string;
    email: string;
    phone?: string;
    password: string;
    actionLabel: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  async function load(silent = false) {
    if (!silent) setLoading(true);
    try {
      const res = await apiFetch<{ tenants: TenantWithStats[] }>('/api/tenants');
      setTenants(res.tenants);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erreur de chargement.');
    } finally {
      if (!silent) setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setSaving(true);
    try {
      const effectiveType = isSuper ? tenantType : 'distributor';
      const res = await apiFetch<{ tenant: UserAccount; generated_password: string }>('/api/tenants', {
        method: 'POST',
        body: {
          tenant_type: effectiveType,
          name,
          brand_name: brandName || name,
          email,
          phone,
          markup_xaf: Number(markupXaf || 0),
          allow_wallet: allowWallet,
          ...(effectiveType === 'partner_admin'
            ? {
                external_base_url: externalBaseUrl,
                external_api_key: externalApiKey,
                external_payout_key: externalPayoutKey,
              }
            : {}),
        },
      });
      setGeneratedCredentials({
        name: res.tenant.tenant_config?.brand_name || res.tenant.name,
        roleLabel: res.tenant.role === 'partner_admin' ? 'Partenaire API' : 'Distributeur',
        email: res.tenant.email,
        phone: res.tenant.phone,
        password: res.generated_password,
        actionLabel: 'Espace créé avec mot de passe unique',
      });
      setCopiedCreds(false);
      setName('');
      setBrandName('');
      setEmail('');
      setPhone('');
      setExternalApiKey('');
      setExternalPayoutKey('');
      setFeedback('Espace partenaire/distributeur créé avec succès.');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Création impossible.');
    } finally {
      setSaving(false);
    }
  }

  async function handleResetPassword(t: TenantWithStats) {
    setError(null);
    setFeedback(null);
    setResettingId(t.id);
    try {
      const res = await apiFetch<{ email: string; name: string; generated_password: string }>(
        `/api/tenants/${t.id}/reset-password`,
        { method: 'POST' }
      );
      setGeneratedCredentials({
        name: t.tenant_config?.brand_name || res.name,
        roleLabel: t.role === 'partner_admin' ? 'Partenaire API' : 'Distributeur',
        email: res.email,
        phone: t.phone,
        password: res.generated_password,
        actionLabel: 'Nouveau mot de passe unique généré',
      });
      setCopiedCreds(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Réinitialisation impossible.');
    } finally {
      setResettingId(null);
    }
  }

  function buildCredsMessage() {
    if (!generatedCredentials) return '';
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return [
      `Bonjour, voici vos accès KLYO ${generatedCredentials.roleLabel} (${generatedCredentials.name}) :`,
      origin ? `Portail : ${origin}` : '',
      `Email : ${generatedCredentials.email}`,
      `Mot de passe temporaire : ${generatedCredentials.password}`,
      `Vous devrez choisir votre propre mot de passe à la première connexion.`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  async function copyCredentials() {
    if (!generatedCredentials) return;
    await navigator.clipboard.writeText(buildCredsMessage());
    setCopiedCreds(true);
    setTimeout(() => setCopiedCreds(false), 2000);
  }

  async function toggleStatus(t: TenantWithStats) {
    await apiFetch(`/api/tenants/${t.id}`, {
      method: 'PUT',
      body: { status: t.status === 'active' ? 'suspended' : 'active' },
    });
    await load();
  }

  async function toggleForcePrimary(t: TenantWithStats) {
    if (!t.tenant_config) return;
    await apiFetch(`/api/tenants/${t.id}`, {
      method: 'PUT',
      body: {
        force_primary_api: !t.tenant_config.force_primary_api,
        reset_failover: true,
      },
    });
    await load();
  }

  async function testPartnerApi(t: TenantWithStats) {
    setError(null);
    setFeedback(null);
    try {
      const res = await apiFetch<{ ok: boolean; error_message?: string; account_name?: string }>(
        `/api/tenants/${t.id}/test-api`,
        { method: 'POST' }
      );
      if (res.ok) {
        setFeedback(`Clé API de ${t.name} opérationnelle (${res.account_name || 'OK'}).`);
      } else {
        setError(`Échec clé API ${t.name} : ${res.error_message || 'Bascule automatique activée'}.`);
      }
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Test impossible.');
    }
  }

  return (
    <div className="space-y-6 klyo-view-enter">
      <PageBanner
        icon={Building2}
        title={isSuper ? 'Partenaires & Distributeurs' : 'Sous-distributeurs'}
        subtitle="Gérez les espaces en marque blanche, leurs marges et la bascule API partenaire."
        action={
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {tenants.length} espace(s)
          </span>
        }
      />

      {feedback && <AlertBanner tone="success">{feedback}</AlertBanner>}
      {generatedCredentials && (
        <AlertBanner tone="success">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="font-semibold">
                {generatedCredentials.actionLabel} — {generatedCredentials.name} ({generatedCredentials.roleLabel})
              </p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                <span>
                  Email : <code className="font-mono font-semibold">{generatedCredentials.email}</code>
                </span>
                <span>
                  Mot de passe unique :{' '}
                  <code className="font-mono font-bold px-2 py-0.5 rounded bg-white/80 dark:bg-[#0B1221] border border-emerald-200 dark:border-emerald-800">
                    {generatedCredentials.password}
                  </code>
                </span>
              </div>
              <p className="text-[11px] opacity-85">
                Copiez ce mot de passe maintenant pour le transmettre au responsable (affiché une seule fois).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={copyCredentials}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 transition-colors"
              >
                {copiedCreds ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedCreds ? 'Copié' : 'Copier les accès'}
              </button>
              <a
                href={buildWhatsAppShareUrl(buildCredsMessage(), generatedCredentials.phone)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0B1F3A] dark:bg-[#2563EB] text-white hover:opacity-90 transition-opacity"
              >
                WhatsApp
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
              <button
                type="button"
                onClick={() => setGeneratedCredentials(null)}
                className="px-2.5 py-1.5 rounded-lg text-xs font-medium hover:bg-emerald-200/50 dark:hover:bg-emerald-900/40 transition-colors"
              >
                Fermer
              </button>
            </div>
          </div>
        </AlertBanner>
      )}
      {error && <AlertBanner tone="error">{error}</AlertBanner>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleCreate} className="lg:col-span-4 klyo-panel p-5 sm:p-6 space-y-4">
          <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white border-b border-slate-100 dark:border-slate-800/80 pb-3.5">
            {isSuper ? 'Nouveau Distributeur / Partenaire' : 'Nouveau sous-distributeur'}
          </h2>

          {isSuper && (
            <div>
              <label htmlFor="ten-type" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Type d’espace
              </label>
              <select
                id="ten-type"
                value={tenantType}
                onChange={(e) => setTenantType(e.target.value as 'distributor' | 'partner_admin')}
                className="klyo-input"
              >
                <option value="distributor">Distributeur (sans clé API Geny)</option>
                <option value="partner_admin">Partenaire API externe (propre clé)</option>
              </select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="ten-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Responsable
              </label>
              <input
                id="ten-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="klyo-input"
              />
            </div>
            <div>
              <label htmlFor="ten-brand" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Enseigne
              </label>
              <input
                id="ten-brand"
                type="text"
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                placeholder="Marque blanche"
                className="klyo-input"
              />
            </div>
          </div>

          <div>
            <label htmlFor="ten-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Email de connexion
            </label>
            <input
              id="ten-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="klyo-input"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="ten-phone" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Téléphone
              </label>
              <input
                id="ten-phone"
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="6XXXXXXXX"
                className="klyo-input font-mono"
              />
            </div>
            <div>
              <label htmlFor="ten-markup" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Marge propre (FCFA)
              </label>
              <input
                id="ten-markup"
                type="number"
                min={0}
                value={markupXaf}
                onChange={(e) => setMarkupXaf(e.target.value)}
                className="klyo-input font-mono"
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#152036] px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300">
            <ShieldCheck className="w-4 h-4 text-[#1D4ED8] dark:text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Un <strong>mot de passe aléatoire unique</strong> (12 caractères) est généré automatiquement pour chaque distributeur ou partenaire.
            </span>
          </div>

          {isSuper && tenantType === 'partner_admin' && (
            <div className="border-t border-slate-100 dark:border-slate-800/80 pt-3.5 space-y-3">
              <p className="text-xs font-semibold text-[#0B1F3A] dark:text-white">
                Clés Geny du partenaire (chiffrées)
              </p>
              <div>
                <label htmlFor="ten-url" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  URL de base API
                </label>
                <input
                  id="ten-url"
                  type="url"
                  value={externalBaseUrl}
                  onChange={(e) => setExternalBaseUrl(e.target.value)}
                  className="klyo-input !min-h-[38px] !py-1.5 !text-xs font-mono"
                />
              </div>
              <div>
                <label htmlFor="ten-apikey" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Clé API Partenaire (gk_… / lk_…)
                </label>
                <input
                  id="ten-apikey"
                  type="password"
                  required={tenantType === 'partner_admin'}
                  value={externalApiKey}
                  onChange={(e) => setExternalApiKey(e.target.value)}
                  className="klyo-input !min-h-[38px] !py-1.5 !text-xs font-mono"
                />
              </div>
              <div>
                <label htmlFor="ten-paykey" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Clé de retrait dédiée (optionnelle)
                </label>
                <input
                  id="ten-paykey"
                  type="password"
                  value={externalPayoutKey}
                  onChange={(e) => setExternalPayoutKey(e.target.value)}
                  className="klyo-input !min-h-[38px] !py-1.5 !text-xs font-mono"
                />
              </div>
            </div>
          )}

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={allowWallet}
              onChange={(e) => setAllowWallet(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-700 text-[#0B1F3A] dark:text-blue-500"
            />
            Autoriser le mode Wallet pour cet espace
          </label>

          <button type="submit" disabled={saving} className="klyo-btn-primary w-full">
            {saving ? 'Création…' : 'Créer cet espace'}
          </button>
        </form>

        <div className="lg:col-span-8 klyo-panel overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
              Espaces Distributeurs &amp; Partenaires ({tenants.length})
            </h2>
            <RefreshButton variant="link" onRefresh={() => load(true)} />
          </div>
          {loading ? (
            <TableSkeleton rows={4} />
          ) : tenants.length === 0 ? (
            <EmptyState
              icon={Building2}
              title="Aucun distributeur ou partenaire"
              description="Créez un espace distributeur ou partenaire API pour étendre votre réseau."
            />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {tenants.map((t) => {
                const tc = t.tenant_config;
                const failover = Boolean(tc?.force_primary_api || tc?.failover_active);
                return (
                  <div key={t.id} className="p-5 flex flex-col gap-3.5 klyo-row-hover">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-white">
                            {tc?.brand_name || t.name}
                          </h3>
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            {t.role === 'partner_admin' ? 'Partenaire API' : 'Distributeur'}
                          </span>
                          <AccountStatusLabel status={t.status} />
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {t.name} · {t.email} · {t.stats.resellers_count} revendeur(s)
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {isSuper && t.role === 'partner_admin' && (
                          <>
                            <button
                              type="button"
                              onClick={() => testPartnerApi(t)}
                              className="klyo-btn-secondary !min-h-[34px] !px-2.5"
                            >
                              <Activity className="w-3.5 h-3.5" aria-hidden="true" />
                              Tester clé
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleForcePrimary(t)}
                              className={`min-h-[34px] px-2.5 py-1.5 text-xs font-semibold rounded-[10px] border transition-colors ${
                                failover
                                  ? 'bg-amber-50 border-amber-300 text-amber-900 dark:bg-amber-950/45 dark:border-amber-700/80 dark:text-amber-200'
                                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50 dark:bg-[#152036] dark:border-slate-700 dark:text-slate-200 dark:hover:bg-[#1D2B48]'
                              }`}
                            >
                              {tc?.force_primary_api ? 'Relâcher API principale' : 'Forcer sur mon API'}
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          disabled={resettingId === t.id}
                          onClick={() => handleResetPassword(t)}
                          className="klyo-btn-secondary !min-h-[34px] !px-2.5"
                        >
                          <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                          {resettingId === t.id ? 'Génération…' : 'Nouveau MdP'}
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleStatus(t)}
                          className="text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 hover:text-[#0B1F3A] dark:hover:text-blue-300 px-2 py-1.5 transition-colors"
                        >
                          {t.status === 'active' ? 'Suspendre' : 'Réactiver'}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs border-t border-slate-100 dark:border-slate-800/80 pt-3 tabular-nums">
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">Marge / forfait</span>
                        <strong className="font-mono text-[#0B1F3A] dark:text-white">
                          +{formatXaf(tc?.markup_xaf || 0)}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">Ventes réussies</span>
                        <strong className="font-mono text-[#0B1F3A] dark:text-white">
                          {t.stats.succeeded_orders} / {t.stats.total_orders}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">Volume encaissé</span>
                        <strong className="font-mono text-[#0B1F3A] dark:text-white">
                          {formatXaf(t.stats.revenue_xaf)}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">
                          {t.role === 'distributor' ? 'Solde disponible' : 'Routage API'}
                        </span>
                        {t.role === 'distributor' ? (
                          <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                            {formatXaf(t.stats.available_balance_xaf)}
                          </strong>
                        ) : failover ? (
                          <span className="inline-flex items-center gap-1 font-medium text-amber-800 dark:text-amber-300">
                            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                            Failover principal
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            Clé ({tc?.external_api_key_prefix || 'OK'})
                          </span>
                        )}
                      </div>
                    </div>

                    {tc?.failover_active && tc.failover_reason && (
                      <AlertBanner tone="warning">
                        Basculement automatique actif : {tc.failover_reason}
                      </AlertBanner>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
