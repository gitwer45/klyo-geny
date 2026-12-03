import { useState, type ReactNode } from 'react';
import {
  LayoutDashboard,
  Users,
  Shield,
  Package,
  ShoppingCart,
  Wallet,
  BarChart3,
  Webhook,
  ScrollText,
  Settings,
  KeyRound,
  UserCheck,
  UserCircle,
  Bell,
  LogOut,
  Menu,
  X,
  MoreHorizontal,
  Building2,
  Banknote,
  Bot,
  Smartphone,
  Activity,
  Search,
  Coins,
} from 'lucide-react';
import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { KlyoNotification, UserAccount } from '../shared/types';
import type { RealtimeStreamState } from '../hooks/useKlyoRealtime';
import { formatUnixDate } from './common/StatusBadge';
import { KlyoLogo } from './common/KlyoLogo';
import { PWAInstallButton } from './common/PWAInstallButton';
import { OfflineIndicator } from './common/OfflineIndicator';
import { RefreshButton } from './common/SurfacePrimitives';
import { ThemeToggle } from './common/ThemeToggle';
import { GlobalSearchModal } from './common/GlobalSearchModal';

export interface NavItem {
  id: string;
  label: string;
  shortLabel?: string;
  section?: string;
  icon: typeof LayoutDashboard;
}

const EASE = [0.16, 1, 0.3, 1] as const;

export function getNavItemsForUser(user: UserAccount): NavItem[] {
  if (
    user.role === 'super_admin' ||
    user.role === 'admin' ||
    user.role === 'partner_admin' ||
    user.role === 'distributor'
  ) {
    const items: NavItem[] = [
      { id: 'overview', label: "Vue d'ensemble", shortLabel: 'Accueil', section: 'Pilotage', icon: LayoutDashboard },
    ];
    if (user.role === 'super_admin' || user.permissions.manage_resellers) {
      items.push({ id: 'resellers', label: 'Revendeurs', shortLabel: 'Revendeurs', section: 'Réseau', icon: Users });
    }
    if (user.role === 'super_admin' || user.role === 'partner_admin') {
      items.push({
        id: 'tenants',
        label: user.role === 'super_admin' ? 'Distributeurs & Partenaires' : 'Sous-distributeurs',
        shortLabel: 'Réseau',
        section: 'Réseau',
        icon: Building2,
      });
    }
    if (user.role === 'super_admin') {
      items.push({ id: 'admins', label: 'Administrateurs', shortLabel: 'Équipe', section: 'Système', icon: Shield });
    }
    items.push({ id: 'catalog', label: 'Catalogue', shortLabel: 'Catalogue', section: 'Opérations', icon: Package });
    if (user.role === 'super_admin' || user.permissions.view_orders) {
      items.push({ id: 'orders', label: 'Commandes', shortLabel: 'Commandes', section: 'Opérations', icon: ShoppingCart });
    }
    if (
      user.role === 'super_admin' ||
      user.permissions.view_reports ||
      user.role === 'partner_admin' ||
      user.role === 'distributor'
    ) {
      items.push({
        id: 'ledger',
        label: user.role === 'distributor' ? 'Trésorerie & Marges' : 'Marges et relevés',
        shortLabel: 'Marges',
        section: 'Finances',
        icon: Coins,
      });
    }
    if (user.role === 'super_admin' || user.permissions.manage_resellers) {
      items.push({
        id: 'wallet',
        label: 'Wallets & Recharges',
        shortLabel: 'Wallets',
        section: 'Finances',
        icon: Wallet,
      });
    }
    if (user.role === 'super_admin' || user.role === 'partner_admin' || user.role === 'distributor') {
      items.push({
        id: 'payouts',
        label: 'Retraits Mobile Money',
        shortLabel: 'Retraits',
        section: 'Finances',
        icon: Banknote,
      });
      items.push({
        id: 'automation',
        label: 'Bots & API Marque Blanche',
        shortLabel: 'Bots & API',
        section: 'Automatisation',
        icon: Bot,
      });
    }
    if (user.role === 'super_admin' || user.permissions.view_reports) {
      items.push({ id: 'reports', label: 'Rapports', shortLabel: 'Rapports', section: 'Finances', icon: BarChart3 });
    }
    if (user.role === 'super_admin') {
      items.push({ id: 'webhooks', label: 'Webhooks et événements', shortLabel: 'Webhooks', section: 'Système', icon: Webhook });
    }
    items.push({ id: 'apps', label: 'Applications clients', shortLabel: 'Apps VPN', section: 'Distribution', icon: Smartphone });
    items.push({ id: 'logs', label: "Journaux d'activité", shortLabel: 'Journaux', section: 'Système', icon: ScrollText });
    if (user.role === 'super_admin') {
      items.push({ id: 'settings', label: 'Paramètres API & Résilience', shortLabel: 'API Geny', section: 'Système', icon: Settings });
    }
    return items;
  }

  const resellerItems: NavItem[] = [
    { id: 'dashboard', label: 'Tableau de bord', shortLabel: 'Accueil', section: 'Activité', icon: LayoutDashboard },
    { id: 'buy', label: 'Acheter un forfait', shortLabel: 'Acheter', section: 'Activité', icon: ShoppingCart },
    { id: 'wallet', label: 'Mon Wallet', shortLabel: 'Wallet', section: 'Activité', icon: Wallet },
    { id: 'orders', label: 'Mes commandes', shortLabel: 'Commandes', section: 'Ventes & Clients', icon: Package },
    { id: 'tokens', label: 'Mes tokens', shortLabel: 'Tokens', section: 'Ventes & Clients', icon: KeyRound },
  ];
  if (user.reseller_profile?.pricing_policy.allow_clients_module !== false) {
    resellerItems.push({
      id: 'clients',
      label: 'Mes clients',
      shortLabel: 'Clients',
      section: 'Ventes & Clients',
      icon: UserCheck,
    });
  }
  resellerItems.push(
    { id: 'apps', label: 'Applications clients', shortLabel: 'Apps VPN', section: 'Distribution', icon: Smartphone },
    { id: 'stats', label: 'Mes statistiques', shortLabel: 'Stats', section: 'Compte', icon: BarChart3 },
    { id: 'profile', label: 'Mon profil', shortLabel: 'Profil', section: 'Compte', icon: UserCircle }
  );
  return resellerItems;
}

