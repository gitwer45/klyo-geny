import { useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, ExternalLink, KeyRound, ShieldCheck, Users } from 'lucide-react';
import { apiFetch, ApiError } from '../../api/client';
import { buildWhatsAppShareUrl } from '../../shared/genyRules';
import type { ResellerPricingMode, UserAccount } from '../../shared/types';
import { AccountStatusLabel, formatUnixDate, formatXaf } from '../common/StatusBadge';
import { AlertBanner, EmptyState, PageBanner, TableSkeleton } from '../common/SurfacePrimitives';

interface ResellerWithStats extends UserAccount {
  stats: {
    total_orders: number;
    succeeded_orders: number;
    total_paid_xaf: number;
  };
}

export function ResellersView() {
  const [resellers, setResellers] = useState<ResellerWithStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [tier, setTier] = useState('Standard');
  const [pricingMode, setPricingMode] = useState<ResellerPricingMode>('custom_within_bounds');
  const [markupXaf, setMarkupXaf] = useState('0');
  const [allowCustomPrice, setAllowCustomPrice] = useState(true);
  const [allowWallet, setAllowWallet] = useState(false);
  const [lockedPhone, setLockedPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [resettingId, setResettingId] = useState<number | null>(null);
  const [generatedCredentials, setGeneratedCredentials] = useState<{
    name: string;
    email: string;
    phone?: string;
    code?: string;
    password: string;
    actionLabel: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const res = await apiFetch<{ resellers: ResellerWithStats[] }>('/api/admin/resellers');
      setResellers(res.resellers);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erreur de chargement.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await apiFetch<{ reseller: UserAccount; generated_password: string }>('/api/admin/resellers', {
        method: 'POST',
        body: {
          name,
          email,
          phone,
          tier,
          pricing_policy: {
            mode: pricingMode,
            markup_xaf: Number(markupXaf || 0),
            allow_custom_price: allowCustomPrice,
            allow_clients_module: true,
            allow_wallet: allowWallet,
            locked_payment_phone: lockedPhone.trim(),
          },
        },
      });
      setGeneratedCredentials({
        name: res.reseller.name,
        email: res.reseller.email,
        phone: res.reseller.phone,
        code: res.reseller.reseller_profile?.reseller_code,
        password: res.generated_password,
        actionLabel: 'Compte revendeur créé avec mot de passe unique',
      });
      setCopiedCreds(false);
      setName('');
      setEmail('');
      setPhone('');
      setLockedPhone('');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Création impossible.');
    } finally {
      setSaving(false);
    }
  }

  async function handleResetPassword(r: ResellerWithStats) {
    setError(null);
    setResettingId(r.id);
    try {
      const res = await apiFetch<{ email: string; name: string; generated_password: string }>(
        `/api/admin/resellers/${r.id}/reset-password`,
        { method: 'POST' }
      );
      setGeneratedCredentials({
        name: res.name,
        email: res.email,
        phone: r.phone,
        code: r.reseller_profile?.reseller_code,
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
      `Bonjour ${generatedCredentials.name}, voici vos accès KLYO :`,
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

  async function toggleStatus(r: ResellerWithStats) {
    const next = r.status === 'active' ? 'suspended' : 'active';
    await apiFetch(`/api/admin/resellers/${r.id}`, {
      method: 'PUT',
      body: { status: next },
    });
    await load();
  }

  return (
    <div className="space-y-5 klyo-view-enter">
      <PageBanner
        icon={Users}
        title="Gestion des revendeurs"
        subtitle="Créez des comptes revendeurs, définissez leur politique tarifaire et contrôlez leurs accès."
        action={
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {resellers.length} compte(s)
          </span>
        }
      />

      {generatedCredentials && (
        <AlertBanner tone="success">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="font-semibold">
                {generatedCredentials.actionLabel} — {generatedCredentials.name}
                {generatedCredentials.code ? ` (${generatedCredentials.code})` : ''}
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
                Copiez ce mot de passe maintenant pour le transmettre au revendeur (affiché une seule fois).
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleCreate} className="lg:col-span-4 klyo-panel p-5 sm:p-6 space-y-4">
          <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white border-b border-slate-100 dark:border-slate-800/80 pb-3.5">
            Créer un revendeur
          </h2>
          {error && <AlertBanner tone="error">{error}</AlertBanner>}

          <div>
            <label htmlFor="res-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Nom / Raison sociale
            </label>
            <input
              id="res-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="klyo-input"
            />
          </div>
          <div>
            <label htmlFor="res-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Email de connexion
            </label>
            <input
              id="res-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="klyo-input"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="res-phone" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Téléphone
              </label>
              <input
                id="res-phone"
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="670000001"
                className="klyo-input font-mono"
              />
            </div>
            <div>
              <label htmlFor="res-tier" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Catégorie
              </label>
              <select
                id="res-tier"
                value={tier}
                onChange={(e) => setTier(e.target.value)}
                className="klyo-input"
              >
                <option value="Standard">Standard</option>
                <option value="Partenaire">Partenaire</option>
                <option value="Grossiste">Grossiste</option>
              </select>
            </div>
          </div>
          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#152036] px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300">
            <ShieldCheck className="w-4 h-4 text-[#1D4ED8] dark:text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Un <strong>mot de passe aléatoire unique</strong> (12 caractères) est généré automatiquement à la création.
            </span>
          </div>
          <div>
            <label htmlFor="res-mode" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Règle tarifaire
            </label>
            <select
              id="res-mode"
              value={pricingMode}
              onChange={(e) => setPricingMode(e.target.value as ResellerPricingMode)}
              className="klyo-input"
            >
              <option value="custom_within_bounds">Prix libre dans les bornes Geny</option>
              <option value="geny_default">Prix par défaut Geny / KLYO</option>
              <option value="fixed_markup">Majoration fixe sur prix fournisseur</option>
            </select>
          </div>
          {pricingMode === 'fixed_markup' && (
            <div>
              <label htmlFor="res-markup" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Majoration fixe (FCFA)
              </label>
              <input
                id="res-markup"
                type="number"
                min={0}
                value={markupXaf}
                onChange={(e) => setMarkupXaf(e.target.value)}
                className="klyo-input font-mono"
              />
            </div>
          )}
          <div className="space-y-2.5 pt-1">
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={allowCustomPrice}
                onChange={(e) => setAllowCustomPrice(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700 text-[#0B1F3A] dark:text-blue-500"
              />
              Autoriser l’ajustement du prix dans les bornes
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={allowWallet}
                onChange={(e) => setAllowWallet(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700 text-[#0B1F3A] dark:text-blue-500"
              />
              Activer le mode Wallet (en plus du Direct MoMo)
            </label>
          </div>
          <div>
            <label htmlFor="res-locked-phone" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Numéro Mobile Money verrouillé (optionnel)
            </label>
            <input
              id="res-locked-phone"
              type="text"
              value={lockedPhone}
              onChange={(e) => setLockedPhone(e.target.value)}
              placeholder="Saisie libre si vide"
              className="klyo-input font-mono"
            />
          </div>
          <button type="submit" disabled={saving} className="klyo-btn-primary w-full">
            {saving ? 'Création…' : 'Créer le compte revendeur'}
          </button>
        </form>

        <div className="lg:col-span-8 klyo-panel overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
              Réseau de revendeurs
            </h2>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              {resellers.length} compte(s)
            </span>
          </div>
          {loading ? (
            <TableSkeleton rows={5} />
          ) : resellers.length === 0 ? (
            <EmptyState
              icon={Users}
              title="Aucun revendeur créé"
              description="Ajoutez un premier compte revendeur pour démarrer la distribution."
            />
          ) : (
            <>
              {/* Mobile cards */}
              <div className="sm:hidden divide-y divide-slate-100 dark:divide-slate-800/80">
                {resellers.map((r) => (
                  <div key={r.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-[#0B1F3A] dark:text-white truncate">{r.name}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{r.email}</p>
                      </div>
                      <AccountStatusLabel status={r.status} />
                    </div>
                    <div className="flex items-center justify-between text-xs pt-1">
                      <span className="font-mono text-slate-500 dark:text-slate-400">
                        {r.reseller_profile?.reseller_code} · {r.stats.succeeded_orders}/{r.stats.total_orders} cmd
                      </span>
                      <span className="font-mono font-semibold text-[#0B1F3A] dark:text-white tabular-nums">
                        {formatXaf(r.stats.total_paid_xaf)}
                      </span>
                    </div>
                    <div className="flex items-center justify-end gap-3">
                      <button
                        type="button"
                        disabled={resettingId === r.id}
                        onClick={() => handleResetPassword(r)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:text-[#0B1F3A] dark:hover:text-white py-1 transition-colors"
                      >
                        <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                        {resettingId === r.id ? 'Génération…' : 'Nouveau mot de passe'}
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleStatus(r)}
                        className="text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 hover:text-[#0B1F3A] dark:hover:text-blue-300 py-1 transition-colors"
                      >
                        {r.status === 'active' ? 'Suspendre' : 'Réactiver'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="klyo-table-head">
                      <th className="py-2.5 px-4">Revendeur</th>
                      <th className="py-2.5 px-4">Code</th>
                      <th className="py-2.5 px-4 text-right">Commandes</th>
                      <th className="py-2.5 px-4 text-right">Payé Geny</th>
                      <th className="py-2.5 px-4">Statut</th>
                      <th className="py-2.5 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                    {resellers.map((r) => (
                      <tr key={r.id} className="klyo-row-hover">
                        <td className="py-3.5 px-4">
                          <p className="font-medium text-[#0B1F3A] dark:text-white">{r.name}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {r.email} · Inscrit le {formatUnixDate(r.created_at)}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 font-mono text-xs text-slate-700 dark:text-slate-300">
                          {r.reseller_profile?.reseller_code}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                          {r.stats.succeeded_orders}/{r.stats.total_orders}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-xs font-semibold text-[#0B1F3A] dark:text-white tabular-nums">
                          {formatXaf(r.stats.total_paid_xaf)}
                        </td>
                        <td className="py-3.5 px-4">
                          <AccountStatusLabel status={r.status} />
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center gap-3">
                            <button
                              type="button"
                              disabled={resettingId === r.id}
                              onClick={() => handleResetPassword(r)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-[#0B1F3A] dark:hover:text-white whitespace-nowrap transition-colors"
                            >
                              <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                              {resettingId === r.id ? 'Génération…' : 'Nouveau MdP'}
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleStatus(r)}
                              className="text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 hover:text-[#0B1F3A] dark:hover:text-blue-300 whitespace-nowrap transition-colors"
                            >
                              {r.status === 'active' ? 'Suspendre' : 'Réactiver'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
