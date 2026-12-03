import { useState, type FormEvent } from 'react';
import { KeyRound, LogOut, ShieldCheck } from 'lucide-react';
import { apiFetch, ApiError } from '../../api/client';
import type { UserAccount } from '../../shared/types';
import { KlyoLogo } from './KlyoLogo';
import { ThemeToggle } from './ThemeToggle';
import { AlertBanner } from './SurfacePrimitives';

export function ForcePasswordChangeScreen({
  user,
  onPasswordChanged,
  onLogout,
}: {
  user: UserAccount;
  onPasswordChanged: (updatedUser: UserAccount) => void;
  onLogout: () => void;
}) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError('Le nouveau mot de passe doit contenir au moins 8 caractères.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('La confirmation ne correspond pas au nouveau mot de passe.');
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch<{ ok: boolean; user: UserAccount }>('/api/auth/change-password', {
        method: 'POST',
        body: {
          current_password: currentPassword,
          new_password: newPassword,
        },
      });
      onPasswordChanged(res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Impossible de mettre à jour le mot de passe.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F4F6FA] dark:bg-[#080E1A] flex flex-col justify-center px-4 py-10">
      <div className="w-full max-w-md mx-auto space-y-5">
        <div className="flex items-center justify-between">
          <KlyoLogo size="md" />
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <button
              type="button"
              onClick={onLogout}
              className="klyo-btn-secondary !min-h-[38px] !px-3"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              Déconnexion
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="klyo-panel p-6 sm:p-7 space-y-5">
          <div className="flex items-start gap-3">
            <span className="w-10 h-10 rounded-xl bg-[#EFF4FF] dark:bg-blue-500/15 text-[#1D4ED8] dark:text-blue-400 flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5" aria-hidden="true" />
            </span>
            <div>
              <h1 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">
                Définissez votre mot de passe personnel
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                Par sécurité, votre compte <strong className="text-[#0B1F3A] dark:text-white">{user.email}</strong>{' '}
                utilise actuellement un mot de passe temporaire. Choisissez votre propre mot de passe avant d’accéder au tableau de bord.
              </p>
            </div>
          </div>

          {error && <AlertBanner tone="error">{error}</AlertBanner>}

          <div className="space-y-3.5">
            <div>
              <label htmlFor="fpc-current" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Mot de passe temporaire reçu
              </label>
              <input
                id="fpc-current"
                type="password"
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="klyo-input"
              />
            </div>

            <div>
              <label htmlFor="fpc-new" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Nouveau mot de passe (8 caractères min.)
              </label>
              <input
                id="fpc-new"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="klyo-input"
              />
            </div>

            <div>
              <label htmlFor="fpc-confirm" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Confirmer le nouveau mot de passe
              </label>
              <input
                id="fpc-confirm"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="klyo-input"
              />
            </div>
          </div>

          <div className="rounded-xl bg-[#F8FAFC] dark:bg-[#152036] border border-slate-200/80 dark:border-slate-800 px-3.5 py-2.5 flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            <span>Cette étape n’est demandée qu’une seule fois après création ou réinitialisation.</span>
          </div>

          <button type="submit" disabled={saving} className="klyo-btn-primary w-full">
            {saving ? 'Validation…' : 'Enregistrer et accéder à mon espace'}
          </button>
        </form>
      </div>
    </div>
  );
}
