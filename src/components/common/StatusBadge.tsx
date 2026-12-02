import { Ban, CheckCircle2, Clock, RotateCcw, XCircle } from 'lucide-react';
import type { OrderStatus } from '../../shared/types';

const STATUS_META: Record<
  OrderStatus,
  { label: string; textClass: string; Icon: typeof CheckCircle2 }
> = {
  pending: {
    label: 'En attente',
    textClass: 'text-amber-700 dark:text-amber-400',
    Icon: Clock,
  },
  succeeded: {
    label: 'Réussie',
    textClass: 'text-emerald-700 dark:text-emerald-400',
    Icon: CheckCircle2,
  },
  failed: {
    label: 'Échouée',
    textClass: 'text-rose-700 dark:text-rose-400',
    Icon: XCircle,
  },
  expired: {
    label: 'Expirée',
    textClass: 'text-slate-500 dark:text-slate-400',
    Icon: Ban,
  },
  refunded: {
    label: 'Remboursée',
    textClass: 'text-[#1D4ED8] dark:text-blue-400',
    Icon: RotateCcw,
  },
};

export function OrderStatusLabel({ status }: { status: OrderStatus }) {
  const meta = STATUS_META[status] || STATUS_META.pending;
  const Icon = meta.Icon;
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${meta.textClass}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
}

export function AccountStatusLabel({ status }: { status: 'active' | 'suspended' }) {
  return status === 'active' ? (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>Actif</span>
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 whitespace-nowrap">
      <Ban className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>Suspendu</span>
    </span>
  );
}

export function formatUnixDate(unixSec: number | null | undefined): string {
  if (!unixSec) return '—';
  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Africa/Douala',
  }).format(new Date(unixSec * 1000));
}

export function formatXaf(amount: number | null | undefined): string {
  if (amount === null || amount === undefined) return '—';
  return `${new Intl.NumberFormat('fr-FR').format(Math.round(amount))} FCFA`;
}