interface AppShellProps {
  user: UserAccount;
  navItems: NavItem[];
  activeTab: string;
  onSelectTab: (tab: string) => void;
  onLogout: () => void;
  onRefresh?: () => void | Promise<unknown>;
  refreshKey?: number;
  notifications?: KlyoNotification[];
  onMarkNotificationsRead?: () => void;
  streamState?: RealtimeStreamState;
  primaryAction?: ReactNode;
  children: ReactNode;
}

export function AppShell({
  user,
  navItems,
  activeTab,
  onSelectTab,
  onLogout,
  onRefresh,
  refreshKey = 0,
  notifications = [],
  onMarkNotificationsRead,
  streamState,
  primaryAction,
  children,
}: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [headerSweeping, setHeaderSweeping] = useState(false);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const activeLabel = navItems.find((item) => item.id === activeTab)?.label || 'Espace';
  const spaceKind =
    user.role === 'super_admin'
      ? 'Super Administrateur'
      : user.role === 'admin'
      ? 'Administrateur'
      : user.role === 'partner_admin'
      ? 'Partenaire API'
      : user.role === 'distributor'
      ? 'Distributeur'
      : 'Espace Revendeur';
  const workspaceName =
    user.tenant_config?.brand_name ||
    (user.reseller_profile?.reseller_code ? `Revendeur · ${user.reseller_profile.reseller_code}` : user.name);
  const unreadCount = notifications.filter((n) => !n.read_at).length;

  const groupedSections: Array<{ title: string; items: NavItem[] }> = [];
  for (const item of navItems) {
    const title = item.section || 'Navigation';
    let group = groupedSections.find((g) => g.title === title);
    if (!group) {
      group = { title, items: [] };
      groupedSections.push(group);
    }
    group.items.push(item);
  }

  const mobilePriorityIds =
    user.role === 'reseller'
      ? ['dashboard', 'buy', 'orders', 'tokens']
      : ['overview', 'orders', 'payouts', 'resellers'];
  const mobileQuickItems = navItems
    .filter((i) => mobilePriorityIds.includes(i.id))
    .slice(0, 4);

  async function handleGlobalRefresh() {
    setHeaderSweeping(true);
    try {
      await Promise.resolve(onRefresh?.());
    } finally {
      window.setTimeout(() => setHeaderSweeping(false), 480);
    }
  }

  return (
    <div className="min-h-screen bg-[#F4F6FA] dark:bg-[#080E1A] text-[#0B1F3A] dark:text-slate-100 pb-24 lg:pb-14 relative selection:bg-[#0B1F3A] selection:text-white dark:selection:bg-[#2563EB]">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-80 bg-[radial-gradient(ellipse_at_top,rgba(29,78,216,0.045),transparent_65%)] dark:bg-[radial-gradient(ellipse_at_top,rgba(37,99,235,0.12),transparent_65%)]"
      />

      {/* Sticky Frosted Top Breadcrumb Bar */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#0F172A]/90 backdrop-blur-xl border-b border-slate-200/90 dark:border-slate-800 overflow-x-clip">
        <div className="max-w-[1380px] mx-auto px-3.5 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2.5 sm:gap-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              aria-label="Ouvrir la navigation"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-[#0B1F3A] dark:hover:text-white rounded-xl"
            >
              <Menu className="w-5 h-5" />
            </button>

            <KlyoLogo size="sm" />

            <div className="flex items-center gap-2 min-w-0 text-sm overflow-hidden">
              <span className="text-slate-300 dark:text-slate-600 shrink-0" aria-hidden="true">/</span>
              <AnimatePresence mode="wait" initial={false}>
                <motion.h1
                  key={activeTab}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.15, ease: EASE }}
                  className="font-display font-semibold text-[#0B1F3A] dark:text-white text-xs sm:text-sm truncate"
                >
                  {activeLabel}
                </motion.h1>
              </AnimatePresence>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              title="Recherche rapide (Ctrl+K)"
              aria-label="Recherche rapide"
              className="inline-flex items-center gap-2 min-h-[38px] px-2.5 sm:px-3 rounded-xl border border-slate-200 dark:border-slate-700/90 bg-white dark:bg-[#152036] hover:bg-slate-50 dark:hover:bg-[#1D2B48] text-slate-600 dark:text-slate-300 text-xs font-medium transition-colors"
            >
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden md:inline">Rechercher</span>
              <kbd className="hidden xl:inline-block px-1.5 py-0.5 text-[10px] font-mono bg-slate-100 dark:bg-slate-800 rounded text-slate-500 dark:text-slate-400">
                Ctrl+K
              </kbd>
            </button>

            {/* One-tap Light/Dark Switcher */}
            <ThemeToggle />

            {onRefresh && (
              <RefreshButton
                onRefresh={handleGlobalRefresh}
                iconOnly
                title="Actualiser la vue"
                className="!min-h-[38px] !h-[38px] !w-[38px] !min-w-[38px]"
              />
            )}

            <PWAInstallButton compact />

            {user.role === 'reseller' && (
              <div className="relative">
                <button
                  type="button"
                  aria-label={`Notifications (${unreadCount} non lues)`}
                  onClick={() => {
                    const next = !notifOpen;
                    setNotifOpen(next);
                    if (next && unreadCount > 0 && onMarkNotificationsRead) {
                      onMarkNotificationsRead();
                    }
                  }}
                  className="relative min-w-[38px] min-h-[38px] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-[#0B1F3A] dark:hover:text-white bg-white dark:bg-[#152036] hover:bg-slate-50 dark:hover:bg-[#1D2B48] border border-slate-200 dark:border-slate-700 rounded-xl transition-colors"
                >
                  <Bell className="w-4 h-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 px-1 min-w-[17px] h-[17px] text-[10px] font-bold bg-[#1D4ED8] dark:bg-blue-500 text-white rounded-md flex items-center justify-center tabular-nums">
                      {unreadCount}
                    </span>
                  )}
                </button>

                <AnimatePresence>
                  {notifOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 6, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 4, scale: 0.98 }}
                      transition={{ duration: 0.15, ease: EASE }}
                      className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] klyo-panel shadow-xl z-40 p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                        <span className="text-xs font-semibold text-[#0B1F3A] dark:text-white">Notifications</span>
                        <button
                          type="button"
                          onClick={() => setNotifOpen(false)}
                          className="text-xs text-slate-500 dark:text-slate-400 hover:text-[#0B1F3A] dark:hover:text-white"
                        >
                          Fermer
                        </button>
                      </div>
                      {notifications.length === 0 ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                          Aucune notification récente.
                        </p>
                      ) : (
                        <ul className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                          {notifications.slice(0, 10).map((n) => (
                            <li key={n.id} className="py-2.5 space-y-0.5">
                              <p className="text-xs font-semibold text-[#0B1F3A] dark:text-white">{n.title}</p>
                              <p className="text-xs text-slate-600 dark:text-slate-300">{n.message}</p>
                              <p className="text-[11px] text-slate-400 dark:text-slate-500 font-mono tabular-nums">
                                {formatUnixDate(n.created_at)}
                              </p>
                            </li>
                          ))}
                        </ul>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}

            {primaryAction}

            <button
              type="button"
              onClick={onLogout}
              title="Déconnexion"
              className="hidden sm:inline-flex min-h-[38px] px-3 rounded-xl bg-rose-50/80 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-300 text-xs font-semibold items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Déconnexion</span>
            </button>
          </div>
        </div>

        {/* Hairline refresh progress sweep */}
        {headerSweeping && (
          <div className="absolute inset-x-0 bottom-0 h-[2px] bg-slate-100 dark:bg-slate-800 overflow-hidden" aria-hidden="true">
            <div className="h-full w-1/3 bg-[#1D4ED8] dark:bg-blue-400 klyo-header-sweep" />
          </div>
        )}
      </header>

      {/* Editorial Workspace Grid: Floating Dual-Card Sidebar + Fluid Content */}
      <div className="relative z-10 max-w-[1380px] mx-auto px-3.5 sm:px-6 pt-5 sm:pt-7 grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-6 items-start">
        <aside className="hidden lg:block lg:sticky lg:top-22 space-y-4">
          {/* Card 1: Navigation Links with Sliding Active Indicator */}
          <div className="klyo-panel p-2.5">
            <nav aria-label="Navigation principale" className="space-y-4">
              {groupedSections.map((group) => (
                <div key={group.title} className="space-y-1">
                  <p className="px-3 pt-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                    {group.title}
                  </p>
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onSelectTab(item.id)}
                        className={`relative w-full flex items-center gap-2.5 px-3 min-h-[38px] py-2 text-xs rounded-xl transition-colors text-left whitespace-nowrap ${
                          active
                            ? 'text-white font-semibold'
                            : 'text-slate-600 dark:text-slate-300 font-medium hover:bg-slate-100/80 dark:hover:bg-[#17233B] hover:text-[#0B1F3A] dark:hover:text-white'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="klyo-sidebar-active-bg"
                            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                            className="absolute inset-0 rounded-xl bg-[#0B1F3A] dark:bg-[#2563EB] shadow-xs"
                            aria-hidden="true"
                          />
                        )}
                        <Icon
                          className={`relative z-10 w-4 h-4 shrink-0 transition-colors ${
                            active ? 'text-white' : 'text-slate-400 dark:text-slate-500'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="relative z-10 truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </nav>
          </div>

          {/* Card 2: Workspace Identity, Live Status & Quick Logout */}
          <div className="klyo-panel p-4 space-y-3 text-xs">
            <div className="space-y-1">
              <p className="text-[11px] font-semibold text-[#1D4ED8] dark:text-blue-400">{spaceKind}</p>
              <p className="font-display font-bold text-sm text-[#0B1F3A] dark:text-white truncate">
                {workspaceName}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{user.email}</p>
            </div>

            {streamState && (
              <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                <Activity
                  className={`w-3.5 h-3.5 shrink-0 ${
                    streamState === 'live'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : streamState === 'reconnecting'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                  aria-hidden="true"
                />
                <span>
                  {streamState === 'live'
                    ? 'Flux temps réel actif'
                    : streamState === 'reconnecting'
                    ? 'Reconnexion temps réel…'
                    : 'Connexion temps réel…'}
                </span>
              </div>
            )}

            <button type="button" onClick={onLogout} className="klyo-btn-secondary w-full !min-h-[36px]">
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              Déconnexion
            </button>
          </div>
        </aside>

        {/* Main Viewport with Smooth Tab Transition Choreography */}
        <main className="min-w-0 w-full">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={`${activeTab}:${refreshKey}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.19, ease: EASE }}
            >
              {children}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Animated Mobile Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 bg-[#0B1F3A]/45 dark:bg-black/70 backdrop-blur-[2px]"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.24, ease: EASE }}
              className="relative w-72 max-w-[85vw] bg-white dark:bg-[#0F172A] h-full flex flex-col border-r border-slate-200 dark:border-slate-800 z-10 shadow-2xl"
            >
              <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800">
                <KlyoLogo size="sm" />
                <div className="flex items-center gap-1.5">
                  <ThemeToggle />
                  <button
                    type="button"
                    aria-label="Fermer le menu"
                    onClick={() => setMobileMenuOpen(false)}
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-[#0B1F3A] dark:hover:text-white -mr-2"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>
              <nav aria-label="Menu mobile" className="flex-1 p-3 space-y-4 overflow-y-auto">
                {groupedSections.map((group) => (
                  <div key={group.title} className="space-y-1">
                    <p className="px-3 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                      {group.title}
                    </p>
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const active = activeTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            onSelectTab(item.id);
                            setMobileMenuOpen(false);
                          }}
                          className={`w-full flex items-center gap-3 px-3 min-h-[44px] py-2.5 text-sm rounded-xl text-left transition-colors ${
                            active
                              ? 'bg-[#0B1F3A] dark:bg-[#2563EB] text-white font-semibold'
                              : 'text-slate-700 dark:text-slate-200 font-medium hover:bg-slate-100 dark:hover:bg-[#17233B]'
                          }`}
                        >
                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              active ? 'text-white' : 'text-slate-400 dark:text-slate-500'
                            }`}
                            aria-hidden="true"
                          />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                ))}
              </nav>
              <div className="p-4 border-t border-slate-200/80 dark:border-slate-800 space-y-3 bg-[#F8FAFC] dark:bg-[#0B1221]">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#0B1F3A] dark:text-white truncate">{workspaceName}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{spaceKind}</p>
                </div>
                <button type="button" onClick={onLogout} className="klyo-btn-secondary w-full">
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  Déconnexion
                </button>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Mobile Bottom Quick Navigation with Sliding Pill */}
      <nav
        aria-label="Accès rapide mobile"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-[60px] bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-xl border-t border-slate-200 dark:border-slate-800 px-1.5 flex items-center justify-around"
      >
        {mobileQuickItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 px-2 min-h-[44px] rounded-xl min-w-[60px] text-[10.5px] font-medium transition-colors ${
                active
                  ? 'text-white font-semibold'
                  : 'text-slate-500 dark:text-slate-400 hover:text-[#0B1F3A] dark:hover:text-white'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="klyo-mobile-active-bg"
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  className="absolute inset-0 rounded-xl bg-[#0B1F3A] dark:bg-[#2563EB]"
                  aria-hidden="true"
                />
              )}
              <Icon
                className={`relative z-10 w-4 h-4 ${
                  active ? 'text-white' : 'text-slate-400 dark:text-slate-500'
                }`}
                aria-hidden="true"
              />
              <span className="relative z-10 truncate max-w-[68px]">{item.shortLabel || item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 px-2 min-h-[44px] rounded-xl min-w-[60px] text-[10.5px] font-medium text-slate-500 dark:text-slate-400 hover:text-[#0B1F3A] dark:hover:text-white"
        >
          <MoreHorizontal className="w-4 h-4 text-slate-400 dark:text-slate-500" aria-hidden="true" />
          <span>Plus</span>
        </button>
      </nav>
      <OfflineIndicator />
      <GlobalSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onNavigate={onSelectTab}
      />
    </div>
  );
}
