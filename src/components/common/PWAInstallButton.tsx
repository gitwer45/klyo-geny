import { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-[#0B1F3A] dark:text-blue-200 bg-[#EFF4FF] dark:bg-blue-500/15 border border-[#BFDBFE] dark:border-blue-500/30 hover:bg-[#DBEAFE] dark:hover:bg-blue-500/25 rounded-xl whitespace-nowrap shrink-0 transition-colors"
      >
        <Download className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-blue-400" aria-hidden="true" />
        <span>{compact ? 'Installer' : 'Installer l’app'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuide(true)}
          className="klyo-btn-secondary !min-h-[38px]"
        >
          <Smartphone className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-blue-400" aria-hidden="true" />
          <span>Installer iOS</span>
        </button>

        {showGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1F3A]/50 dark:bg-black/70 backdrop-blur-[3px] p-4">
            <div className="w-full max-w-sm klyo-panel p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
                  Installer KLYO sur iPhone / iPad
                </h3>
                <button
                  type="button"
                  aria-label="Fermer"
                  onClick={() => setShowGuide(false)}
                  className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-[#0B1F3A] dark:hover:text-white rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="text-xs text-slate-600 dark:text-slate-300 space-y-2 list-decimal list-inside leading-relaxed">
                <li>Touchez le bouton <strong>Partager</strong> dans la barre Safari.</li>
                <li>Sélectionnez <strong>Sur l’écran d’accueil</strong>.</li>
                <li>Confirmez avec <strong>Ajouter</strong>.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="klyo-btn-primary w-full"
              >
                Compris
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
