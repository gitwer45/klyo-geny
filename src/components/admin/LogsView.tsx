import { useEffect, useState } from 'react';
import { ScrollText } from 'lucide-react';
import { apiFetch } from '../../api/client';
import type { AuditLogRecord, GenySyncLogRecord } from '../../shared/types';
import { formatUnixDate } from '../common/StatusBadge';
import { EmptyState, TableSkeleton } from '../common/SurfacePrimitives';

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

  return (
    <div className="space-y-4 klyo-view-enter">
      <div className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-[12px] shadow-[0_1px_2px_rgba(11,31,58,0.03)]">
        <button
          type="button"
          onClick={() => setTab('audit')}
          className={`px-3.5 py-2 text-xs font-semibold rounded-[8px] transition-colors ${
            tab === 'audit' ? 'bg-[#0B1F3A] text-white' : 'text-slate-600 hover:text-[#0B1F3A]'
          }`}
        >
          Journaux d’audit ({auditLogs.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('sync')}
          className={`px-3.5 py-2 text-xs font-semibold rounded-[8px] transition-colors ${
            tab === 'sync' ? 'bg-[#0B1F3A] text-white' : 'text-slate-600 hover:text-[#0B1F3A]'
          }`}
        >
          Appels API ({syncLogs.length})
        </button>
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
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-[#FAFBFD] transition-colors">
                      <td className="py-3 px-4 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                        {formatUnixDate(log.created_at)}
                      </td>
                      <td className="py-3 px-4 text-[#0B1F3A]">
                        {log.actor_name || 'Système'} {log.actor_role ? `(${log.actor_role})` : ''}
                      </td>
                      <td className="py-3 px-4 font-mono text-[#1D4ED8]">{log.action}</td>
                      <td className="py-3 px-4 font-mono text-slate-700">
                        {log.target_type}:{log.target_id}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-500 max-w-md truncate">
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
              <tbody className="divide-y divide-slate-100">
                {syncLogs.map((s) => (
                  <tr key={s.id} className="hover:bg-[#FAFBFD] transition-colors">
                    <td className="py-3 px-4 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                      {formatUnixDate(s.created_at)}
                    </td>
                    <td className="py-3 px-4 font-mono text-[#0B1F3A]">{s.operation}</td>
                    <td className="py-3 px-4 font-mono tabular-nums">{s.http_status}</td>
                    <td className="py-3 px-4 font-mono text-rose-700">{s.geny_error_code || '—'}</td>
                    <td className="py-3 px-4 font-mono text-slate-600">{s.request_id || '—'}</td>
                    <td className="py-3 px-4 text-right font-mono text-slate-500 tabular-nums whitespace-nowrap">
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
