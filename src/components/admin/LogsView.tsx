import { useEffect, useState } from 'react';
import { ScrollText } from 'lucide-react';
import { motion } from 'motion/react';
import { apiFetch } from '../../api/client';
import type { AuditLogRecord, GenySyncLogRecord } from '../../shared/types';
import { formatUnixDate } from '../common/StatusBadge';
import { EmptyState, PageBanner, TableSkeleton } from '../common/SurfacePrimitives';

export function LogsView() {
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [syncLogs, setSyncLogs] = useState<GenySyncLogRecord[]>([]);
  const [tab, setTab] = useState<'audit' | 'sync'>('audit');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ audit_logs: AuditLogRecord[]; sync_logs: GenySyncLogRecord[] }>('/api/admin/logs')
      .then((res) => {
        setAuditLogs(res.audit_logs);
        setSyncLogs(res.sync_logs);
      })
      .finally(() => setLoading(false));
  }, []);

  const tabs: Array<{ id: 'audit' | 'sync'; label: string }> = [
    { id: 'audit', label: `Journaux d’audit (${auditLogs.length})` },
    { id: 'sync', label: `Appels API (${syncLogs.length})` },
  ];

  return (
    <div className="space-y-5 klyo-view-enter">
      <PageBanner
        icon={ScrollText}
        title="Journaux d’audit & Appels API"
        subtitle="Traçabilité complète des actions administrateur et des échanges avec l’API Geny."
      />

      <div
        className="inline-flex items-center gap-1 p-1 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-[12px] shadow-[0_1px_2px_rgba(11,31,58,0.03)]"
        role="tablist"
        aria-label="Sélection du journal"
      >
        {tabs.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              className={`relative px-3.5 py-2 text-xs font-semibold rounded-[8px] transition-colors whitespace-nowrap ${
                active
                  ? 'text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#0B1F3A] dark:hover:text-white'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="klyo-logs-tab"
                  transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                  className="absolute inset-0 rounded-[8px] bg-[#0B1F3A] dark:bg-[#2563EB] shadow-xs"
                />
              )}
              <span className="relative z-10">{item.label}</span>
            </button>
          );
        })}
      </div>

      <div className="klyo-panel overflow-hidden">
        {loading ? (
          <TableSkeleton rows={6} />
        ) : tab === 'audit' ? (
          auditLogs.length === 0 ? (
            <EmptyState icon={ScrollText} title="Aucun journal d’audit" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="klyo-table-head">
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-4">Acteur</th>
                    <th className="py-2.5 px-4">Action</th>
                    <th className="py-2.5 px-4">Cible</th>
                    <th className="py-2.5 px-4">Détails</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {auditLogs.map((log) => (
                    <tr key={log.id} className="klyo-row-hover">
                      <td className="py-3 px-4 font-mono text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {formatUnixDate(log.created_at)}
                      </td>
                      <td className="py-3 px-4 text-[#0B1F3A] dark:text-white">
                        {log.actor_name || 'Système'} {log.actor_role ? `(${log.actor_role})` : ''}
                      </td>
                      <td className="py-3 px-4 font-mono text-[#1D4ED8] dark:text-blue-400">{log.action}</td>
                      <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">
                        {log.target_type}:{log.target_id}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-500 dark:text-slate-400 max-w-md truncate">
                        {log.metadata_sanitized}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : syncLogs.length === 0 ? (
          <EmptyState icon={ScrollText} title="Aucun appel API enregistré" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="klyo-table-head">
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Opération</th>
                  <th className="py-2.5 px-4">HTTP</th>
                  <th className="py-2.5 px-4">Code erreur</th>
                  <th className="py-2.5 px-4">Request ID</th>
                  <th className="py-2.5 px-4 text-right">Latence</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {syncLogs.map((s) => (
                  <tr key={s.id} className="klyo-row-hover">
                    <td className="py-3 px-4 font-mono text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {formatUnixDate(s.created_at)}
                    </td>
                    <td className="py-3 px-4 font-mono text-[#0B1F3A] dark:text-white">{s.operation}</td>
                    <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                      {s.http_status}
                    </td>
                    <td className="py-3 px-4 font-mono text-rose-700 dark:text-rose-400">
                      {s.geny_error_code || '—'}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-400">
                      {s.request_id || '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {s.duration_ms} ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
