import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Webhook } from 'lucide-react';
import { apiFetch, ApiError } from '../../api/client';
import type { KlyoRealtimeEvent, WebhookEventRecord } from '../../shared/types';
import { formatUnixDate } from '../common/StatusBadge';
import { AlertBanner, EmptyState, PageBanner } from '../common/SurfacePrimitives';

interface WebhooksResponse {
  webhook: {
    url: string | null;
    enabled: boolean;
    disabled_by_admin?: boolean;
    has_secret?: boolean;
  } | null;
  suggested_webhook_url: string | null;
  webhook_secret_configured: boolean;
  local_webhook_events: WebhookEventRecord[];
  geny_events: Array<{
    id: string;
    type: string;
    created_at: number;
    delivery?: { status: string; attempts: number; last_status: number | null };
  }>;
}

export function WebhooksView({
  lastRealtimeEvent,
}: {
  lastRealtimeEvent?: KlyoRealtimeEvent | null;
}) {
  const [data, setData] = useState<WebhooksResponse | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiFetch<WebhooksResponse>('/api/admin/webhooks');
      setData(res);
      if (!silent && res.webhook) {
        setUrlInput(res.webhook.url || '');
        setEnabled(res.webhook.enabled);
      }
    } catch {
      // ignore if view unmounted or role changed
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(false);
    return () => {
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
      }
    };
  }, [load]);

  useEffect(() => {
    if (lastRealtimeEvent?.type === 'webhook.received') {
      load(true);
    }
  }, [lastRealtimeEvent, load]);

  async function handleSaveWebhook(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    setError(null);
    try {
      const res = await apiFetch<{ webhook: { url: string; secret?: string } }>('/api/admin/webhooks/config', {
        method: 'PUT',
        body: { url: urlInput.trim(), enabled },
      });
      setMsg(
        res.webhook.secret
          ? `Webhook configuré. Secret HMAC (GENY_WEBHOOK_SECRET) : ${res.webhook.secret}`
          : 'Configuration webhook enregistrée.'
      );
      await load(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erreur de configuration.');
    }
  }

  async function handleTestPing() {
    setMsg(null);
    setError(null);
    try {
      const res = await apiFetch<{ event_id: string }>('/api/admin/webhooks/test', { method: 'POST' });
      setMsg(`Ping test émis (${res.event_id}).`);
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = setTimeout(() => load(true), 600);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Échec du test webhook.');
    }
  }

  function handleFillSuggestedUrl() {
    if (!data?.suggested_webhook_url) return;
    setUrlInput(data.suggested_webhook_url);
    setEnabled(true);
  }

  if (loading || !data) {
    return <div className="h-64 klyo-panel animate-pulse" />;
  }

  return (
    <div className="space-y-6 klyo-view-enter">
      <PageBanner
        icon={Webhook}
        title="Webhooks temps réel"
        subtitle="Configurez l’URL HTTPS signée HMAC pour recevoir instantanément les confirmations de paiement."
      />

      <form onSubmit={handleSaveWebhook} className="klyo-panel p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800/80 pb-3.5">
          <div>
            <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
              Webhook Geny / Luna (HTTPS)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Récepteur <code className="font-mono text-[#0B1F3A] dark:text-white">POST /api/webhooks/geny</code> · Signature HMAC via{' '}
              <code className="font-mono text-[#0B1F3A] dark:text-white">Geny-Signature</code> /{' '}
              <code className="font-mono text-[#0B1F3A] dark:text-white">Luna-Signature</code>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {data.suggested_webhook_url && (
              <button type="button" onClick={handleFillSuggestedUrl} className="klyo-btn-secondary">
                Utiliser l’URL actuelle
              </button>
            )}
            <button
              type="button"
              onClick={handleTestPing}
              className="min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-[#0B1F3A] dark:text-blue-300 bg-[#EFF4FF] dark:bg-blue-500/15 hover:bg-blue-100 dark:hover:bg-blue-500/25 rounded-[10px] whitespace-nowrap transition-colors"
            >
              Envoyer ping test
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs border-b border-slate-100 dark:border-slate-800/80 pb-3">
          <span className="text-slate-600 dark:text-slate-400">
            Secret HMAC serveur :{' '}
            <strong
              className={
                data.webhook_secret_configured
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-amber-700 dark:text-amber-400'
              }
            >
              {data.webhook_secret_configured ? 'Configuré' : 'À renseigner (GENY_WEBHOOK_SECRET)'}
            </strong>
          </span>
          {data.suggested_webhook_url ? (
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-full">
              {data.suggested_webhook_url}
            </span>
          ) : (
            <span className="text-[11px] text-amber-800 dark:text-amber-300">
              URL publique HTTPS requise pour recevoir les webhooks.
            </span>
          )}
        </div>

        {msg && <AlertBanner tone="success">{msg}</AlertBanner>}
        {error && <AlertBanner tone="error">{error}</AlertBanner>}

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-8">
            <label htmlFor="wh-url" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              URL HTTPS publique de réception
            </label>
            <input
              id="wh-url"
              type="url"
              required
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://votre-domaine.com/api/webhooks/geny"
              className="klyo-input font-mono"
            />
          </div>
          <div className="md:col-span-2 flex items-center pb-2.5">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700 text-[#0B1F3A] dark:text-blue-500"
              />
              Actif
            </label>
          </div>
          <div className="md:col-span-2">
            <button type="submit" className="klyo-btn-primary w-full whitespace-nowrap">
              Enregistrer
            </button>
          </div>
        </div>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="klyo-panel overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800">
            <h3 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
              Webhooks vérifiés par KLYO
            </h3>
          </div>
          {data.local_webhook_events.length === 0 ? (
            <EmptyState title="Aucun webhook reçu" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="klyo-table-head">
                    <th className="py-2.5 px-4">ID événement</th>
                    <th className="py-2.5 px-4">Type</th>
                    <th className="py-2.5 px-4">Traitement</th>
                    <th className="py-2.5 px-4 text-right">Reçu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {data.local_webhook_events.map((ev) => (
                    <tr key={ev.geny_event_id} className="klyo-row-hover">
                      <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">
                        {ev.geny_event_id}
                      </td>
                      <td className="py-3 px-4 font-mono text-[#0B1F3A] dark:text-white">{ev.event_type}</td>
                      <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                        {ev.signature_valid ? 'Valide' : 'Invalide'} · {ev.processing_status}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {formatUnixDate(ev.received_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="klyo-panel overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800">
            <h3 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
              Événements côté Geny
            </h3>
          </div>
          {data.geny_events.length === 0 ? (
            <EmptyState title="Aucun événement émis" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="klyo-table-head">
                    <th className="py-2.5 px-4">ID</th>
                    <th className="py-2.5 px-4">Type</th>
                    <th className="py-2.5 px-4">Livraison</th>
                    <th className="py-2.5 px-4 text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {data.geny_events.map((ev) => (
                    <tr key={ev.id} className="klyo-row-hover">
                      <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">{ev.id}</td>
                      <td className="py-3 px-4 font-mono text-[#0B1F3A] dark:text-white">{ev.type}</td>
                      <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                        {ev.delivery?.status || '—'}{' '}
                        {ev.delivery?.last_status ? `(${ev.delivery.last_status})` : ''}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {formatUnixDate(ev.created_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
