import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Download,
  Eye,
  EyeOff,
  FileText,
  Lock,
  Monitor,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { apiFetch, ApiError, setAuthToken } from '../api/client';
import type { AppDownloadsConfig, UserAccount } from '../shared/types';
import klyoAuthVisual from '../assets/images/klyo_auth_visual_1796032777485.jpg';
import { KlyoLogo, OperatorMark } from './common/KlyoLogo';
import { PWAInstallButton } from './common/PWAInstallButton';
import { OfflineIndicator } from './common/OfflineIndicator';
import { AlertBanner } from './common/SurfacePrimitives';

interface AuthScreenProps {
  claimed: boolean;
  envAdminConfigured: boolean;
  onAuthenticated: (user: UserAccount) => void;
}

const EASE = [0.16, 1, 0.3, 1] as const;

export function AuthScreen({ claimed, envAdminConfigured, onAuthenticated }: AuthScreenProps) {
  const [isClaimMode, setIsClaimMode] = useState(!claimed);
  const [appsConfig, setAppsConfig] = useState<AppDownloadsConfig | null>(null);

  // Login form state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPass, setShowLoginPass] = useState(false);

  // Claim form state (strictly user-entered)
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
    <div className="min-h-screen bg-[#F5F7FA] text-[#0B1F3A] flex flex-col justify-between relative selection:bg-[#0B1F3A] selection:text-white">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-80 bg-[radial-gradient(ellipse_at_top,rgba(11,31,58,0.04),transparent_65%)]"
      />

      {/* Sticky 3-Zone Top Header */}
      <header className="w-full border-b border-slate-200/90 bg-white/95 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-8 h-14 sm:h-16 flex items-center justify-between gap-4 sm:gap-8">
          <KlyoLogo size="md" />

          <nav
            aria-label="Ressources publiques"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
          >
            <a href="#applications" className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0">
              Applications
            </a>
            {appsConfig?.guide_pdf_url && (
              <a
                href={appsConfig.guide_pdf_url}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0"
              >
                Guide PDF
              </a>
            )}
            <a href="#connexion" className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0">
              Espace partenaire
            </a>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <a
              href="#applications"
              className="md:hidden inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl text-xs font-semibold text-[#0B1F3A] bg-[#F7F9FC] border border-slate-200 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Apps</span>
            </a>
            <PWAInstallButton />
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-8 py-6 sm:py-9 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 lg:gap-10 items-stretch">
        {/* Left Editorial Hero & Ecosystem Strip */}
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.38, ease: EASE }}
          className="order-2 lg:order-1 lg:col-span-7 flex flex-col justify-between gap-6"
        >
          {/* Editorial Hero Card */}
          <div className="relative rounded-2xl overflow-hidden border border-slate-200 bg-white min-h-[270px] sm:min-h-[360px] flex flex-col justify-between p-6 sm:p-10 shadow-[0_1px_3px_rgba(11,31,58,0.03)]">
            <img
              src={klyoAuthVisual}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover object-right opacity-85"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-r from-white via-white/95 to-white/25"
            />

            <div className="relative z-10 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium text-slate-600">
              <span className="font-semibold text-[#0B1F3A]">Réseau KLYO</span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span>Android &amp; Windows</span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span>Mobile Money Direct</span>
            </div>

            <div className="relative z-10 max-w-xl my-5 sm:my-7">
              <h1 className="font-display text-[clamp(1.75rem,4.5vw,3.1rem)] font-bold leading-[1.07] tracking-[-0.03em] text-[#0B1F3A] [text-wrap:balance]">
                Votre distribution VPN.
                <br />
                <span className="text-slate-500 font-semibold">Fluide, nette, instantanée.</span>
              </h1>
              <p className="mt-3.5 text-[14px] sm:text-[15px] leading-[1.6] text-slate-600 max-w-[48ch]">
                Pilotez vos distributeurs et revendeurs, encaissez par MTN MoMo ou Orange Money et délivrez chaque code en quelques secondes.
              </p>
            </div>

            <div className="relative z-10 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600 pt-4 border-t border-slate-200/80">
              <span>Activation en quelques secondes</span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span>Suivi temps réel</span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <div className="inline-flex items-center gap-1.5">
                <OperatorMark operator="mtn" size="sm" />
                <OperatorMark operator="orange" size="sm" />
                <span className="font-mono text-[11px] text-slate-500">XAF</span>
              </div>
            </div>
          </div>

          {/* Bottom 2-Column Strip: Applications & Architecture */}
          <div id="applications" className="grid grid-cols-1 sm:grid-cols-2 gap-4 scroll-mt-20">
            <div className="klyo-panel-hover p-5 flex flex-col justify-between gap-4">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <h2 className="font-display text-sm font-semibold text-[#0B1F3A]">
                  Applications clients
                </h2>
                <span className="text-[11px] font-medium text-slate-400">APK · EXE · PDF</span>
              </div>

              {hasApps && appsConfig ? (
                <div className="divide-y divide-slate-100 text-xs">
                  {appsConfig.android_apk_url && (
                    <a
                      href={appsConfig.android_apk_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="py-2.5 flex items-center justify-between gap-2 text-[#0B1F3A] hover:text-[#1D4ED8] transition-colors"
                    >
                      <span className="inline-flex items-center gap-2 font-medium">
                        <Smartphone className="w-4 h-4 text-slate-500" aria-hidden="true" />
                        Android (APK{appsConfig.android_apk_version ? ` ${appsConfig.android_apk_version}` : ''})
                      </span>
                      <ArrowUpRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                    </a>
                  )}
                  {appsConfig.windows_exe_url && (
                    <a
                      href={appsConfig.windows_exe_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="py-2.5 flex items-center justify-between gap-2 text-[#0B1F3A] hover:text-[#1D4ED8] transition-colors"
                    >
                      <span className="inline-flex items-center gap-2 font-medium">
                        <Monitor className="w-4 h-4 text-slate-500" aria-hidden="true" />
                        Windows (EXE{appsConfig.windows_exe_version ? ` ${appsConfig.windows_exe_version}` : ''})
                      </span>
                      <ArrowUpRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                    </a>
                  )}
                  {appsConfig.guide_pdf_url && (
                    <a
                      href={appsConfig.guide_pdf_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="py-2.5 flex items-center justify-between gap-2 text-[#0B1F3A] hover:text-[#1D4ED8] transition-colors"
                    >
                      <span className="inline-flex items-center gap-2 font-medium">
                        <FileText className="w-4 h-4 text-slate-500" aria-hidden="true" />
                        Guide d’utilisation (PDF)
                      </span>
                      <ArrowUpRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                    </a>
                  )}
                </div>
              ) : (
                <p className="text-xs text-slate-500 leading-relaxed">
                  Les installeurs Android APK, Windows EXE et le guide PDF sont disponibles directement après connexion dans votre espace KLYO.
                </p>
              )}
            </div>

            <div className="klyo-panel-hover p-5 flex flex-col justify-between gap-4">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <h2 className="font-display text-sm font-semibold text-[#0B1F3A]">
                  Architecture &amp; sécurité
                </h2>
                <ShieldCheck className="w-4 h-4 text-[#1D4ED8]" aria-hidden="true" />
              </div>

              <div className="divide-y divide-slate-100 text-xs">
                <div className="py-2 flex items-center justify-between gap-2">
                  <span className="text-slate-500">Signatures webhooks</span>
                  <span className="font-mono font-medium text-[#0B1F3A]">HMAC-SHA256</span>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <span className="text-slate-500">Modes d’encaissement</span>
                  <span className="font-medium text-[#0B1F3A]">Direct &amp; Wallet</span>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <span className="text-slate-500">Automatisation</span>
                  <span className="font-medium text-[#0B1F3A]">Bots &amp; API Marque Blanche</span>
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
          transition={{ duration: 0.4, delay: 0.06, ease: EASE }}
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
                  <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-500">Configuration initiale</p>
                      <h2 className="font-display text-xl font-bold text-[#0B1F3A] mt-0.5">
                        Initialiser l’espace Admin
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setIsClaimMode(false);
                      }}
                      className="text-xs font-semibold text-[#1D4ED8] hover:text-[#0B1F3A] whitespace-nowrap shrink-0 py-1"
                    >
                      Déjà configuré ?
                    </button>
                  </div>

                  {error && <AlertBanner tone="error">{error}</AlertBanner>}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="claim-name" className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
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
                      <label htmlFor="claim-email" className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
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
                      <label htmlFor="claim-phone" className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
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
                        <label htmlFor="claim-password" className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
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
                            className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-[#0B1F3A]"
                          >
                            {showClaimPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="border-t border-slate-100 pt-4 space-y-3">
                    <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={createDemoReseller}
                        onChange={(e) => setCreateDemoReseller(e.target.checked)}
                        className="rounded border-slate-300 text-[#0B1F3A] focus:ring-[#1D4ED8]"
                      />
                      Créer également un premier compte revendeur
                    </label>

                    {createDemoReseller && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                        <div>
                          <label htmlFor="reseller-name" className="block text-xs font-medium text-slate-700 mb-1">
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
                          <label htmlFor="reseller-email" className="block text-xs font-medium text-slate-700 mb-1">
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
                          <label htmlFor="reseller-phone" className="block text-xs font-medium text-slate-700 mb-1">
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
                          <label htmlFor="reseller-pass" className="block text-xs font-medium text-slate-700 mb-1">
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
                  <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-4">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-500">Portail revendeurs &amp; partenaires</p>
                      <h2 className="font-display text-xl sm:text-2xl font-bold text-[#0B1F3A] mt-0.5">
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
                        className="text-xs font-semibold text-[#1D4ED8] hover:text-[#0B1F3A] whitespace-nowrap shrink-0"
                      >
                        Initialiser Admin
                      </button>
                    ) : (
                      <div
                        className="w-10 h-10 rounded-xl bg-[#0B1F3A] text-white font-display font-bold text-base flex items-center justify-center shrink-0 shadow-xs"
                        aria-hidden="true"
                      >
                        K
                      </div>
                    )}
                  </div>

                  <p className="text-[13px] text-slate-600 leading-relaxed">
                    Entrez vos identifiants Administrateur, Distributeur ou Revendeur pour accéder à votre espace de gestion.
                  </p>

                  {error && <AlertBanner tone="error">{error}</AlertBanner>}

                  <div className="space-y-4">
                    <div>
                      <label htmlFor="login-email" className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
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
                      <label htmlFor="login-password" className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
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
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-[#0B1F3A]"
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

                  <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500 pt-1">
                    <Lock className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                    <span>Session chiffrée · Protection serveur active</span>
                  </div>
                </motion.form>
              )}
            </AnimatePresence>
          </div>
        </motion.section>
      </main>

      <footer className="relative z-10 w-full border-t border-slate-200/80 bg-white/70">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-8 py-4 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
          <span>KLYO · Plateforme de distribution commerciale VPN</span>
          <span>Mobile Money · Wallet · Bots &amp; API</span>
        </div>
      </footer>
      <OfflineIndicator />
    </div>
  );
}
