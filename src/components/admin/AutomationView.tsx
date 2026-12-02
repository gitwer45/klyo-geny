import { useEffect, useState, type FormEvent } from 'react';
import { Bot, Check, Copy, KeyRound, Plus, Trash2 } from 'lucide-react';
import { apiFetch, ApiError } from '../../api/client';
import type { BotConfigRecord, PartnerApiKeyRecord } from '../../shared/types';
import { formatUnixDate } from '../common/StatusBadge';
import { AlertBanner, PageBanner } from '../common/SurfacePrimitives';

export function AutomationView() {
  const [keys, setKeys] = useState<PartnerApiKeyRecord[]>([]);
  const [bots, setBots] = useState<BotConfigRecord[]>([]);
  const [envTelegram, setEnvTelegram] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Partner API Key creation
  const [keyLabel, setKeyLabel] = useState('');
  const [keyWebhookUrl, setKeyWebhookUrl] = useState('');
  const [keyLivemode, setKeyLivemode] = useState(true);
  const [createdSecret, setCreatedSecret] = useState<{ apiKey: string; webhookSecret: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  // Telegram BotFather configuration
  const [tgToken, setTgToken] = useState('');
  const [tgEnabled, setTgEnabled] = useState(true);
  const [tgWelcome, setTgWelcome] = useState('');
  const [tgSupport, setTgSupport] = useState('');
  const [savingBot, setSavingBot] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const [keysRes, botsRes] = await Promise.all([
        apiFetch<{ keys: PartnerApiKeyRecord[] }>('/api/automation/api-keys'),
        apiFetch<{ bots: BotConfigRecord[]; env_telegram_configured: boolean }>('/api/automation/bots'),
      ]);
      setKeys(keysRes.keys);
      setBots(botsRes.bots);
      setEnvTelegram(botsRes.env_telegram_configured);
      const tg = botsRes.bots.find((b) => b.channel === 'telegram');
      if (tg) {
        setTgEnabled(tg.enabled);
        setTgWelcome(tg.welcome_message);
        setTgSupport(tg.support_contact);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erreur de chargement.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreateKey(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setCreatedSecret(null);
    try {
      const res = await apiFetch<{ api_key: string; webhook_secret: string }>('/api/automation/api-keys', {
        method: 'POST',
        body: {
          label: keyLabel || 'Application Marque Blanche',
          livemode: keyLivemode,
          webhook_url: keyWebhookUrl.trim(),
        },
      });
      setCreatedSecret({ apiKey: res.api_key, webhookSecret: res.webhook_secret });
      setKeyLabel('');
      setKeyWebhookUrl('');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Impossible de créer la clé API.');
    }
  }

  async function handleRevokeKey(id: number) {
    await apiFetch(`/api/automation/api-keys/${id}`, { method: 'DELETE' });
    await load();
  }

  async function handleSaveTelegram(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setSavingBot(true);
    try {
      const res = await apiFetch<{ ok: boolean; bot_username: string }>('/api/automation/bots/telegram', {
        method: 'PUT',
        body: {
          bot_token: tgToken.trim() || undefined,
          enabled: tgEnabled,
          welcome_message: tgWelcome.trim(),
          support_contact: tgSupport.trim(),
        },
      });
      setTgToken('');
      setFeedback(`Bot Telegram ${res.bot_username || ''} synchronisé.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Configuration Telegram impossible.');
    } finally {
      setSavingBot(false);
    }
  }

  if (loading) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="h-80 klyo-panel animate-pulse" />
        <div className="h-80 klyo-panel animate-pulse" />
      </div>
    );
  }

  const tgBot = bots.find((b) => b.channel === 'telegram');

  return (
    <div className="space-y-6 klyo-view-enter">
      <PageBanner
        icon={Bot}
        title="Bots & API Marque Blanche"
        subtitle="Automatisez la vente sur Telegram et générez des clés API pour vos sites et intégrations."
      />

      {feedback && <AlertBanner tone="success">{feedback}</AlertBanner>}
      {error && <AlertBanner tone="error">{error}</AlertBanner>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Telegram BotFather Automation */}
        <form onSubmit={handleSaveTelegram} className="klyo-panel p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800/80 pb-3.5">
            <div className="flex items-center gap-2">
              <Bot className="w-4 h-4 text-[#1D4ED8] dark:text-blue-400" aria-hidden="true" />
              <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
                Bot Telegram (BotFather)
              </h2>
            </div>
            {tgBot && (
              <span
                className={`text-[11px] font-mono font-semibold ${
                  tgBot.status === 'running'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : tgBot.status === 'error'
                    ? 'text-rose-700 dark:text-rose-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {tgBot.bot_username || 'Bot'} · {tgBot.status}
              </span>
            )}
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Connectez votre token <code className="font-mono text-[#0B1F3A] dark:text-white">@BotFather</code> pour automatiser la vente, le paiement et la remise des codes 24h/24.
          </p>

          {envTelegram && !tgBot && (
            <AlertBanner tone="info">Token Telegram détecté dans l’environnement serveur.</AlertBanner>
          )}

          {tgBot?.last_error && <AlertBanner tone="error">{tgBot.last_error}</AlertBanner>}

          <div>
            <label htmlFor="tg-token" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Token BotFather {tgBot?.has_token ? '(laisser vide pour conserver)' : ''}
            </label>
            <input
              id="tg-token"
              type="password"
              value={tgToken}
              onChange={(e) => setTgToken(e.target.value)}
              placeholder="123456789:AA..."
              className="klyo-input font-mono"
            />
          </div>

          <div>
            <label htmlFor="tg-welcome" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Message d’accueil (/start)
            </label>
            <textarea
              id="tg-welcome"
              rows={2}
              value={tgWelcome}
              onChange={(e) => setTgWelcome(e.target.value)}
              placeholder="Bienvenue dans notre boutique VPN automatique…"
              className="klyo-input !min-h-0 !py-2"
            />
          </div>

          <div>
            <label htmlFor="tg-support" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Contact support client
            </label>
            <input
              id="tg-support"
              type="text"
              value={tgSupport}
              onChange={(e) => setTgSupport(e.target.value)}
              placeholder="WhatsApp ou @username"
              className="klyo-input"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={tgEnabled}
              onChange={(e) => setTgEnabled(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-700 text-[#0B1F3A] dark:text-blue-500"
            />
            Activer les ventes automatiques sur Telegram
          </label>

          <button type="submit" disabled={savingBot} className="klyo-btn-primary">
            {savingBot ? 'Vérification BotFather…' : 'Enregistrer le bot'}
          </button>
        </form>

        {/* White-Label Partner API Keys */}
        <section className="klyo-panel p-5 sm:p-6 space-y-5">
          <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800/80 pb-3.5">
            <KeyRound className="w-4 h-4 text-[#1D4ED8] dark:text-blue-400" aria-hidden="true" />
            <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
              API Marque Blanche (/api/v1/partner/*)
            </h2>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Générez des clés API pour connecter un site, bot ou application tierce avec vos marges.
          </p>

          {createdSecret && (
            <AlertBanner tone="success">
              <p className="font-semibold mb-2">Clé générée (affichée une seule fois) :</p>
              <div className="flex items-center justify-between gap-2 bg-white dark:bg-[#0B1221] border border-emerald-200 dark:border-emerald-800/70 rounded-lg px-3 py-2">
                <code className="font-mono text-[#0B1F3A] dark:text-white break-all">{createdSecret.apiKey}</code>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(createdSecret.apiKey);
                    setCopiedKey(true);
                    setTimeout(() => setCopiedKey(false), 2000);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-emerald-100 dark:bg-emerald-900/50 text-emerald-900 dark:text-emerald-200 rounded shrink-0"
                >
                  {copiedKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey ? 'Copié' : 'Copier'}
                </button>
              </div>
              <p className="text-[11px] font-mono break-all mt-2">
                Secret webhook : {createdSecret.webhookSecret}
              </p>
            </AlertBanner>
          )}

          <form onSubmit={handleCreateKey} className="space-y-3 border-t border-slate-100 dark:border-slate-800/80 pt-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="pk-label" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Nom de l’intégration
                </label>
                <input
                  id="pk-label"
                  type="text"
                  required
                  value={keyLabel}
                  onChange={(e) => setKeyLabel(e.target.value)}
                  placeholder="ex. Bot WhatsApp / Site"
                  className="klyo-input !min-h-[38px] !py-1.5 !text-xs"
                />
              </div>
              <div>
                <label htmlFor="pk-wh" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Webhook HTTPS (optionnel)
                </label>
                <input
                  id="pk-wh"
                  type="url"
                  value={keyWebhookUrl}
                  onChange={(e) => setKeyWebhookUrl(e.target.value)}
                  placeholder="https://mon-site.com/webhook"
                  className="klyo-input !min-h-[38px] !py-1.5 !text-xs font-mono"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={keyLivemode}
                  onChange={(e) => setKeyLivemode(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 text-[#0B1F3A] dark:text-blue-500"
                />
                Clé Production (klyo_live_…)
              </label>
              <button type="submit" className="klyo-btn-primary !min-h-[36px]">
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Générer une clé
              </button>
            </div>
          </form>

          {keys.length > 0 && (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border-t border-slate-100 dark:border-slate-800/80 pt-2">
              {keys.map((k) => (
                <div key={k.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-[#0B1F3A] dark:text-white truncate">{k.label}</p>
                    <p className="font-mono text-slate-500 dark:text-slate-400 text-[11px]">
                      {k.key_prefix} · {k.livemode ? 'live' : 'test'} · {formatUnixDate(k.created_at)}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Supprimer la clé"
                    onClick={() => handleRevokeKey(k.id)}
                    className="p-2 text-slate-400 dark:text-slate-500 hover:text-rose-700 dark:hover:text-rose-400 rounded-lg transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="border-t border-slate-100 dark:border-slate-800/80 pt-3 text-[11px] font-mono text-slate-500 dark:text-slate-400 space-y-1">
            <p className="font-sans font-semibold text-slate-700 dark:text-slate-300">Points de terminaison :</p>
            <p>GET /api/v1/partner/account · GET /api/v1/partner/plans</p>
            <p>POST /api/v1/partner/orders · GET /api/v1/partner/orders/:ref</p>
            <p>POST /api/v1/partner/codes/lookup · GET /api/v1/partner/ledger</p>
          </div>
        </section>
      </div>
    </div>
  );
}
