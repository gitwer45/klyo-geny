import { useEffect, useState, type FormEvent } from 'react';
import { ShoppingCart, Trash2, UserPlus, Users } from 'lucide-react';
import { apiFetch, ApiError } from '../../api/client';
import type { ResellerCustomer } from '../../shared/types';
import { formatUnixDate } from '../common/StatusBadge';
import { AlertBanner, EmptyState, PageBanner, TableSkeleton } from '../common/SurfacePrimitives';

export function ResellerClientsView({
  onSellToCustomer,
}: {
  onSellToCustomer?: (customer: ResellerCustomer) => void;
}) {
  const [customers, setCustomers] = useState<ResellerCustomer[]>([]);
  const [loading, setLoading] = useState(true);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const res = await apiFetch<{ customers: ResellerCustomer[] }>('/api/reseller/customers');
      setCustomers(res.customers);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await apiFetch('/api/reseller/customers', {
        method: 'POST',
        body: { full_name: fullName, phone, notes },
      });
      setFullName('');
      setPhone('');
      setNotes('');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Ajout impossible.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: number) {
    await apiFetch(`/api/reseller/customers/${id}`, { method: 'DELETE' });
    await load();
  }

  return (
    <div className="space-y-5 klyo-view-enter">
      <PageBanner
        icon={Users}
        title="Carnet clients"
        subtitle="Enregistrez vos clients habituels pour pré-remplir leur référence lors d’une vente."
        action={
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {customers.length} client(s)
          </span>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleAdd} className="lg:col-span-4 klyo-panel p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800/80 pb-3.5">
            <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
              Nouveau client final
            </h2>
            <UserPlus className="w-4 h-4 text-slate-400 dark:text-slate-500" aria-hidden="true" />
          </div>

          {error && <AlertBanner tone="error">{error}</AlertBanner>}

          <div>
            <label htmlFor="cli-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Nom du client
            </label>
            <input
              id="cli-name"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Ex. Marc Essomba"
              className="klyo-input"
            />
          </div>
          <div>
            <label htmlFor="cli-phone" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Téléphone
            </label>
            <input
              id="cli-phone"
              type="text"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="6XXXXXXXX"
              className="klyo-input font-mono"
            />
          </div>
          <div>
            <label htmlFor="cli-notes" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Note commerciale
            </label>
            <textarea
              id="cli-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Forfait habituel, repère…"
              className="klyo-input !min-h-[76px]"
            />
          </div>
          <button type="submit" disabled={saving} className="klyo-btn-primary w-full">
            {saving ? 'Enregistrement…' : 'Ajouter le client'}
          </button>
        </form>

        <div className="lg:col-span-8 klyo-panel overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
              Mes clients enregistrés
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {customers.length} client(s)
            </span>
          </div>

          {loading ? (
            <TableSkeleton rows={5} />
          ) : customers.length === 0 ? (
            <EmptyState
              icon={Users}
              title="Aucun client enregistré"
              description="Ajoutez vos clients réguliers pour lancer une vente en un geste."
            />
          ) : (
            <>
              {/* Mobile Client Cards */}
              <div className="sm:hidden divide-y divide-slate-100 dark:divide-slate-800/80">
                {customers.map((c) => (
                  <div key={c.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-sm text-[#0B1F3A] dark:text-white">{c.full_name}</p>
                        <p className="font-mono text-xs text-slate-600 dark:text-slate-400 mt-0.5">{c.phone}</p>
                      </div>
                      <button
                        type="button"
                        aria-label={`Supprimer ${c.full_name}`}
                        onClick={() => handleDelete(c.id)}
                        className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-slate-400 dark:text-slate-500 hover:text-rose-700 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                    {c.notes && <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{c.notes}</p>}
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                        {formatUnixDate(c.created_at)}
                      </span>
                      {onSellToCustomer && (
                        <button
                          type="button"
                          onClick={() => onSellToCustomer(c)}
                          className="klyo-btn-secondary !min-h-[38px] !text-[#1D4ED8] dark:!text-blue-300 !border-blue-200 dark:!border-blue-800/70 hover:!bg-[#F0F5FF] dark:hover:!bg-blue-950/50 whitespace-nowrap"
                        >
                          <ShoppingCart className="w-3.5 h-3.5" aria-hidden="true" />
                          Vendre
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="klyo-table-head">
                      <th className="py-2.5 px-4">Nom</th>
                      <th className="py-2.5 px-4">Téléphone</th>
                      <th className="py-2.5 px-4">Note</th>
                      <th className="py-2.5 px-4">Ajouté le</th>
                      <th className="py-2.5 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                    {customers.map((c) => (
                      <tr key={c.id} className="klyo-row-hover">
                        <td className="py-3.5 px-4 font-medium text-[#0B1F3A] dark:text-white">{c.full_name}</td>
                        <td className="py-3.5 px-4 font-mono text-xs text-slate-700 dark:text-slate-300">
                          {c.phone}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-400">
                          {c.notes || '—'}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatUnixDate(c.created_at)}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center gap-2">
                            {onSellToCustomer && (
                              <button
                                type="button"
                                onClick={() => onSellToCustomer(c)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1D4ED8] dark:text-blue-300 bg-[#F0F5FF] dark:bg-blue-500/15 hover:bg-blue-100/80 dark:hover:bg-blue-500/25 border border-blue-200/80 dark:border-blue-800/70 rounded-lg whitespace-nowrap transition-colors"
                              >
                                <ShoppingCart className="w-3.5 h-3.5" aria-hidden="true" />
                                Vendre
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label={`Supprimer ${c.full_name}`}
                              onClick={() => handleDelete(c.id)}
                              className="p-2 rounded-lg text-slate-400 dark:text-slate-500 hover:text-rose-700 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
