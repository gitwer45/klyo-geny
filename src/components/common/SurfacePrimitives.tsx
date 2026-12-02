import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { AlertCircle, AlertTriangle, Check, CheckCircle2, Info, RefreshCw } from 'lucide-react';
import { motion } from 'motion/react';

export function PageBanner({
  title,
  subtitle,
  icon: Icon,
  action,
}: {
  title: string;
  subtitle?: string;
  icon?: LucideIcon;
  action?: ReactNode;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="klyo-panel px-5 py-4 sm:px-6 flex flex-wrap items-center justify-between gap-4"
    >
      <div className="flex items-center gap-3.5 min-w-0">
        {Icon && (
          <span className="w-9 h-9 rounded-xl bg-[#EFF4FF] dark:bg-blue-500/15 text-[#1D4ED8] dark:text-blue-400 flex items-center justify-center shrink-0">
            <Icon className="w-4 h-4" aria-hidden="true" />
          </span>
        )}
        <div className="min-w-0">
          <h2 className="font-display text-[15px] font-semibold text-[#0B1F3A] dark:text-white">
            {title}
          </h2>
          {subtitle && (
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </motion.div>
  );
}

export function MetricCard({
  label,
  value,
  footnote,
  icon: Icon,
  variant = 'default',
  valueTone = 'navy',
}: {
  label: string;
  value: string | number;
  footnote?: string;
  icon?: LucideIcon;
  variant?: 'hero' | 'default';
  valueTone?: 'navy' | 'emerald';
}) {
  const isHero = variant === 'hero';
  return (
    <div
      className={`${
        isHero ? 'klyo-hero-panel' : 'klyo-panel-hover'
      } p-4 sm:p-5 flex flex-col justify-between min-h-[122px] sm:min-h-[130px] relative overflow-hidden`}
    >
      {isHero && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-8 -top-8 w-28 h-28 rounded-full bg-white/[0.06] blur-xl"
        />
      )}
      <div className="relative z-10 flex items-center justify-between gap-2">
        <p
          className={`text-xs font-medium truncate ${
            isHero ? 'text-blue-100/90' : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          {label}
        </p>
        {Icon && (
          <span
            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
              isHero
                ? 'bg-white/12 text-emerald-300'
                : 'bg-[#EFF4FF] dark:bg-blue-500/15 text-[#1D4ED8] dark:text-blue-400'
            }`}
          >
            <Icon className="w-3.5 h-3.5" aria-hidden="true" />
          </span>
        )}
      </div>
      <p
        className={`relative z-10 text-xl sm:text-[26px] font-bold mt-2.5 font-mono tabular-nums tracking-tight leading-none truncate ${
          isHero
            ? 'text-white'
            : valueTone === 'emerald'
            ? 'text-emerald-700 dark:text-emerald-400'
            : 'text-[#0B1F3A] dark:text-white'
        }`}
      >
        {value}
      </p>
      {footnote && (
        <p
          className={`relative z-10 text-[11px] sm:text-xs mt-2.5 tabular-nums truncate ${
            isHero ? 'text-blue-100/80' : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          {footnote}
        </p>
      )}
    </div>
  );
}

export function RefreshButton({
  onRefresh,
  loading = false,
  label = 'Actualiser',
  loadingLabel,
  variant = 'secondary',
  iconOnly = false,
  title,
  className = '',
}: {
  onRefresh: () => void | Promise<unknown>;
  loading?: boolean;
  label?: string;
  loadingLabel?: string;
  variant?: 'secondary' | 'primary' | 'link';
  iconOnly?: boolean;
  title?: string;
  className?: string;
}) {
  const [spinning, setSpinning] = useState(false);
  const [spinCount, setSpinCount] = useState(0);
  const [justDone, setJustDone] = useState(false);
  const doneTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (doneTimerRef.current) window.clearTimeout(doneTimerRef.current);
    };
  }, []);

  const isBusy = spinning || loading;

  async function handleClick() {
    if (isBusy) return;
    if (doneTimerRef.current) window.clearTimeout(doneTimerRef.current);
    setJustDone(false);
    setSpinning(true);
    setSpinCount((c) => c + 1);
    const minSpin = new Promise((resolve) => window.setTimeout(resolve, 440));
    try {
      await Promise.all([Promise.resolve(onRefresh()), minSpin]);
      setJustDone(true);
      doneTimerRef.current = window.setTimeout(() => setJustDone(false), 1100);
    } finally {
      setSpinning(false);
    }
  }

  const baseClass =
    variant === 'primary'
      ? 'klyo-btn-primary whitespace-nowrap shrink-0'
      : variant === 'link'
      ? 'inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 hover:text-[#0B1F3A] dark:hover:text-blue-300 py-1 px-2 rounded-lg hover:bg-[#EFF4FF]/70 dark:hover:bg-blue-500/10 transition-colors whitespace-nowrap shrink-0'
      : 'klyo-btn-secondary whitespace-nowrap shrink-0';

  const displayLabel = isBusy ? loadingLabel || label : justDone ? 'À jour' : label;

  return (
    <motion.button
      type="button"
      onClick={handleClick}
      disabled={isBusy}
      whileTap={{ scale: 0.96 }}
      title={title || label}
      aria-label={title || label}
      className={`${baseClass} ${iconOnly ? '!px-0 w-10 min-w-[40px]' : ''} ${className}`}
    >
      {justDone && !isBusy ? (
        <motion.span
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="inline-flex items-center justify-center"
        >
          <Check
            className={`w-3.5 h-3.5 ${
              variant === 'primary' ? 'text-emerald-300' : 'text-emerald-600 dark:text-emerald-400'
            }`}
            aria-hidden="true"
          />
        </motion.span>
      ) : (
        <motion.span
          animate={{ rotate: spinCount * 360 }}
          transition={{ duration: 0.52, ease: [0.16, 1, 0.3, 1] }}
          className={`inline-flex items-center justify-center ${isBusy ? 'animate-spin' : ''}`}
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
        </motion.span>
      )}
      {!iconOnly && <span>{displayLabel}</span>}
    </motion.button>
  );
}

export function AlertBanner({
  tone = 'info',
  children,
}: {
  tone?: 'success' | 'error' | 'warning' | 'info';
  children: ReactNode;
}) {
  const styles =
    tone === 'success'
      ? 'bg-emerald-50/95 border-emerald-200/90 text-emerald-950 dark:bg-emerald-950/45 dark:border-emerald-800/70 dark:text-emerald-100'
      : tone === 'error'
      ? 'bg-rose-50/95 border-rose-200/90 text-rose-950 dark:bg-rose-950/45 dark:border-rose-800/70 dark:text-rose-100'
      : tone === 'warning'
      ? 'bg-amber-50/95 border-amber-200/90 text-amber-950 dark:bg-amber-950/45 dark:border-amber-800/70 dark:text-amber-100'
      : 'bg-[#F0F5FF] border-blue-200/80 text-[#0B1F3A] dark:bg-blue-950/45 dark:border-blue-800/70 dark:text-blue-100';

  const Icon =
    tone === 'success'
      ? CheckCircle2
      : tone === 'error'
      ? AlertCircle
      : tone === 'warning'
      ? AlertTriangle
      : Info;

  const iconColor =
    tone === 'success'
      ? 'text-emerald-700 dark:text-emerald-400'
      : tone === 'error'
      ? 'text-rose-700 dark:text-rose-400'
      : tone === 'warning'
      ? 'text-amber-700 dark:text-amber-400'
      : 'text-[#1D4ED8] dark:text-blue-400';

  return (
    <motion.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
      role={tone === 'error' ? 'alert' : 'status'}
      className={`border rounded-xl px-4 py-3 text-xs flex items-start gap-2.5 leading-relaxed ${styles}`}
    >
      <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${iconColor}`} aria-hidden="true" />
      <div className="min-w-0 flex-1">{children}</div>
    </motion.div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="py-12 px-6 text-center space-y-2.5">
      {Icon && (
        <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
          <Icon className="w-5 h-5" aria-hidden="true" />
        </div>
      )}
      <p className="text-sm font-semibold text-[#0B1F3A] dark:text-white">{title}</p>
      {description && (
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto leading-relaxed">
          {description}
        </p>
      )}
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}

export function TableSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="px-5 py-3.5 flex items-center justify-between gap-4 animate-pulse">
          <div className="flex items-center gap-3 flex-1">
            <div className="h-3.5 w-24 bg-slate-200/80 dark:bg-slate-700/70 rounded" />
            <div className="h-3.5 w-36 bg-slate-100 dark:bg-slate-800 rounded" />
          </div>
          <div className="h-3.5 w-20 bg-slate-200/80 dark:bg-slate-700/70 rounded" />
        </div>
      ))}
    </div>
  );
}
