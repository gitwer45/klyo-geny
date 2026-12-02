import { useEffect, useState, type FormEvent } from 'react';
import { Activity, AlertTriangle, CheckCircle2, Database, HardDrive, Settings, ShieldCheck } from 'lucide-react';
import { apiFetch, ApiError } from '../../api/client';
import type {
  AppDownloadsConfig,
  GenyAccountSummary,
  GenyDiagnosticResult,
  ResilienceStatus,
} from '../../shared/types';
import { formatUnixDate, formatXaf } from '../common/StatusBadge';
import { QuotaProgressMeter } from '../common/FintechCharts';
import { AlertBanner, PageBanner } from '../common/SurfacePrimitives';

interface SettingsResponse {
  integration: {
    integration_mode: 'remote' | 'sandbox';
    base_url: string;
    key_prefix: string | null;
    livemode: boolean;
    webhook_secret_configured: boolean;
    encryption_key_persistent: boolean;
    suggested_webhook_url: string | null;
  };
  resilience: ResilienceStatus;
  account: GenyAccountSummary | null;
  app_downloads: AppDownloadsConfig;
}

export function ApiSettingsView() {
  const [data, setData] = useState<SettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [diagnostic, setDiagnostic] = useState<GenyDiagnosticResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);

  // Client App Downloads editor
  const [apkUrl, setApkUrl] = useState('');
  const [apkVersion, setApkVersion] = useState('');
  const [exeUrl, setExeUrl] = useState('');
  const [exeVersion, setExeVersion] = useState('');
  const [pdfUrl, setPdfUrl] = useState('');
  const [supportWhatsapp, setSupportWhatsapp] = useState('');
  const [supportNote, setSupportNote] = useState('');
  const [savingApps, setSavingApps] = useState(false);
  const [appsMsg, setAppsMsg] = useState<string | null>(null);
  const [appsErr, setAppsErr] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<SettingsResponse>('/api/admin/settings')
      .then((res) => {
        setData(res);
        setApkUrl(res.app_downloads.android_apk_url);
        setApkVersion(res.app_downloads.android_apk_version);
        setExeUrl(res.app_downloads.windows_exe_url);
        setExeVersion(res.app_downloads.windows_exe_version);
        setPdfUrl(res.app_downloads.guide_pdf_url);
        setSupportWhatsapp(res.app_downloads.support_whatsapp);
        setSupportNote(res.app_downloads.support_note);
      })
      .finally(() => setLoading(false));
  }, []);

  async function handleRunDiagnostic() {
    setTesting(true);
    setTestError(null);
    try {
      const res = await apiFetch<{ diagnostic: GenyDiagnosticResult }>('/api/admin/settings/test-connection', {
        method: 'POST',
      });
      setDiagnostic(res.diagnostic);
    } catch (err) {
      setTestError(err instanceof ApiError ? err.message : 'Diagnostic impossible.');
    } finally {
      setTesting(false);
    }
  }

  async function handleSaveAppDownloads(e: FormEvent) {
    e.preventDefault();
    setSavingApps(true);
    setAppsMsg(null);
    setAppsErr(null);
    try {
      const res = await apiFetch<{ app_downloads: AppDownloadsConfig }>('/api/admin/settings/app-downloads', {
        method: 'PUT',
        body: {
          android_apk_url: apkUrl,
          android_apk_version: apkVersion,
          windows_exe_url: exeUrl,
          windows_exe_version: exeVersion,
          guide_pdf_url: pdfUrl,
          support_whatsapp: supportWhatsapp,
          support_note: supportNote,
        },
      });
      setData((prev) => (prev ? { ...prev, app_downloads: res.app_downloads } : prev));
      setAppsMsg('Liens de téléchargement enregistrés pour revendeurs et bots.');
    } catch (err) {
      setAppsErr(err instanceof ApiError ? err.message : 'Sauvegarde impossible.');
    } finally {
      setSavingApps(false);
    }
  }

  if (loading || !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-64 klyo-panel animate-pulse" />
          <div className="h-64 klyo-panel animate-pulse" />
        </div>
        <div className="h-44 klyo-panel animate-pulse" />
      </div>
    );
  }

  const { integration, resilience, account } = data;

  return (
    <div className="space-y-6 klyo-view-enter">
      <PageBanner
        icon={Settings}
        title="Paramètres & Intégration Geny"
        subtitle="Diagnostiquez l’API partenaire, vérifiez le stockage et configurez les liens d’applications clients."
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <section className="klyo-panel p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800/80 pb-3.5">
            <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
              Configuration serveur Partner API
            </h2>
            <button
              type="button"
              disabled={testing}
              onClick={handleRunDiagnostic}
              className="klyo-btn-primary !min-h-[36px] whitespace-nowrap"
            >
              <Activity className="w-3.5 h-3.5" aria-hidden="true" />
              {testing ? 'Test…' : 'Tester la connexion'}
            </button>
          </div>
          <dl className="grid grid-cols-2 gap-y-3 text-xs">
            <dt className="text-slate-500 dark:text-slate-400">Mode d’intégration</dt>
            <dd className="text-right font-medium text-[#0B1F3A] dark:text-white">
              {integration.integration_mode === 'remote' ? 'API distante active' : 'Sandbox intégré'}
            </dd>
            <dt className="text-slate-500 dark:text-slate-400">Environnement</dt>
            <dd className="text-right font-mono text-[#0B1F3A] dark:text-white">
              {integration.livemode ? 'Production (live)' : 'Test (sandbox)'}
            </dd>
            <dt className="text-slate-500 dark:text-slate-400">Adresse de base</dt>
            <dd className="text-right font-mono text-slate-700 dark:text-slate-300 break-all">
              {integration.base_url}
            </dd>
            <dt className="text-slate-500 dark:text-slate-400">Préfixe clé API</dt>
            <dd className="text-right font-mono text-[#0B1F3A] dark:text-white">
              {integration.key_prefix || 'Sandbox'}
            </dd>
            <dt className="text-slate-500 dark:text-slate-400">Secret webhook</dt>
            <dd className="text-right text-[#0B1F3A] dark:text-slate-200">
              {integration.webhook_secret_configured ? 'Configuré' : 'Non configuré'}
            </dd>
            <dt className="text-slate-500 dark:text-slate-400">Chiffrement tokens</dt>
            <dd className="text-right text-[#0B1F3A] dark:text-slate-200">
              {integration.encryption_key_persistent ? 'Clé persistante' : 'Clé éphémère'}
            </dd>
          </dl>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800/80 pt-3">
            Les clés API et secrets HMAC restent strictement isolés côté serveur.
          </p>
        </section>

        <section className="klyo-panel p-5 sm:p-6 space-y-4">
          <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white border-b border-slate-100 dark:border-slate-800/80 pb-3.5">
            Compte partenaire (GET /account)
          </h2>
          {!account ? (
            <AlertBanner tone="error">Impossible de joindre le point de terminaison /account.</AlertBanner>
          ) : (
            <div className="space-y-4">
              <dl className="grid grid-cols-2 gap-y-3 text-xs">
                <dt className="text-slate-500 dark:text-slate-400">ID partenaire</dt>
                <dd className="text-right font-mono text-[#0B1F3A] dark:text-white">{account.id}</dd>
                <dt className="text-slate-500 dark:text-slate-400">Nom partenaire</dt>
                <dd className="text-right font-medium text-[#0B1F3A] dark:text-white">{account.name}</dd>
                <dt className="text-slate-500 dark:text-slate-400">Modes activés</dt>
                <dd className="text-right text-[#0B1F3A] dark:text-slate-200">
                  {account.modes.direct ? 'Direct' : ''}
                  {account.modes.direct && account.modes.wallet ? ' + ' : ''}
                  {account.modes.wallet ? 'Wallet' : ''}
                </dd>
                <dt className="text-slate-500 dark:text-slate-400">Solde earnings</dt>
                <dd className="text-right font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {formatXaf(account.balances.earnings)}
                </dd>
                <dt className="text-slate-500 dark:text-slate-400">Solde wallet</dt>
                <dd className="text-right font-mono font-semibold text-[#0B1F3A] dark:text-white tabular-nums">
                  {formatXaf(account.balances.wallet)}
                </dd>
                <dt className="text-slate-500 dark:text-slate-400">Rétention code</dt>
                <dd className="text-right font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                  {account.code_days} jours
                </dd>
              </dl>
              <div className="border-t border-slate-100 dark:border-slate-800/80 pt-3.5">
                <QuotaProgressMeter
                  label="Plafond direct / jour"
                  used={account.limits.direct_opened_today}
                  cap={account.limits.direct_daily_cap}
                />
              </div>
            </div>
          )}
        </section>
      </div>

      {testError && <AlertBanner tone="error">{testError}</AlertBanner>}

      {diagnostic && (
        <section className="klyo-panel p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800/80 pb-3.5">
            <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
              Diagnostic en direct
            </h2>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              {formatUnixDate(diagnostic.checked_at)} · {diagnostic.latency_ms} ms
            </span>
          </div>

          {diagnostic.error_message && <AlertBanner tone="error">{diagnostic.error_message}</AlertBanner>}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 divide-y md:divide-y-0 divide-slate-100 dark:divide-slate-800/80 md:gap-x-6 md:gap-y-4 text-xs">
            <DiagnosticItem
              ok={diagnostic.api_reachable}
              label="API joignable"
              detail={
                diagnostic.api_reachable
                  ? `HTTP OK en ${diagnostic.latency_ms} ms (${diagnostic.integration_mode})`
                  : 'Connexion impossible'
              }
            />
            <DiagnosticItem
              ok={diagnostic.direct_mode_enabled}
              label="Modes actifs"
              detail={
                diagnostic.direct_mode_enabled
                  ? `Direct (${diagnostic.direct_opened_today}/${diagnostic.direct_daily_cap})${diagnostic.wallet_mode_enabled ? ' + Wallet' : ''}`
                  : 'Désactivé sur le compte'
              }
            />
            <DiagnosticItem
              ok={diagnostic.plans_remote_count > 0 && diagnostic.plans_local_active_count > 0}
              label="Catalogue forfaits"
              detail={`${diagnostic.plans_remote_count} distant(s) · ${diagnostic.plans_local_active_count} actif(s)`}
            />
            <DiagnosticItem
              ok={diagnostic.webhook_configured && diagnostic.webhook_enabled}
              label="Webhook"
              detail={
                diagnostic.webhook_configured
                  ? diagnostic.webhook_enabled
                    ? `Actif (${diagnostic.webhook_url})`
                    : `Inactif (${diagnostic.webhook_url})`
                  : 'À configurer dans Webhooks'
              }
            />
            <DiagnosticItem
              ok={diagnostic.webhook_secret_configured}
              label="Secret HMAC"
              detail={diagnostic.webhook_secret_configured ? 'GENY_WEBHOOK_SECRET présent' : 'Manquant'}
            />
            <DiagnosticItem
              ok={diagnostic.encryption_key_persistent}
              label="Clé chiffrement"
              detail={
                diagnostic.encryption_key_persistent
                  ? 'TOKEN_ENCRYPTION_KEY persistante'
                  : 'Clé temporaire active'
              }
            />
          </div>
        </section>
      )}

      {/* Resilience & Storage Engine Panel */}
      <section className="klyo-panel overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
            Résilience API &amp; stockage
          </h2>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            {resilience.db_engine === 'postgresql' ? 'PostgreSQL' : 'SQLite local'}
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-100 dark:divide-slate-800/80 text-xs">
          <div className="p-5 space-y-1.5">
            <div className="flex items-center gap-2 text-[#0B1F3A] dark:text-white font-semibold">
              <Database className="w-4 h-4 text-[#1D4ED8] dark:text-blue-400" aria-hidden="true" />
              Base de données
            </div>
            <p className="text-slate-500 dark:text-slate-400">
              {resilience.db_engine === 'postgresql'
                ? 'Connecté à PostgreSQL.'
                : 'Mode SQLite local.'}
            </p>
          </div>
          <div className="p-5 space-y-1.5">
            <div className="flex items-center gap-2 text-[#0B1F3A] dark:text-white font-semibold">
              <HardDrive className="w-4 h-4 text-[#1D4ED8] dark:text-blue-400" aria-hidden="true" />
              Cache disque catalogue (7j)
            </div>
            <p className="text-slate-500 dark:text-slate-400 tabular-nums">
              {resilience.catalog_cache_exists
                ? `${resilience.catalog_cache_plans_count} forfait(s) · ${Math.round((resilience.catalog_cache_age_sec || 0) / 60)} min`
                : 'Initialisé à la prochaine synchro.'}
            </p>
          </div>
          <div className="p-5 space-y-1.5">
            <div className="flex items-center gap-2 text-[#0B1F3A] dark:text-white font-semibold">
              <ShieldCheck className="w-4 h-4 text-[#1D4ED8] dark:text-blue-400" aria-hidden="true" />
              Disjoncteur 429/401
            </div>
            <p className="text-slate-500 dark:text-slate-400">
              <strong className="text-[#0B1F3A] dark:text-white">
                {resilience.circuit_state === 'closed'
                  ? 'Nominal'
                  : resilience.circuit_state === 'rate_limited'
                  ? 'Temporisation 429'
                  : 'Secours ouvert'}
              </strong>
              {' · '}Échecs : {resilience.consecutive_failures}
            </p>
          </div>
        </div>
      </section>

      {/* Client Applications Links Configuration */}
      <form onSubmit={handleSaveAppDownloads} className="klyo-panel p-5 sm:p-6 space-y-4">
        <div className="border-b border-slate-100 dark:border-slate-800/80 pb-3.5">
          <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
            Applications clients (APK, EXE, PDF)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Liens diffusés aux revendeurs et bots Telegram.
          </p>
        </div>
        {appsErr && <AlertBanner tone="error">{appsErr}</AlertBanner>}
        {appsMsg && <AlertBanner tone="success">{appsMsg}</AlertBanner>}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="app-apk-url" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Lien Android (.apk)
            </label>
            <input
              id="app-apk-url"
              type="url"
              value={apkUrl}
              onChange={(e) => setApkUrl(e.target.value)}
              placeholder="https://downloads.domaine.com/app.apk"
              className="klyo-input font-mono"
            />
          </div>
          <div>
            <label htmlFor="app-apk-ver" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Version Android
            </label>
            <input
              id="app-apk-ver"
              type="text"
              value={apkVersion}
              onChange={(e) => setApkVersion(e.target.value)}
              placeholder="ex. v2.4.1"
              className="klyo-input font-mono"
            />
          </div>
          <div>
            <label htmlFor="app-exe-url" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Lien Windows (.exe)
            </label>
            <input
              id="app-exe-url"
              type="url"
              value={exeUrl}
              onChange={(e) => setExeUrl(e.target.value)}
              placeholder="https://downloads.domaine.com/setup.exe"
              className="klyo-input font-mono"
            />
          </div>
          <div>
            <label htmlFor="app-exe-ver" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Version Windows
            </label>
            <input
              id="app-exe-ver"
              type="text"
              value={exeVersion}
              onChange={(e) => setExeVersion(e.target.value)}
              placeholder="ex. v1.8.0"
              className="klyo-input font-mono"
            />
          </div>
          <div>
            <label htmlFor="app-pdf-url" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Guide d’installation (.pdf)
            </label>
            <input
              id="app-pdf-url"
              type="url"
              value={pdfUrl}
              onChange={(e) => setPdfUrl(e.target.value)}
              placeholder="https://downloads.domaine.com/guide.pdf"
              className="klyo-input font-mono"
            />
          </div>
          <div>
            <label htmlFor="app-wa" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              WhatsApp support client
            </label>
            <input
              id="app-wa"
              type="text"
              value={supportWhatsapp}
              onChange={(e) => setSupportWhatsapp(e.target.value)}
              placeholder="2376XXXXXXXX"
              className="klyo-input font-mono"
            />
          </div>
        </div>
        <div>
          <label htmlFor="app-note" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            Consigne d’installation
          </label>
          <textarea
            id="app-note"
            rows={2}
            value={supportNote}
            onChange={(e) => setSupportNote(e.target.value)}
            placeholder="Instructions d’activation du code…"
            className="klyo-input !min-h-0 !py-2"
          />
        </div>
        <button type="submit" disabled={savingApps} className="klyo-btn-primary">
          {savingApps ? 'Enregistrement…' : 'Enregistrer les liens'}
        </button>
      </form>
    </div>
  );
}

function DiagnosticItem({ ok, label, detail }: { ok: boolean; label: string; detail: string }) {
  return (
    <div className="py-2.5 md:py-1 space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-[#0B1F3A] dark:text-white">{label}</span>
        {ok ? (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            OK
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400 whitespace-nowrap">
            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
            Requis
          </span>
        )}
      </div>
      <p className="text-[11px] text-slate-500 dark:text-slate-400 break-all">{detail}</p>
    </div>
  );
}
