import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, KeyRound, ShieldCheck } from 'lucide-react';
import { motion } from 'motion/react';
import { apiFetch, ApiError } from '../../api/client';
import type { UserAccount } from '../../shared/types';
import { AccountStatusLabel, formatUnixDate } from '../common/StatusBadge';
import { AlertBanner } from '../common/SurfacePrimitives';

export function ResellerProfileView({ user }: { user: UserAccount }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handlePasswordChange(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    setError(null);
    setSaving(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: { current_password: currentPassword, new_password: newPassword },
      });
      setCurrentPassword('');
      setNewPassword('');
      setMessage('Mot de passe mis à jour avec succès.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Modification impossible.');
    } finally {
      setSaving(false);
    }
  }

  const policy = user.reseller_profile?.pricing_policy;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start klyo-view-enter">
      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        className="klyo-panel p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800/80 pb-3.5">
          <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
            Informations du profil revendeur
          </h2>
          <ShieldCheck className="w-4 h-4 text-slate-400 dark:text-slate-500" aria-hidden="true" />
        </div>

        <dl className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
          <div className="py-2.5 flex items-center justify-between gap-4">
            <dt className="text-slate-500 dark:text-slate-400">Nom</dt>
            <dd className="text-right font-semibold text-[#0B1F3A] dark:text-white">{user.name}</dd>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-4">
            <dt className="text-slate-500 dark:text-slate-400">Email</dt>
            <dd className="text-right font-mono text-xs text-slate-700 dark:text-slate-300 break-all">
              {user.email}
            </dd>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-4">
            <dt className="text-slate-500 dark:text-slate-400">Code revendeur</dt>
            <dd className="text-right font-mono text-xs font-medium text-[#0B1F3A] dark:text-white">
              {user.reseller_profile?.reseller_code || '—'}
            </dd>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-4">
            <dt className="text-slate-500 dark:text-slate-400">Niveau</dt>
            <dd className="text-right text-[#0B1F3A] dark:text-slate-200">
              {user.reseller_profile?.tier || 'Standard'}
            </dd>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-4">
            <dt className="text-slate-500 dark:text-slate-400">Statut</dt>
            <dd className="flex justify-end">
              <AccountStatusLabel status={user.status} />
            </dd>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-4">
            <dt className="text-slate-500 dark:text-slate-400">Règle tarifaire Geny</dt>
            <dd className="text-right text-xs font-medium text-slate-700 dark:text-slate-300">
              {policy?.mode === 'fixed_markup'
                ? `Majoration fixe (+${policy.markup_xaf} FCFA)`
                : policy?.mode === 'custom_within_bounds'
                ? 'Libre dans les bornes Geny'
                : 'Prix conseillé Geny / KLYO'}
            </dd>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-4">
            <dt className="text-slate-500 dark:text-slate-400">Mode Wallet</dt>
            <dd className="text-right text-xs font-medium text-[#0B1F3A] dark:text-slate-200">
              {policy?.allow_wallet ? 'Autorisé' : 'Direct Mobile Money uniquement'}
            </dd>
          </div>
          {policy?.locked_payment_phone && (
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-slate-500 dark:text-slate-400">Numéro de paiement verrouillé</dt>
              <dd className="text-right font-mono text-xs text-[#0B1F3A] dark:text-white">
                {policy.locked_payment_phone}
              </dd>
            </div>
          )}
          <div className="py-2.5 flex items-center justify-between gap-4">
            <dt className="text-slate-500 dark:text-slate-400">Inscrit le</dt>
            <dd className="text-right font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums">
              {formatUnixDate(user.created_at)}
            </dd>
          </div>
        </dl>
      </motion.section>

      <motion.form
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, delay: 0.05, ease: [0.16, 1, 0.3, 1] }}
        onSubmit={handlePasswordChange}
        className="klyo-panel p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800/80 pb-3.5">
          <h2 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
            Changer mon mot de passe
          </h2>
          <KeyRound className="w-4 h-4 text-slate-400 dark:text-slate-500" aria-hidden="true" />
        </div>

        {error && <AlertBanner tone="error">{error}</AlertBanner>}
        {message && <AlertBanner tone="success">{message}</AlertBanner>}

        <div>
          <label htmlFor="prof-curr" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            Mot de passe actuel
          </label>
          <div className="relative">
            <input
              id="prof-curr"
              type={showCurrent ? 'text' : 'password'}
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="klyo-input !pr-11"
            />
            <button
              type="button"
              onClick={() => setShowCurrent((v) => !v)}
              aria-label={showCurrent ? 'Masquer le mot de passe actuel' : 'Afficher le mot de passe actuel'}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-[#0B1F3A] dark:hover:text-white transition-colors"
            >
              {showCurrent ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
            </button>
          </div>
        </div>
        <div>
          <label htmlFor="prof-new" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            Nouveau mot de passe (8+ caractères)
          </label>
          <div className="relative">
            <input
              id="prof-new"
              type={showNew ? 'text' : 'password'}
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="klyo-input !pr-11"
            />
            <button
              type="button"
              onClick={() => setShowNew((v) => !v)}
              aria-label={showNew ? 'Masquer le nouveau mot de passe' : 'Afficher le nouveau mot de passe'}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-[#0B1F3A] dark:hover:text-white transition-colors"
            >
              {showNew ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
            </button>
          </div>
        </div>
        <button type="submit" disabled={saving} className="klyo-btn-primary">
          {saving ? 'Mise à jour…' : 'Mettre à jour le mot de passe'}
        </button>
      </motion.form>
    </div>
  );
}
