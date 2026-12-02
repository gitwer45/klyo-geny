import { Laptop, Monitor, Smartphone, Tablet, Wifi } from 'lucide-react';
import type { CodeLookupDevice } from '../../shared/types';

function toUnixMs(val: number | string | null | undefined): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = typeof val === 'number' ? val : Number(val);
  if (Number.isFinite(num) && num > 0) {
    return num < 10_000_000_000 ? num * 1000 : num;
  }
  const parsed = Date.parse(String(val));
  return Number.isFinite(parsed) ? parsed : null;
}

function formatLastSeen(val: number | string | null | undefined): string {
  const ms = toUnixMs(val);
  if (!ms) return 'Jamais vu';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'À l’instant';
  if (diffSec < 3600) return `Il y a ${Math.floor(diffSec / 60)} min`;
  if (diffSec < 86400) return `Il y a ${Math.floor(diffSec / 3600)} h`;
  return new Date(ms).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });
}

function pickIcon(system?: string) {
  const s = String(system || '').toLowerCase();
  if (s.includes('ipad') || s.includes('tablet')) return Tablet;
  if (s.includes('android') || s.includes('ios') || s.includes('iphone') || s.includes('mobile')) {
    return Smartphone;
  }
  if (s.includes('win') || s.includes('mac') || s.includes('linux') || s.includes('desktop')) {
    return Laptop;
  }
  return Monitor;
}

export function CodeDevicesPanel({
  devicesOnline,
  deviceLimit,
  devices,
}: {
  devicesOnline?: number;
  deviceLimit?: number | null;
  devices?: CodeLookupDevice[];
}) {
  const hasAny =
    typeof devicesOnline === 'number' ||
    typeof deviceLimit === 'number' ||
    (Array.isArray(devices) && devices.length > 0);
  if (!hasAny) return null;

  const online = typeof devicesOnline === 'number' ? Math.max(0, devicesOnline) : 0;
  const limit = typeof deviceLimit === 'number' && deviceLimit > 0 ? deviceLimit : null;
  const list = Array.isArray(devices) ? devices : [];

  return (
    <div className="pt-2.5 mt-2.5 border-t border-slate-200/80 dark:border-slate-800 space-y-2">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#0B1F3A] dark:text-white">
          <Wifi
            className={`w-3.5 h-3.5 shrink-0 ${
              online > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'
            }`}
            aria-hidden="true"
          />
          {limit ? `${online} / ${limit} appareil(s) en ligne` : `${online} appareil(s) en ligne`}
        </span>
        {list.length > 0 && (
          <span className="text-slate-500 dark:text-slate-400 tabular-nums">{list.length} enregistré(s)</span>
        )}
      </div>

      {list.length > 0 && (
        <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200/80 dark:border-slate-800 rounded-lg bg-white dark:bg-[#0B1221] overflow-hidden">
          {list.slice(0, 6).map((dev, idx) => {
            const sys = dev.os || dev.platform || '';
            const Icon = pickIcon(sys);
            const title = dev.name || sys || `Appareil #${idx + 1}`;
            return (
              <div
                key={dev.id || `${title}-${idx}`}
                className="flex items-center justify-between gap-2 px-3 py-2 text-[11px]"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Icon className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
                  <span className="font-medium text-[#0B1F3A] dark:text-white truncate">{title}</span>
                  {dev.ip && (
                    <span className="font-mono text-slate-400 dark:text-slate-500 hidden sm:inline">{dev.ip}</span>
                  )}
                </div>
                <span className="text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                  {formatLastSeen(dev.last_seen || dev.activated_at)}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
