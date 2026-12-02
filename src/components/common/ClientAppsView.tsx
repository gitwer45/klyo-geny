import { useEffect, useState } from 'react';
import { Check, Copy, Download, FileText, Monitor, Share2, Smartphone } from 'lucide-react';
import { motion } from 'motion/react';
import { apiFetch } from '../../api/client';
import type { AppDownloadsConfig } from '../../shared/types';
import { buildWhatsAppShareUrl } from '../../shared/genyRules';
import { EmptyState, PageBanner } from './SurfacePrimitives';

const EASE = [0.16, 1, 0.3, 1] as const;

export function ClientAppsView() {
  const [config, setConfig] = useState<AppDownloadsConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ app_downloads: AppDownloadsConfig }>('/api/app-downloads')
      .then((res) => setConfig(res.app_downloads))
      .finally(() => setLoading(false));
  }, []);

  function copyLink(key: string, url: string) {
    navigator.clipboard.writeText(url);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  }

  if (loading || !config) {
    return (
      <div className="space-y-6">
        <div className="h-20 klyo-panel animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-52 klyo-panel animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  const hasAny =
    Boolean(config.android_apk_url) ||
    Boolean(config.windows_exe_url) ||
    Boolean(config.guide_pdf_url);

  const shareTextLines = ['Voici les liens officiels pour installer votre application VPN :'];
  if (config.android_apk_url) {
    shareTextLines.push(
      `Android (APK${config.android_apk_version ? ` ${config.android_apk_version}` : ''}) : ${config.android_apk_url}`
    );
  }
  if (config.windows_exe_url) {
    shareTextLines.push(
      `Windows (EXE${config.windows_exe_version ? ` ${config.windows_exe_version}` : ''}) : ${config.windows_exe_url}`
    );
  }
  if (config.guide_pdf_url) {
    shareTextLines.push(`Guide d'utilisation (PDF) : ${config.guide_pdf_url}`);
  }
  if (config.support_note) {
    shareTextLines.push('', config.support_note);
  }

  return (
    <div className="space-y-6 klyo-view-enter">
      <PageBanner
        icon={Smartphone}
        title="Applications clients & Guide d’installation"
        subtitle="Installeurs officiels à télécharger ou partager après la remise d’un code."
        action={
          hasAny ? (
            <a
              href={buildWhatsAppShareUrl(shareTextLines.join('\n'))}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 min-h-[38px] px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 rounded-xl whitespace-nowrap shrink-0 transition-colors"
            >
              <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
              Partager sur WhatsApp
            </a>
          ) : null
        }
      />

      {!hasAny ? (
        <div className="klyo-panel">
          <EmptyState
            icon={Smartphone}
            title="Aucun lien configuré"
            description="Les URL de l’APK Android, de l’exécutable Windows et du guide PDF se configurent dans Paramètres API."
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {[
            {
              key: 'apk',
              title: 'Android (APK)',
              version: config.android_apk_version,
              url: config.android_apk_url,
              description: 'Android 8+ · Smartphones et tablettes.',
              icon: Smartphone,
            },
            {
              key: 'exe',
              title: 'Windows (EXE)',
              version: config.windows_exe_version,
              url: config.windows_exe_url,
              description: 'Windows 10 / 11 (64 bits) · PC portables et bureaux.',
              icon: Monitor,
            },
            {
              key: 'pdf',
              title: 'Guide d’utilisation (PDF)',
              version: '',
              url: config.guide_pdf_url,
              description: 'Procédure illustrée d’activation d’un code VPN.',
              icon: FileText,
            },
          ].map((card, idx) => (
            <motion.div
              key={card.key}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22, delay: idx * 0.05, ease: EASE }}
            >
              <AppDownloadCard
                title={card.title}
                version={card.version}
                url={card.url}
                description={card.description}
                icon={card.icon}
                copied={copiedKey === card.key}
                onCopy={() => copyLink(card.key, card.url)}
              />
            </motion.div>
          ))}
        </div>
      )}

      {(config.support_note || config.support_whatsapp) && (
        <div className="klyo-panel p-5 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="space-y-1">
            <h3 className="font-semibold text-[#0B1F3A] dark:text-white">Assistance &amp; consignes</h3>
            {config.support_note && (
              <p className="text-slate-600 dark:text-slate-300">{config.support_note}</p>
            )}
          </div>
          {config.support_whatsapp && (
            <span className="font-mono font-semibold text-[#0B1F3A] dark:text-white">
              WhatsApp : {config.support_whatsapp}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function AppDownloadCard({
  title,
  version,
  url,
  description,
  icon: Icon,
  copied,
  onCopy,
}: {
  title: string;
  version: string;
  url: string;
  description: string;
  icon: typeof Smartphone;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <article className="klyo-panel-hover p-5 flex flex-col justify-between gap-5 h-full">
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <span className="w-9 h-9 rounded-xl bg-[#EFF4FF] dark:bg-blue-500/15 text-[#1D4ED8] dark:text-blue-400 flex items-center justify-center shrink-0">
            <Icon className="w-4 h-4" aria-hidden="true" />
          </span>
          {version && (
            <span className="text-[11px] font-mono font-medium text-slate-600 dark:text-slate-300">
              {version}
            </span>
          )}
        </div>
        <div>
          <h3 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">{title}</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">{description}</p>
        </div>
      </div>

      {url ? (
        <div className="flex items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="klyo-btn-primary flex-1"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Télécharger
          </a>
          <button type="button" onClick={onCopy} className="klyo-btn-secondary shrink-0">
            {copied ? (
              <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            {copied ? 'Copié' : 'Lien'}
          </button>
        </div>
      ) : (
        <p className="text-xs text-slate-400 dark:text-slate-500 pt-3 border-t border-slate-100 dark:border-slate-800">
          Lien non renseigné
        </p>
      )}
    </article>
  );
}
