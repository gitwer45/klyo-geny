import { useCallback, useEffect, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { apiFetch, getAuthToken, setAuthToken } from './api/client';
import type {
  KlyoNotification,
  KlyoRealtimeEvent,
  ResellerCustomer,
  UserAccount,
} from './shared/types';
import { useKlyoRealtime } from './hooks/useKlyoRealtime';
import { AuthScreen } from './components/AuthScreen';
import { AppShell, getNavItemsForUser } from './components/AppShell';
import { AdminOverview } from './components/admin/AdminOverview';
import { ResellersView } from './components/admin/ResellersView';
import { AdminsView } from './components/admin/AdminsView';
import { CatalogView } from './components/admin/CatalogView';
import { AdminOrdersView } from './components/admin/AdminOrdersView';
import { MarginsLedgerView } from './components/admin/MarginsLedgerView';
import { ReportsView } from './components/admin/ReportsView';
import { WebhooksView } from './components/admin/WebhooksView';
import { LogsView } from './components/admin/LogsView';
import { ApiSettingsView } from './components/admin/ApiSettingsView';
import { TenantsView } from './components/admin/TenantsView';
import { PayoutsView } from './components/admin/PayoutsView';
import { AutomationView } from './components/admin/AutomationView';
import { ClientAppsView } from './components/common/ClientAppsView';
import { ResellerDashboard } from './components/reseller/ResellerDashboard';
import { BuyPlanView } from './components/reseller/BuyPlanView';
import { ResellerOrdersView } from './components/reseller/ResellerOrdersView';
import { ResellerTokensView } from './components/reseller/ResellerTokensView';
import { ResellerClientsView } from './components/reseller/ResellerClientsView';
import { ResellerStatsView } from './components/reseller/ResellerStatsView';
import { ResellerProfileView } from './components/reseller/ResellerProfileView';
import { ResellerWalletView } from './components/reseller/ResellerWalletView';
import { AdminWalletView } from './components/admin/AdminWalletView';
import { ForcePasswordChangeScreen } from './components/common/ForcePasswordChangeScreen';
import { PublicShopView } from './components/public/PublicShopView';

export default function App() {
  const [bootLoading, setBootLoading] = useState(true);
  const [claimed, setClaimed] = useState(true);
  const [envAdminConfigured, setEnvAdminConfigured] = useState(false);
  const [user, setUser] = useState<UserAccount | null>(null);
  const [activeTab, setActiveTab] = useState<string>('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [notifications, setNotifications] = useState<KlyoNotification[]>([]);
  const [lastRealtimeEvent, setLastRealtimeEvent] = useState<KlyoRealtimeEvent | null>(null);
  const [preselectedCustomer, setPreselectedCustomer] = useState<ResellerCustomer | null>(null);
  const [preselectedTopupCode, setPreselectedTopupCode] = useState<string | null>(null);

  const publicShopMatch =
    typeof window !== 'undefined' ? window.location.pathname.match(/^\/buy\/([A-Za-z0-9_-]+)\/?$/) : null;
  const publicShopCode = publicShopMatch ? publicShopMatch[1] : null;

  useEffect(() => {
    if (publicShopCode) {
      setBootLoading(false);
      return;
    }
    async function init() {
      try {
        const status = await apiFetch<{ claimed: boolean; env_admin_configured: boolean }>(
          '/api/auth/status'
        );
        setClaimed(status.claimed);
        setEnvAdminConfigured(status.env_admin_configured);
        if (getAuthToken()) {
          const me = await apiFetch<{ user: UserAccount }>('/api/auth/me');
          setUser(me.user);
        }
      } catch {
        setAuthToken(null);
        setUser(null);
      } finally {
        setBootLoading(false);
      }
    }
    init();
  }, [publicShopCode]);

  useEffect(() => {
    if (!user) return;
    const items = getNavItemsForUser(user);
    if (!activeTab || !items.some((i) => i.id === activeTab)) {
      setActiveTab(items[0].id);
    }
    if (user.role === 'reseller') {
      apiFetch<{ notifications: KlyoNotification[] }>('/api/reseller/notifications')
        .then((res) => setNotifications(res.notifications))
        .catch(() => undefined);
    }
  }, [user]);

  const handleRealtimeEvent = useCallback((event: KlyoRealtimeEvent) => {
    if (event.type === 'connected') return;
    setLastRealtimeEvent(event);
    if (event.type === 'notification.created' && event.notification) {
      const incoming = event.notification;
      setNotifications((prev) => {
        if (prev.some((n) => n.id === incoming.id)) return prev;
        return [incoming, ...prev].slice(0, 30);
      });
    }
  }, []);

  const streamState = useKlyoRealtime(Boolean(user), handleRealtimeEvent);

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    setActiveTab('');
    setNotifications([]);
    setLastRealtimeEvent(null);
    setPreselectedCustomer(null);
    const status = await apiFetch<{ claimed: boolean; env_admin_configured: boolean }>('/api/auth/status').catch(
      () => ({ claimed: true, env_admin_configured: false })
    );
    setClaimed(status.claimed);
  }

  async function handleMarkNotificationsRead() {
    await apiFetch('/api/reseller/notifications/read', { method: 'POST' }).catch(() => undefined);
    setNotifications((prev) => prev.map((n) => ({ ...n, read_at: n.read_at || Math.floor(Date.now() / 1000) })));
  }

  async function handleGlobalRefresh() {
    setRefreshKey((k) => k + 1);
    if (user?.role === 'reseller') {
      await apiFetch<{ notifications: KlyoNotification[] }>('/api/reseller/notifications')
        .then((res) => setNotifications(res.notifications))
        .catch(() => undefined);
    }
  }

  async function refreshCurrentUser() {
    if (!getAuthToken()) return;
    try {
      const me = await apiFetch<{ user: UserAccount }>('/api/auth/me');
      setUser(me.user);
    } catch {
      // ignore
    }
  }

  if (publicShopCode) {
    return (
      <MotionConfig reducedMotion="user">
        <PublicShopView resellerCode={publicShopCode} />
      </MotionConfig>
    );
  }

  if (bootLoading) {
    return (
      <div className="min-h-screen bg-[#F4F6FA] dark:bg-[#080E1A] flex flex-col items-center justify-center gap-3.5">
        <div className="w-11 h-11 rounded-xl bg-[#0B1F3A] dark:bg-[#2563EB] text-white font-display font-bold text-lg flex items-center justify-center shadow-md">
          K
        </div>
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Chargement de l’espace sécurisé…</p>
      </div>
    );
  }

  if (!user) {
    return (
      <MotionConfig reducedMotion="user">
        <AuthScreen
          claimed={claimed}
          envAdminConfigured={envAdminConfigured}
          onAuthenticated={(u) => {
            setClaimed(true);
            setUser(u);
            const items = getNavItemsForUser(u);
            setActiveTab(items[0].id);
          }}
        />
      </MotionConfig>
    );
  }

  if (user.must_change_password) {
    return (
      <MotionConfig reducedMotion="user">
        <ForcePasswordChangeScreen
          user={user}
          onPasswordChanged={(updatedUser) => setUser(updatedUser)}
          onLogout={handleLogout}
        />
      </MotionConfig>
    );
  }

  const navItems = getNavItemsForUser(user);
  const primaryAction =
    user.role === 'reseller' ? (
      activeTab !== 'buy' ? (
        <button
          type="button"
          onClick={() => setActiveTab('buy')}
          className="klyo-btn-primary !min-h-[38px] !px-3.5 !text-xs whitespace-nowrap shrink-0"
        >
          Acheter un forfait
        </button>
      ) : null
    ) : activeTab !== 'orders' ? (
      <button
        type="button"
        onClick={() => setActiveTab('orders')}
        className="klyo-btn-primary !min-h-[38px] !px-3.5 !text-xs whitespace-nowrap shrink-0"
      >
        Suivi commandes
      </button>
    ) : null;

  function renderView() {
    if (!user) return null;
    if (user.role === 'reseller') {
      switch (activeTab) {
        case 'buy':
          return (
            <BuyPlanView
              key={refreshKey}
              defaultPhone={user.phone}
              walletBalanceXaf={user.reseller_profile?.wallet_balance_xaf ?? 0}
              preselectedCustomer={preselectedCustomer}
              onClearPreselectedCustomer={() => setPreselectedCustomer(null)}
              preselectedTopupCode={preselectedTopupCode}
              onClearPreselectedTopupCode={() => setPreselectedTopupCode(null)}
              onRefreshUser={refreshCurrentUser}
              lastRealtimeEvent={lastRealtimeEvent}
            />
          );
        case 'wallet':
          return <ResellerWalletView key={refreshKey} onBalanceUpdated={refreshCurrentUser} />;
        case 'orders':
          return <ResellerOrdersView key={refreshKey} lastRealtimeEvent={lastRealtimeEvent} />;
        case 'tokens':
          return <ResellerTokensView key={refreshKey} lastRealtimeEvent={lastRealtimeEvent} />;
        case 'clients':
          return (
            <ResellerClientsView
              key={refreshKey}
              onSellToCustomer={(customer) => {
                setPreselectedCustomer(customer);
                setActiveTab('buy');
              }}
            />
          );
        case 'apps':
          return <ClientAppsView key={refreshKey} />;
        case 'stats':
          return <ResellerStatsView key={refreshKey} />;
        case 'profile':
          return <ResellerProfileView key={refreshKey} user={user} />;
        case 'dashboard':
        default:
          return (
            <ResellerDashboard
              key={refreshKey}
              onNavigate={setActiveTab}
              onTopupExpiringCode={(code) => {
                setPreselectedTopupCode(code);
                setActiveTab('buy');
              }}
              lastRealtimeEvent={lastRealtimeEvent}
            />
          );
      }
    }

    switch (activeTab) {
      case 'resellers':
        return <ResellersView key={refreshKey} />;
      case 'tenants':
        return <TenantsView key={refreshKey} currentUserRole={user.role} />;
      case 'admins':
        return <AdminsView key={refreshKey} />;
      case 'catalog':
        return (
          <CatalogView
            key={refreshKey}
            canManage={user.role === 'super_admin' || user.permissions.manage_catalog}
            lastRealtimeEvent={lastRealtimeEvent}
          />
        );
      case 'orders':
        return (
          <AdminOrdersView
            key={refreshKey}
            canHandleIncidents={user.role === 'super_admin' || user.permissions.handle_incidents}
            lastRealtimeEvent={lastRealtimeEvent}
          />
        );
      case 'ledger':
        return <MarginsLedgerView key={refreshKey} />;
      case 'wallet':
        return <AdminWalletView key={refreshKey} />;
      case 'payouts':
        return <PayoutsView key={refreshKey} lastRealtimeEvent={lastRealtimeEvent} />;
      case 'automation':
        return <AutomationView key={refreshKey} />;
      case 'reports':
        return <ReportsView key={refreshKey} />;
      case 'webhooks':
        return <WebhooksView key={refreshKey} lastRealtimeEvent={lastRealtimeEvent} />;
      case 'apps':
        return <ClientAppsView key={refreshKey} />;
      case 'logs':
        return <LogsView key={refreshKey} />;
      case 'settings':
        return <ApiSettingsView key={refreshKey} />;
      case 'overview':
      default:
        return <AdminOverview key={refreshKey} lastRealtimeEvent={lastRealtimeEvent} />;
    }
  }

  return (
    <MotionConfig reducedMotion="user">
      <AppShell
        user={user}
        navItems={navItems}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onLogout={handleLogout}
        onRefresh={handleGlobalRefresh}
        refreshKey={refreshKey}
        notifications={notifications}
        onMarkNotificationsRead={handleMarkNotificationsRead}
        streamState={streamState}
        primaryAction={primaryAction}
      >
        {renderView()}
      </AppShell>
    </MotionConfig>
  );
}
