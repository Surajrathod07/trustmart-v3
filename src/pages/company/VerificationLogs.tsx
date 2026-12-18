import React, { useEffect, useState, useCallback } from 'react';
import { ShieldCheck } from 'lucide-react';
import { apiRequest, formatDateTime } from '../../services/api';
import { useAutoSync } from '../../hooks/useAutoSync';
import { useToast } from '../../contexts/ToastContext';
import { SkeletonBlock, EmptyState, StatusLabel } from '../../components/NeumorphicUI';
import type { VerificationLogEntry } from '../../types';

export const VerificationLogs: React.FC = () => {
  const { showToast } = useToast();
  const [logs, setLogs] = useState<VerificationLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'ALL' | 'SUCCESS' | 'FAILED' | 'ALREADY_VERIFIED'>('ALL');

  const loadLogs = useCallback(async () => {
    try {
      const data = await apiRequest<{ verifications: VerificationLogEntry[] }>(
        '/api/company/verifications'
      );
      setLogs(data.verifications);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load verification logs', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  useAutoSync(loadLogs, 5000);

  const filtered = filter === 'ALL' ? logs : logs.filter((l) => l.result === filter);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl md:text-3xl font-bold text-[#1A202C]">
            Verification Logs
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Audit trail of customer QR authentication attempts for your products.
          </p>
        </div>

        <div className="flex items-center gap-1.5 p-1 neu-inset rounded-xl overflow-x-auto">
          {[
            { id: 'ALL', label: 'All' },
            { id: 'SUCCESS', label: 'Verified' },
            { id: 'ALREADY_VERIFIED', label: 'Previously Verified' },
            { id: 'FAILED', label: 'Failed' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id as typeof filter)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                filter === tab.id ? 'neu-card-sm text-[#059669]' : 'text-slate-600'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <SkeletonBlock className="h-72" />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<ShieldCheck className="w-6 h-6" />}
          title="No verification attempts recorded"
          description="Authentication events will appear here when customers scan your product QR labels."
        />
      ) : (
        <div className="neu-card rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-300/60 text-xs font-semibold text-slate-600">
                  <th className="py-3.5 px-4">Reference</th>
                  <th className="py-3.5 px-4">Order / Product</th>
                  <th className="py-3.5 px-4">Serial Number</th>
                  <th className="py-3.5 px-4">Result</th>
                  <th className="py-3.5 px-4">Details</th>
                  <th className="py-3.5 px-4">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-300/40 text-sm">
                {filtered.map((log) => (
                  <tr key={log.id} className="hover:bg-white/40 transition-colors">
                    <td className="py-3.5 px-4 font-mono-tabular text-xs font-semibold text-[#1A202C]">
                      {log.verificationReference}
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-medium text-[#1A202C]">{log.productName}</p>
                      <p className="font-mono-tabular text-xs text-slate-500">{log.orderNumber}</p>
                    </td>
                    <td className="py-3.5 px-4 font-mono-tabular text-xs text-slate-700">
                      {log.serialNumber}
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusLabel status={log.result} />
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600 max-w-xs">{log.reason}</td>
                    <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {formatDateTime(log.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
