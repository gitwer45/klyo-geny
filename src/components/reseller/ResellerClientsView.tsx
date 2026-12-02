import { useEffect, useState, type FormEvent } from 'react';
import { ShoppingCart, Trash2, UserPlus, Users } from 'lucide-react';
import { apiFetch, ApiError } from '../../api/client';
import type { ResellerCustomer } from '../../shared/types';
import { formatUnixDate } from '../common/StatusBadge';
import { AlertBanner, EmptyState, TableSkeleton } from '../common/SurfacePrimitives';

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
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start klyo-view-enter">
      <form onSubmit={handleAdd} className="lg:col-span-4 klyo-panel p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
          <h2 className="font-display text-sm font-semibold text-[#0B1F3A]">Nouveau client final</h2>
          <UserPlus className="w-4 h-4 text-slate-400" aria-hidden="true" />
        </div>

        {error && <AlertBanner tone="error">{error}</AlertBanner>}

        <div>
          <label htmlFor="cli-name" className="block text-xs font-medium text-slate-700 mb-1.5">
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
          <label htmlFor="cli-phone" className="block text-xs font-medium text-slate-700 mb-1.5">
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
          <label htmlFor="cli-notes" className="block text-xs font-medium text-slate-700 mb-1.5">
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
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-[#0B1F3A]">Mes clients enregistrés</h2>
          <span className="text-xs text-slate-500 tabular-nums">{customers.length} client(s)</span>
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
            <div className="sm:hidden divide-y divide-slate-100">
              {customers.map((c) => (
                <div key={c.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-sm text-[#0B1F3A]">{c.full_name}</p>
                      <p className="font-mono text-xs text-slate-600 mt-0.5">{c.phone}</p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Supprimer ${c.full_name}`}
                      onClick={() => handleDelete(c.id)}
                      className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                  {c.notes && <p className="text-xs text-slate-600 leading-relaxed">{c.notes}</p>}
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      {formatUnixDate(c.created_at)}
                    </span>
                    {onSellToCustomer && (
                      <button
                        type="button"
                        onClick={() => onSellToCustomer(c)}
                        className="klyo-btn-secondary !min-h-[38px] !text-[#1D4ED8] !border-blue-200 hover:!bg-[#F0F5FF] whitespace-nowrap"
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
                <tbody className="divide-y divide-slate-100 text-sm">
                  {customers.map((c) => (
                    <tr key={c.id} className="hover:bg-[#FAFBFD] transition-colors">
                      <td className="py-3.5 px-4 font-medium text-[#0B1F3A]">{c.full_name}</td>
                      <td className="py-3.5 px-4 font-mono text-xs text-slate-700">{c.phone}</td>
                      <td className="py-3.5 px-4 text-xs text-slate-600">{c.notes || '—'}</td>
                      <td className="py-3.5 px-4 font-mono text-xs text-slate-500 tabular-nums">
                        {formatUnixDate(c.created_at)}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          {onSellToCustomer && (
                            <button
                              type="button"
                              onClick={() => onSellToCustomer(c)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1D4ED8] bg-[#F0F5FF] hover:bg-blue-100/80 border border-blue-200/80 rounded-lg whitespace-nowrap transition-colors"
                            >
                              <ShoppingCart className="w-3.5 h-3.5" aria-hidden="true" />
                              Vendre
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={`Supprimer ${c.full_name}`}
                            onClick={() => handleDelete(c.id)}
                            className="p-2 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 transition-colors"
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
  );
}
