import { useEffect, useState, type FormEvent } from 'react';
import { ShieldCheck } from 'lucide-react';
import { apiFetch, ApiError } from '../../api/client';
import type { AdminPermissions, UserAccount } from '../../shared/types';
import { AccountStatusLabel } from '../common/StatusBadge';
import { AlertBanner, PageBanner, TableSkeleton } from '../common/SurfacePrimitives';

const PERMISSION_LABELS: Array<{ key: keyof AdminPermissions; label: string }> = [
  { key: 'manage_resellers', label: 'Gérer les revendeurs' },
  { key: 'view_orders', label: 'Consulter toutes les commandes' },
  { key: 'handle_incidents', label: 'Traiter incidents et rafraîchissements' },
  { key: 'view_reports', label: 'Consulter les rapports et marges' },
  { key: 'manage_catalog', label: 'Synchroniser et tarifer le catalogue' },
];

export function AdminsView() {
  const [admins, setAdmins] = useState<UserAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [perms, setPerms] = useState<AdminPermissions>({
    manage_resellers: true,
    view_orders: true,
    handle_incidents: true,
    view_reports: true,
    manage_catalog: false,
  });
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const res = await apiFetch<{ admins: UserAccount[] }>('/api/admin/admins');
      setAdmins(res.admins);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await apiFetch('/api/admin/admins', {
        method: 'POST',
        body: { name, email, password, permissions: perms },
      });
      setName('');
      setEmail('');
      setPassword('');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Création impossible.');
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(a: UserAccount) {
    await apiFetch(`/api/admin/admins/${a.id}`, {
      method: 'PUT',
      body: { status: a.status === 'active' ? 'suspended' : 'active' },
    });
    await load();
  }

  async function togglePermission(a: UserAccount, key: keyof AdminPermissions) {
    const next = { ...a.permissions, [key]: !a.permissions[key] };
    await apiFetch(`/api/admin/admins/${a.id}`, {
      method: 'PUT',
      body: { permissions: next },
    });
    await load();
  }

  return (
    <div className="space-y-5 klyo-view-enter">
      <PageBanner
        icon={ShieldCheck}
        title="Administrateurs & Permissions"
        subtitle="Attribuez des rôles précis aux collaborateurs et activez ou suspendez leur accès."
        action={
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {admins.length} compte(s)
          </span>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleCreate} className="lg:col-span-4 klyo-panel p-5 sm:p-6 space-y-4">
          <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white border-b border-slate-100 dark:border-slate-800/80 pb-3.5">
            Ajouter un administrateur
          </h2>
          {error && <AlertBanner tone="error">{error}</AlertBanner>}

          <div>
            <label htmlFor="adm-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Nom complet
            </label>
            <input
              id="adm-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="klyo-input"
            />
          </div>
          <div>
            <label htmlFor="adm-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Email
            </label>
            <input
              id="adm-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="klyo-input"
            />
          </div>
          <div>
            <label htmlFor="adm-pass" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Mot de passe (8+ car.)
            </label>
            <input
              id="adm-pass"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="klyo-input"
            />
          </div>

          <div className="space-y-2 border-t border-slate-100 dark:border-slate-800/80 pt-3.5">
            <p className="text-xs font-semibold text-[#0B1F3A] dark:text-white">Permissions accordées</p>
            {PERMISSION_LABELS.map((item) => (
              <label key={item.key} className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={perms[item.key]}
                  onChange={(e) => setPerms({ ...perms, [item.key]: e.target.checked })}
                  className="rounded border-slate-300 dark:border-slate-700 text-[#0B1F3A] dark:text-blue-500"
                />
                {item.label}
              </label>
            ))}
          </div>

          <button type="submit" disabled={saving} className="klyo-btn-primary w-full">
            {saving ? 'Création…' : 'Créer l’administrateur'}
          </button>
        </form>

        <div className="lg:col-span-8 klyo-panel overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800">
            <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
              Équipe d’administration
            </h2>
          </div>
          {loading ? (
            <TableSkeleton rows={3} />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {admins.map((a) => (
                <div
                  key={a.id}
                  className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 klyo-row-hover"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2.5">
                      <span className="font-semibold text-sm text-[#0B1F3A] dark:text-white">{a.name}</span>
                      <AccountStatusLabel status={a.status} />
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {a.email} · {a.role === 'super_admin' ? 'Super Administrateur' : 'Administrateur'}
                    </p>
                    {a.role === 'admin' && (
                      <div className="flex flex-wrap gap-1.5 pt-1.5">
                        {PERMISSION_LABELS.map((p) => (
                          <button
                            key={p.key}
                            type="button"
                            onClick={() => togglePermission(a, p.key)}
                            className={`px-2.5 py-1 text-[11px] font-medium rounded-lg border transition-colors ${
                              a.permissions[p.key]
                                ? 'bg-[#EFF4FF] text-[#0B1F3A] border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-800/70'
                                : 'bg-white text-slate-400 border-slate-200 hover:text-slate-600 dark:bg-[#0B1221] dark:text-slate-500 dark:border-slate-800 dark:hover:text-slate-300'
                            }`}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  {a.role === 'admin' && (
                    <button
                      type="button"
                      onClick={() => toggleStatus(a)}
                      className="text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 hover:text-[#0B1F3A] dark:hover:text-blue-300 whitespace-nowrap self-start sm:self-center transition-colors"
                    >
                      {a.status === 'active' ? 'Suspendre' : 'Réactiver'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
