import { useEffect, useRef, useState } from 'react';
import { Building2, KeyRound, Search, ShoppingCart, UserCheck, Users, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { apiFetch } from '../../api/client';
import type { GlobalSearchResultItem } from '../../shared/types';

export function GlobalSearchModal({
  open,
  onClose,
  onNavigate,
}: {
  open: boolean;
  onClose: () => void;
  onNavigate: (tab: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GlobalSearchResultItem[]>([]);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setResults([]);
      return;
    }
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const clean = query.trim();
    if (clean.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const t = window.setTimeout(() => {
      apiFetch<{ results: GlobalSearchResultItem[] }>(`/api/search?q=${encodeURIComponent(clean)}`)
        .then((res) => setResults(res.results))
        .catch(() => setResults([]))
        .finally(() => setLoading(false));
    }, 200);
    return () => window.clearTimeout(t);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  function getIcon(kind: GlobalSearchResultItem['kind']) {
    switch (kind) {
      case 'token':
        return KeyRound;
      case 'client':
        return UserCheck;
      case 'reseller':
        return Users;
      case 'tenant':
        return Building2;
      case 'order':
      default:
        return ShoppingCart;
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-16 sm:pt-24 px-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            className="fixed inset-0 bg-[#0B1F3A]/45 dark:bg-black/70 backdrop-blur-[2px]"
            onClick={onClose}
            aria-hidden="true"
          />

          <motion.div
            initial={{ opacity: 0, y: -10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 w-full max-w-xl klyo-panel shadow-2xl overflow-hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Recherche globale"
          >
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-200/80 dark:border-slate-800">
              <Search className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Rechercher un code GENY-…, numéro 67…, commande, client ou revendeur…"
                className="flex-1 bg-transparent text-sm text-[#0B1F3A] dark:text-white placeholder:text-slate-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={onClose}
                aria-label="Fermer la recherche"
                className="p-1.5 rounded-lg text-slate-400 hover:text-[#0B1F3A] dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-96 overflow-y-auto p-2">
              {query.trim().length < 2 ? (
                <div className="py-10 text-center space-y-1">
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Saisissez au moins 2 caractères pour lancer la recherche.
                  </p>
                  <p className="text-[11px] text-slate-400 dark:text-slate-500">
                    Commandes · Codes VPN · Numéros clients · Revendeurs
                  </p>
                </div>
              ) : loading ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  Recherche en cours…
                </div>
              ) : results.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  Aucun résultat pour « {query.trim()} ».
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {results.map((item) => {
                    const Icon = getIcon(item.kind);
                    return (
                      <li key={`${item.kind}-${item.id}`}>
                        <button
                          type="button"
                          onClick={() => {
                            onNavigate(item.target_tab);
                            onClose();
                          }}
                          className="w-full px-3 py-2.5 flex items-center justify-between gap-3 text-left rounded-xl hover:bg-slate-100/80 dark:hover:bg-[#17233B] transition-colors"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="w-8 h-8 rounded-lg bg-[#EFF4FF] dark:bg-blue-500/15 text-[#1D4ED8] dark:text-blue-400 flex items-center justify-center shrink-0">
                              <Icon className="w-4 h-4" aria-hidden="true" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[#0B1F3A] dark:text-white truncate font-mono">
                                {item.title}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {item.subtitle}
                              </p>
                            </div>
                          </div>
                          {item.badge && (
                            <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shrink-0">
                              {item.badge}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
