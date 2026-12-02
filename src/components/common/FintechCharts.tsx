import { useState } from 'react';
import { motion } from 'motion/react';
import { OperatorMark } from './KlyoLogo';
import { formatXaf } from './StatusBadge';

export interface DailyActivityPoint {
  date_key: string;
  label: string;
  short_label: string;
  total_orders: number;
  succeeded_orders: number;
  revenue_fcfa: number;
  margin_fcfa: number;
}

const CHART_EASE = [0.16, 1, 0.3, 1] as const;

export function SevenDayActivityChart({ days }: { days: DailyActivityPoint[] }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const maxVal = Math.max(...days.map((d) => Math.max(d.revenue_fcfa, d.margin_fcfa)), 1);
  const activeIdx = hoveredIdx !== null && days[hoveredIdx] ? hoveredIdx : days.length - 1;
  const activeDay = days[activeIdx];
  const weekRevenue = days.reduce((s, d) => s + d.revenue_fcfa, 0);
  const weekMargin = days.reduce((s, d) => s + d.margin_fcfa, 0);

  return (
    <div className="space-y-4">
      <div className="min-h-[26px] flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums border-b border-slate-100 dark:border-slate-800 pb-3">
        {activeDay ? (
          <>
            <span className="font-sans font-semibold text-[#0B1F3A] dark:text-white capitalize">
              {activeDay.label}
            </span>
            <span className="text-slate-600 dark:text-slate-400">
              {activeDay.succeeded_orders}/{activeDay.total_orders} ventes ·{' '}
              <strong className="text-[#0B1F3A] dark:text-white">{formatXaf(activeDay.revenue_fcfa)}</strong> ·{' '}
              <strong className="text-emerald-700 dark:text-emerald-400">+{formatXaf(activeDay.margin_fcfa)}</strong>
            </span>
          </>
        ) : (
          <span className="text-slate-500 dark:text-slate-400">Aucune donnée sur la période</span>
        )}
      </div>

      <div
        className="grid grid-cols-7 gap-1.5 sm:gap-2.5 items-end h-[178px] pt-2"
        role="img"
        aria-label="Activité des 7 derniers jours : encaissé et marge nette"
      >
        {days.map((day, idx) => {
          const revPct = day.revenue_fcfa > 0 ? Math.max(8, Math.round((day.revenue_fcfa / maxVal) * 100)) : 4;
          const marPct = day.margin_fcfa > 0 ? Math.max(6, Math.round((day.margin_fcfa / maxVal) * 100)) : 0;
          const isActive = idx === activeIdx;

          return (
            <button
              key={day.date_key}
              type="button"
              onMouseEnter={() => setHoveredIdx(idx)}
              onFocus={() => setHoveredIdx(idx)}
              onClick={() => setHoveredIdx(idx)}
              className="relative h-full flex flex-col justify-end items-center gap-2 rounded-xl px-1 py-1.5 transition-colors"
            >
              {isActive && (
                <motion.span
                  layoutId="klyo-chart-day-focus"
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  className="absolute inset-0 rounded-xl bg-[#F1F5FA] dark:bg-[#17233B] border border-slate-200/80 dark:border-slate-700/80"
                  aria-hidden="true"
                />
              )}

              <div className="relative z-10 w-full flex-1 flex items-end justify-center gap-1 px-1">
                <motion.div
                  initial={{ scaleY: 0 }}
                  animate={{ scaleY: 1 }}
                  transition={{ duration: 0.36, delay: idx * 0.035, ease: CHART_EASE }}
                  style={{ height: `${revPct}%`, transformOrigin: 'bottom' }}
                  className={`w-2.5 sm:w-3.5 rounded-t-sm transition-colors ${
                    isActive
                      ? 'bg-[#0B1F3A] dark:bg-blue-500'
                      : 'bg-[#0B1F3A]/75 dark:bg-blue-500/65'
                  }`}
                />
                {marPct > 0 && (
                  <motion.div
                    initial={{ scaleY: 0 }}
                    animate={{ scaleY: 1 }}
                    transition={{ duration: 0.36, delay: idx * 0.035 + 0.04, ease: CHART_EASE }}
                    style={{ height: `${marPct}%`, transformOrigin: 'bottom' }}
                    className={`w-2 sm:w-2.5 rounded-t-sm transition-colors ${
                      isActive
                        ? 'bg-emerald-600 dark:bg-emerald-400'
                        : 'bg-emerald-500/75 dark:bg-emerald-400/65'
                    }`}
                  />
                )}
              </div>
              <span
                className={`relative z-10 text-[11px] font-medium capitalize ${
                  isActive
                    ? 'text-[#0B1F3A] dark:text-white font-semibold'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {day.short_label}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#0B1F3A] dark:bg-blue-500" aria-hidden="true" />
            <span>Encaissé</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 dark:bg-emerald-400" aria-hidden="true" />
            <span>Marge</span>
          </span>
        </div>
        <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
          7j : <strong className="text-[#0B1F3A] dark:text-white">{formatXaf(weekRevenue)}</strong> ·{' '}
          <strong className="text-emerald-700 dark:text-emerald-400">+{formatXaf(weekMargin)}</strong>
        </span>
      </div>
    </div>
  );
}

export function OperatorSplitBar({
  mtnCount,
  orangeCount,
  mtnAmountXaf,
  orangeAmountXaf,
  compact = false,
}: {
  mtnCount: number;
  orangeCount: number;
  mtnAmountXaf?: number;
  orangeAmountXaf?: number;
  compact?: boolean;
}) {
  const total = mtnCount + orangeCount;
  const mtnPct = total > 0 ? Math.round((mtnCount / total) * 100) : 50;
  const orangePct = total > 0 ? 100 - mtnPct : 50;

  return (
    <div className="space-y-3.5">
      <div
        className="h-2 w-full rounded-sm bg-slate-100 dark:bg-slate-800 overflow-hidden flex gap-0.5"
        role="img"
        aria-label={
          total > 0
            ? `Répartition opérateurs : MTN MoMo ${mtnPct}%, Orange Money ${orangePct}%`
            : 'Aucune commande enregistrée par opérateur'
        }
      >
        {total === 0 ? (
          <div className="h-full w-full bg-slate-200/70 dark:bg-slate-700/60" />
        ) : (
          <>
            {mtnCount > 0 && (
              <motion.div
                initial={{ scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ duration: 0.35, ease: CHART_EASE }}
                className="h-full bg-[#EAB308]"
                style={{ width: `${mtnPct}%`, transformOrigin: 'left' }}
              />
            )}
            {orangeCount > 0 && (
              <motion.div
                initial={{ scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ duration: 0.35, delay: 0.05, ease: CHART_EASE }}
                className="h-full bg-[#EA580C]"
                style={{ width: `${orangePct}%`, transformOrigin: 'left' }}
              />
            )}
          </>
        )}
      </div>

      <div
        className={`grid grid-cols-1 ${
          compact
            ? 'divide-y divide-slate-100 dark:divide-slate-800'
            : 'sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 dark:divide-slate-800'
        } border border-slate-200/80 dark:border-slate-800 rounded-xl bg-[#FAFBFD] dark:bg-[#131D33] text-xs`}
      >
        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <OperatorMark operator="mtn" size="sm" />
            <div className="min-w-0">
              <p className="font-medium text-[#0B1F3A] dark:text-white whitespace-nowrap">MTN MoMo</p>
              {mtnAmountXaf !== undefined && (
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  {formatXaf(mtnAmountXaf)}
                </p>
              )}
            </div>
          </div>
          <div className="text-right shrink-0 whitespace-nowrap">
            <span className="font-mono font-semibold text-[#0B1F3A] dark:text-white tabular-nums">{mtnCount}</span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 ml-1 tabular-nums">
              ({total > 0 ? `${mtnPct}%` : '0%'})
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <OperatorMark operator="orange" size="sm" />
            <div className="min-w-0">
              <p className="font-medium text-[#0B1F3A] dark:text-white whitespace-nowrap">Orange Money</p>
              {orangeAmountXaf !== undefined && (
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  {formatXaf(orangeAmountXaf)}
                </p>
              )}
            </div>
          </div>
          <div className="text-right shrink-0 whitespace-nowrap">
            <span className="font-mono font-semibold text-[#0B1F3A] dark:text-white tabular-nums">{orangeCount}</span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 ml-1 tabular-nums">
              ({total > 0 ? `${orangePct}%` : '0%'})
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function QuotaProgressMeter({
  used,
  cap,
  label,
  unit,
}: {
  used: number;
  cap: number;
  label: string;
  unit?: string;
}) {
  const safeCap = Math.max(cap, 1);
  const ratio = Math.min(100, Math.round((used / safeCap) * 100));
  const barColor =
    ratio >= 85
      ? 'bg-amber-600 dark:bg-amber-400'
      : ratio >= 60
      ? 'bg-[#1D4ED8] dark:bg-blue-400'
      : 'bg-[#0B1F3A] dark:bg-blue-500';
  const suffix = unit ? ` ${unit}` : '';

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-slate-600 dark:text-slate-300">{label}</span>
        <span className="font-mono font-semibold text-[#0B1F3A] dark:text-white tabular-nums whitespace-nowrap shrink-0">
          {used.toLocaleString('fr-FR')} / {cap.toLocaleString('fr-FR')}
          {suffix} <span className="text-slate-400 dark:text-slate-500 font-normal">({ratio}%)</span>
        </span>
      </div>
      <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-sm overflow-hidden">
        <motion.div
          initial={{ scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={{ duration: 0.35, ease: CHART_EASE }}
          className={`h-full ${barColor}`}
          style={{ width: `${Math.max(used > 0 ? 3 : 0, ratio)}%`, transformOrigin: 'left' }}
        />
      </div>
    </div>
  );
}

export function HorizontalBreakdownList({
  items,
}: {
  items: Array<{
    id: string;
    label: string;
    countLabel: string;
    amountXaf: number;
    valueForBar: number;
  }>;
}) {
  const maxVal = Math.max(...items.map((i) => i.valueForBar), 1);

  return (
    <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
      {items.map((item, idx) => {
        const widthPct = Math.max(4, Math.round((item.valueForBar / maxVal) * 100));
        return (
          <div
            key={item.id}
            className="py-3.5 px-5 space-y-1.5 hover:bg-[#FAFBFD] dark:hover:bg-[#141F36] transition-colors"
          >
            <div className="flex items-baseline justify-between gap-3 text-xs">
              <span className="font-medium text-[#0B1F3A] dark:text-white truncate">{item.label}</span>
              <div className="flex items-baseline gap-3 shrink-0 font-mono tabular-nums">
                <span className="text-slate-500 dark:text-slate-400">{item.countLabel}</span>
                <span className="font-semibold text-[#0B1F3A] dark:text-white">{formatXaf(item.amountXaf)}</span>
              </div>
            </div>
            <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-sm overflow-hidden">
              <motion.div
                initial={{ scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ duration: 0.35, delay: idx * 0.03, ease: CHART_EASE }}
                className="h-full bg-[#1D4ED8] dark:bg-blue-500"
                style={{ width: `${widthPct}%`, transformOrigin: 'left' }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
