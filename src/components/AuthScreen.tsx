import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Download,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Lock,
  Monitor,
  ShieldCheck,
  Smartphone,
  Wallet,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { apiFetch, ApiError, setAuthToken } from '../api/client';
import { getSameOriginDownloadPath, triggerInPageDownload, type ClientDownloadKind } from '../shared/downloadClient';
import type { AppDownloadsConfig, UserAccount } from '../shared/types';
import klyoNetworkHero from '../assets/images/klyo_network_hero_1796252654031.jpg';
import { KlyoLogo, OperatorMark } from './common/KlyoLogo';
import { PWAInstallButton } from './common/PWAInstallButton';
import { OfflineIndicator } from './common/OfflineIndicator';
import { AlertBanner } from './common/SurfacePrimitives';
import { ThemeToggle } from './common/ThemeToggle';

interface AuthScreenProps {
  claimed: boolean;
  envAdminConfigured: boolean;
  onAuthenticated: (user: UserAccount) => void;
}

const EASE = [0.16, 1, 0.3, 1] as const;

const WORKFLOW_STEPS = [
  {
    num: '01',
    title: 'Forfait adapté',
    detail: 'Catalogue synchronisé en temps réel avec bornes tarifaires.',
    icon: Smartphone,
  },
  {
    num: '02',
    title: 'Paiement instantané',
    detail: 'MTN MoMo, Orange Money ou débit Wallet sécurisé.',
    icon: Wallet,
  },
  {
    num: '03',
    title: 'Code & ticket prêts',
    detail: 'Code VPN chiffré et ticket WhatsApp prêt à envoyer.',
    icon: KeyRound,
  },
];

export function AuthScreen({ claimed, envAdminConfigured, onAuthenticated }: AuthScreenProps) {
  const [isClaimMode, setIsClaimMode] = useState(!claimed);
  const [appsConfig, setAppsConfig] = useState<AppDownloadsConfig | null>(null);

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPass, setShowLoginPass] = useState(false);

  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPhone, setAdminPhone] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showClaimPass, setShowClaimPass] = useState(false);
  const [createDemoReseller, setCreateDemoReseller] = useState(false);
  const [resellerName, setResellerName] = useState('');
  const [resellerEmail, setResellerEmail] = useState('');
  const [resellerPhone, setResellerPhone] = useState('');
  const [resellerPassword, setResellerPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [downloadingKind, setDownloadingKind] = useState<ClientDownloadKind | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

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
    let active = true;
    fetch('/api/public/portal-info', { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data?.app_downloads) {
          setAppsConfig(data.app_downloads);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: UserAccount }>('/api/auth/login', {
        method: 'POST',
        body: { email: loginEmail, password: loginPassword },
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erreur de connexion.');
    } finally {
      setLoading(false);
    }
  }

  async function handleClaim(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: UserAccount }>('/api/auth/claim-admin', {
        method: 'POST',
        body: {
          name: adminName,
          email: adminEmail,
          phone: adminPhone,
          password: adminPassword,
          create_reseller: createDemoReseller,
          reseller_name: resellerName,
          reseller_email: resellerEmail,
          reseller_phone: resellerPhone,
          reseller_password: resellerPassword,
        },
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erreur lors de l’initialisation.');
    } finally {
      setLoading(false);
    }
  }

  const hasApps = Boolean(
    appsConfig?.android_apk_url || appsConfig?.windows_exe_url || appsConfig?.guide_pdf_url
  );

  return (
    <div className="min-h-screen bg-[#F4F6FA] dark:bg-[#080E1A] text-[#0B1F3A] dark:text-slate-100 flex flex-col justify-between relative selection:bg-[#0B1F3A] selection:text-white dark:selection:bg-[#2563EB]">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-96 bg-[radial-gradient(ellipse_at_top,rgba(29,78,216,0.06),transparent_65%)] dark:bg-[radial-gradient(ellipse_at_top,rgba(37,99,235,0.12),transparent_65%)]"
      />

      {/* Sticky 3-Zone Top Header */}
      <header className="w-full border-b border-slate-200/90 dark:border-slate-800 bg-white/95 dark:bg-[#0F172A]/90 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-8 h-14 sm:h-16 flex items-center justify-between gap-4 sm:gap-8">
          <KlyoLogo size="md" />

          <nav
            aria-label="Ressources publiques"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300"
          >
            <a
              href="#parcours"
              className="hover:text-[#0B1F3A] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Fonctionnement
            </a>
            <a
              href="#applications"
              className="hover:text-[#0B1F3A] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Applications
            </a>
            {appsConfig?.guide_pdf_url && (
              <a
                href={getSameOriginDownloadPath('guide')}
                download="KLYO-Guide.pdf"
                onClick={(e) => {
                  e.preventDefault();
                  void handleInPageDownload('guide');
                }}
                className="hover:text-[#0B1F3A] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                {downloadingKind === 'guide' ? 'Téléchargement…' : 'Guide PDF'}
              </a>
            )}
            <a
              href="#connexion"
              className="hover:text-[#0B1F3A] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Connexion
            </a>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href="#applications"
              className="md:hidden inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl text-xs font-semibold text-[#0B1F3A] dark:text-slate-100 bg-[#F7F9FC] dark:bg-[#152036] border border-slate-200 dark:border-slate-700 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Apps</span>
            </a>
            <ThemeToggle showLabel className="hidden sm:inline-flex" />
            <ThemeToggle className="sm:hidden" />
            <PWAInstallButton />
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1 w-full max-w-[1320px] mx-auto px-4 sm:px-8 py-6 sm:py-9 lg:py-11 grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 lg:gap-9 items-stretch">
        {/* Left Editorial Hero + Clear 3-Step Flow + Resources */}
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.36, ease: EASE }}
          className="order-2 lg:order-1 lg:col-span-7 flex flex-col justify-between gap-5"
        >
          {/* Editorial Hero Card with Measured Contrast Scrim */}
          <div className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-[#0B1F3A] dark:bg-[#0F172A] min-h-[280px] sm:min-h-[340px] flex flex-col justify-between p-6 sm:p-9 shadow-[0_6px_24px_-8px_rgba(11,31,58,0.14)]">
            <img
              src={klyoNetworkHero}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover object-center opacity-95"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-r from-white/98 via-white/90 to-white/20 dark:from-[#0B1221]/98 dark:via-[#0B1221]/88 dark:to-[#0B1221]/25"
            />

            <div className="relative z-10 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
              <span className="font-semibold text-[#0B1F3A] dark:text-white">Réseau KLYO</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
              <span>Android &amp; Windows</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
              <span>Mobile Money Direct</span>
            </div>

            <div className="relative z-10 max-w-xl my-5 sm:my-6">
              <h1 className="font-display text-[clamp(1.75rem,4.2vw,2.95rem)] font-bold leading-[1.08] tracking-[-0.03em] text-[#0B1F3A] dark:text-white [text-wrap:balance]">
                Votre distribution VPN.
                <br />
                <span className="text-slate-500 dark:text-blue-300 font-semibold">
                  Claire, fluide, instantanée.
                </span>
              </h1>
              <p className="mt-3.5 text-[14px] sm:text-[15px] leading-[1.6] text-slate-600 dark:text-slate-300 max-w-[46ch]">
                Pilotez vos distributeurs et revendeurs, encaissez par MTN MoMo ou Orange Money et remettez chaque code en quelques secondes.
              </p>
            </div>

            <div className="relative z-10 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600 dark:text-slate-300 pt-4 border-t border-slate-200/80 dark:border-slate-700/70">
              <span>Activation en quelques secondes</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
              <span>Suivi temps réel</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
              <div className="inline-flex items-center gap-1.5">
                <OperatorMark operator="mtn" size="sm" />
                <OperatorMark operator="orange" size="sm" />
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">XAF</span>
              </div>
            </div>
          </div>

          {/* Comprehensible 3-Step Visual Workflow */}
          <div
            id="parcours"
            className="klyo-panel grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 dark:divide-slate-800 scroll-mt-20 overflow-hidden"
          >
            {WORKFLOW_STEPS.map((step, idx) => {
              const Icon = step.icon;
              return (
                <motion.div
                  key={step.num}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.24, delay: 0.08 + idx * 0.05, ease: EASE }}
                  className="p-4 sm:p-5 space-y-2 hover:bg-[#FAFBFD] dark:hover:bg-[#141F36] transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-[#1D4ED8] dark:text-blue-400">
                      {step.num}
                    </span>
                    <Icon className="w-4 h-4 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                  </div>
                  <p className="font-display text-xs font-semibold text-[#0B1F3A] dark:text-white">
                    {step.title}
                  </p>
                  <p className="text-[11.5px] leading-relaxed text-slate-500 dark:text-slate-400">
                    {step.detail}
                  </p>
                </motion.div>
              );
            })}
          </div>

          {/* Bottom 2-Column Strip: Applications & Architecture */}
          <div id="applications" className="grid grid-cols-1 sm:grid-cols-2 gap-4 scroll-mt-20">
            <div className="klyo-panel-hover p-5 flex flex-col justify-between gap-4">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
                  Applications clients
                </h2>
                <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">APK · EXE · PDF</span>
              </div>

              {downloadError && <AlertBanner tone="error">{downloadError}</AlertBanner>}

              {hasApps && appsConfig ? (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {appsConfig.android_apk_url && (
                    <a
                      href={getSameOriginDownloadPath('android')}
                      download
                      onClick={(e) => {
                        e.preventDefault();
                        void handleInPageDownload('android', appsConfig.android_apk_version);
                      }}
                      className="py-2.5 flex items-center justify-between gap-2 text-[#0B1F3A] dark:text-slate-100 hover:text-[#1D4ED8] dark:hover:text-blue-400 transition-colors"
                    >
                      <span className="inline-flex items-center gap-2 font-medium">
                        <Smartphone className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                        Android (APK{appsConfig.android_apk_version ? ` ${appsConfig.android_apk_version}` : ''})
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1D4ED8] dark:text-blue-400 shrink-0">
                        {downloadingKind === 'android' ? 'Préparation…' : 'Télécharger'}
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      </span>
                    </a>
                  )}
                  {appsConfig.windows_exe_url && (
                    <a
                      href={getSameOriginDownloadPath('windows')}
                      download
                      onClick={(e) => {
                        e.preventDefault();
                        void handleInPageDownload('windows', appsConfig.windows_exe_version);
                      }}
                      className="py-2.5 flex items-center justify-between gap-2 text-[#0B1F3A] dark:text-slate-100 hover:text-[#1D4ED8] dark:hover:text-blue-400 transition-colors"
                    >
                      <span className="inline-flex items-center gap-2 font-medium">
                        <Monitor className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                        Windows (EXE{appsConfig.windows_exe_version ? ` ${appsConfig.windows_exe_version}` : ''})
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1D4ED8] dark:text-blue-400 shrink-0">
                        {downloadingKind === 'windows' ? 'Préparation…' : 'Télécharger'}
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      </span>
                    </a>
                  )}
                  {appsConfig.guide_pdf_url && (
                    <a
                      href={getSameOriginDownloadPath('guide')}
                      download
                      onClick={(e) => {
                        e.preventDefault();
                        void handleInPageDownload('guide');
                      }}
                      className="py-2.5 flex items-center justify-between gap-2 text-[#0B1F3A] dark:text-slate-100 hover:text-[#1D4ED8] dark:hover:text-blue-400 transition-colors"
                    >
                      <span className="inline-flex items-center gap-2 font-medium">
                        <FileText className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                        Guide d’utilisation (PDF)
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1D4ED8] dark:text-blue-400 shrink-0">
                        {downloadingKind === 'guide' ? 'Préparation…' : 'Télécharger'}
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      </span>
                    </a>
                  )}
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Les installeurs Android APK, Windows EXE et le guide PDF sont accessibles après connexion dans votre espace KLYO.
                </p>
              )}
            </div>

            <div className="klyo-panel-hover p-5 flex flex-col justify-between gap-4">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
                  Architecture &amp; sécurité
                </h2>
                <ShieldCheck className="w-4 h-4 text-[#1D4ED8] dark:text-blue-400" aria-hidden="true" />
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                <div className="py-2 flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Espaces dédiés</span>
                  <span className="font-medium text-[#0B1F3A] dark:text-white">Admin · Distributeur · Revendeur</span>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Signatures webhooks</span>
                  <span className="font-mono font-medium text-[#0B1F3A] dark:text-white">HMAC-SHA256</span>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Automatisation</span>
                  <span className="font-medium text-[#0B1F3A] dark:text-white">Bots &amp; API Marque Blanche</span>
                </div>
              </div>
            </div>
          </div>
        </motion.section>

        {/* Right Elevated Auth Panel */}
        <motion.section
          id="connexion"
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.38, delay: 0.06, ease: EASE }}
          className="order-1 lg:order-2 lg:col-span-5 flex flex-col justify-center scroll-mt-20"
        >
          <div className="klyo-panel p-6 sm:p-8 flex flex-col gap-5">
            <AnimatePresence mode="wait" initial={false}>
              {!claimed && isClaimMode ? (
                <motion.form
                  key="claim"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18, ease: EASE }}
                  onSubmit={handleClaim}
                  className="space-y-5"
                >
                  <div className="flex items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Configuration initiale
                      </p>
                      <h2 className="font-display text-xl font-bold text-[#0B1F3A] dark:text-white mt-0.5">
                        Initialiser l’espace Admin
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setIsClaimMode(false);
                      }}
                      className="text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 hover:text-[#0B1F3A] dark:hover:text-blue-300 whitespace-nowrap shrink-0 py-1"
                    >
                      Déjà configuré ?
                    </button>
                  </div>

                  {error && <AlertBanner tone="error">{error}</AlertBanner>}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="claim-name" className="block text-xs font-semibold text-[#0B1F3A] dark:text-slate-200 mb-1.5">
                        Nom complet
                      </label>
                      <input
                        id="claim-name"
                        type="text"
                        required
                        value={adminName}
                        onChange={(e) => setAdminName(e.target.value)}
                        placeholder="Nom du propriétaire"
                        className="klyo-input"
                      />
                    </div>
                    <div>
                      <label htmlFor="claim-email" className="block text-xs font-semibold text-[#0B1F3A] dark:text-slate-200 mb-1.5">
                        Email administrateur
                      </label>
                      <input
                        id="claim-email"
                        type="email"
                        required
                        value={adminEmail}
                        onChange={(e) => setAdminEmail(e.target.value)}
                        placeholder="contact@domaine.com"
                        className="klyo-input"
                      />
                    </div>
                    <div>
                      <label htmlFor="claim-phone" className="block text-xs font-semibold text-[#0B1F3A] dark:text-slate-200 mb-1.5">
                        Téléphone
                      </label>
                      <input
                        id="claim-phone"
                        type="text"
                        value={adminPhone}
                        onChange={(e) => setAdminPhone(e.target.value)}
                        placeholder="6XXXXXXXX"
                        className="klyo-input font-mono"
                      />
                    </div>
                    {!envAdminConfigured && (
                      <div>
                        <label htmlFor="claim-password" className="block text-xs font-semibold text-[#0B1F3A] dark:text-slate-200 mb-1.5">
                          Mot de passe (8+ car.)
                        </label>
                        <div className="relative">
                          <input
                            id="claim-password"
                            type={showClaimPass ? 'text' : 'password'}
                            required
                            minLength={8}
                            value={adminPassword}
                            onChange={(e) => setAdminPassword(e.target.value)}
                            placeholder="Mot de passe fort"
                            className="klyo-input !pr-11"
                          />
                          <button
                            type="button"
                            aria-label={showClaimPass ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                            onClick={() => setShowClaimPass((v) => !v)}
                            className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-[#0B1F3A] dark:hover:text-white rounded-lg"
                          >
                            {showClaimPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-3">
                    <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={createDemoReseller}
                        onChange={(e) => setCreateDemoReseller(e.target.checked)}
                        className="rounded border-slate-300 dark:border-slate-600 text-[#0B1F3A] dark:text-[#2563EB] focus:ring-[#1D4ED8]"
                      />
                      Créer également un premier compte revendeur
                    </label>

                    {createDemoReseller && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <div>
                          <label htmlFor="reseller-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                            Nom revendeur
                          </label>
                          <input
                            id="reseller-name"
                            type="text"
                            required
                            value={resellerName}
                            onChange={(e) => setResellerName(e.target.value)}
                            className="klyo-input"
                          />
                        </div>
                        <div>
                          <label htmlFor="reseller-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                            Email revendeur
                          </label>
                          <input
                            id="reseller-email"
                            type="email"
                            required
                            value={resellerEmail}
                            onChange={(e) => setResellerEmail(e.target.value)}
                            className="klyo-input"
                          />
                        </div>
                        <div>
                          <label htmlFor="reseller-phone" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                            Numéro Mobile Money
                          </label>
                          <input
                            id="reseller-phone"
                            type="text"
                            value={resellerPhone}
                            onChange={(e) => setResellerPhone(e.target.value)}
                            className="klyo-input font-mono"
                          />
                        </div>
                        <div>
                          <label htmlFor="reseller-pass" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                            Mot de passe (8+ car.)
                          </label>
                          <input
                            id="reseller-pass"
                            type="password"
                            required={createDemoReseller}
                            minLength={8}
                            value={resellerPassword}
                            onChange={(e) => setResellerPassword(e.target.value)}
                            placeholder="Mot de passe revendeur"
                            className="klyo-input"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <motion.button
                    whileTap={{ scale: 0.985 }}
                    type="submit"
                    disabled={loading}
                    className="klyo-btn-primary w-full !min-h-[48px]"
                  >
                    {loading ? 'Initialisation en cours…' : 'Initialiser et ouvrir KLYO'}
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </motion.button>
                </motion.form>
              ) : (
                <motion.form
                  key="login"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18, ease: EASE }}
                  onSubmit={handleLogin}
                  className="space-y-5"
                >
                  <div className="flex items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Portail revendeurs &amp; partenaires
                      </p>
                      <h2 className="font-display text-xl sm:text-2xl font-bold text-[#0B1F3A] dark:text-white mt-0.5">
                        Connexion à KLYO
                      </h2>
                    </div>
                    {!claimed ? (
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setIsClaimMode(true);
                        }}
                        className="text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 hover:text-[#0B1F3A] dark:hover:text-blue-300 whitespace-nowrap shrink-0"
                      >
                        Initialiser Admin
                      </button>
                    ) : (
                      <div
                        className="w-10 h-10 rounded-xl bg-[#0B1F3A] dark:bg-[#2563EB] text-white font-display font-bold text-base flex items-center justify-center shrink-0 shadow-xs"
                        aria-hidden="true"
                      >
                        K
                      </div>
                    )}
                  </div>

                  <p className="text-[13px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    Entrez vos identifiants Administrateur, Distributeur ou Revendeur pour accéder à votre espace de gestion.
                  </p>

                  {error && <AlertBanner tone="error">{error}</AlertBanner>}

                  <div className="space-y-4">
                    <div>
                      <label htmlFor="login-email" className="block text-xs font-semibold text-[#0B1F3A] dark:text-slate-200 mb-1.5">
                        Adresse email
                      </label>
                      <input
                        id="login-email"
                        type="email"
                        required
                        autoComplete="email"
                        value={loginEmail}
                        onChange={(e) => setLoginEmail(e.target.value)}
                        placeholder="nom@entreprise.cm"
                        className="klyo-input !min-h-[48px]"
                      />
                    </div>
                    <div>
                      <label htmlFor="login-password" className="block text-xs font-semibold text-[#0B1F3A] dark:text-slate-200 mb-1.5">
                        Mot de passe
                      </label>
                      <div className="relative">
                        <input
                          id="login-password"
                          type={showLoginPass ? 'text' : 'password'}
                          required
                          autoComplete="current-password"
                          value={loginPassword}
                          onChange={(e) => setLoginPassword(e.target.value)}
                          placeholder="••••••••"
                          className="klyo-input !min-h-[48px] !pr-12 font-mono"
                        />
                        <button
                          type="button"
                          aria-label={showLoginPass ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                          onClick={() => setShowLoginPass((v) => !v)}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-[#0B1F3A] dark:hover:text-white rounded-lg"
                        >
                          {showLoginPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                  </div>

                  <motion.button
                    whileTap={{ scale: 0.985 }}
                    type="submit"
                    disabled={loading}
                    className="klyo-btn-primary w-full !min-h-[48px] text-sm"
                  >
                    {loading ? 'Vérification…' : 'Se connecter'}
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </motion.button>

                  <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                    <Lock className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                    <span>Session chiffrée · Protection serveur active</span>
                  </div>
                </motion.form>
              )}
            </AnimatePresence>
          </div>
        </motion.section>
      </main>

      <footer className="relative z-10 w-full border-t border-slate-200/80 dark:border-slate-800/90 bg-white/75 dark:bg-[#0F172A]/75">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-8 py-4 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
          <span>KLYO · Plateforme de distribution commerciale VPN</span>
          <span>Mobile Money · Wallet · Bots &amp; API</span>
        </div>
      </footer>
      <OfflineIndicator />
    </div>
  );
}
