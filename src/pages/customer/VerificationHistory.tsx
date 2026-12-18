import React, { useEffect, useState, useCallback } from 'react';
import { ShieldCheck, Download, Fingerprint } from 'lucide-react';
import { apiRequest, formatDateTime } from '../../services/api';
import {
  downloadDualLayerCertificate,
  downloadVerificationCertificate,
} from '../../utils/fileDownload';
import { useAutoSync } from '../../hooks/useAutoSync';
import { useToast } from '../../contexts/ToastContext';
import { SkeletonBlock, EmptyState, StatusLabel } from '../../components/NeumorphicUI';
import type { PufVerificationReportDto, VerificationLogEntry } from '../../types';

interface DualLayerHistoryRow extends PufVerificationReportDto {
  orderNumber?: string;
  serialNumber?: string;
  productName?: string;
  brand?: string;
  companyName?: string;
}

export const VerificationHistory: React.FC = () => {
  const { showToast } = useToast();
  const [logs, setLogs] = useState<VerificationLogEntry[]>([]);
  const [pufResults, setPufResults] = useState<DualLayerHistoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    try {
      const [qrData, pufData] = await Promise.all([
        apiRequest<{ verifications: VerificationLogEntry[] }>('/api/customer/verifications'),
        apiRequest<{ results: DualLayerHistoryRow[] }>('/api/customer/puf/results'),
      ]);
      setLogs(qrData.verifications);
      setPufResults(pufData.results);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load history', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  useAutoSync(loadHistory, 5000);

  const handleDownload = async (id: string, reference: string, isDual = false) => {
    setDownloadingId(id);
    try {
      if (isDual) {
        await downloadDualLayerCertificate(id, reference);
      } else {
        await downloadVerificationCertificate(id, reference);
      }
      showToast('Verification certificate downloaded.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Download failed', 'error');
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl md:text-3xl font-bold text-[#1A202C]">
          Verification History
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Complete record of your cryptographic QR checks, Optical PUF 3-pose challenges, and
          downloadable certificates.
        </p>
      </div>

      {loading ? (
        <SkeletonBlock className="h-72" />
      ) : logs.length === 0 && pufResults.length === 0 ? (
        <EmptyState
          icon={<ShieldCheck className="w-6 h-6" />}
          title="No verification history yet"
          description="Your QR authentication checks and certificates will appear here after scanning a delivered product."
        />
      ) : (
        <div className="space-y-8">
          {pufResults.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-display text-lg font-bold text-[#1A202C] flex items-center gap-2">
                <Fingerprint className="w-5 h-5 text-[#059669]" />
                <span>Dual-Layer Optical PUF Verifications ({pufResults.length})</span>
              </h2>
              <div className="space-y-3">
                {pufResults.map((res) => (
                  <article
                    key={res.id}
                    className="neu-card rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span
                          className={`px-2.5 py-0.5 rounded-lg text-[11px] font-bold ${
                            res.overallDualStatus === 'DUAL_LAYER_VERIFICATION_PASSED'
                              ? 'bg-emerald-50 text-[#059669] border border-emerald-200'
                              : 'bg-red-50 text-[#DC2626] border border-red-200'
                          }`}
                        >
                          {res.overallDualStatus.replace(/_/g, ' ')}
                        </span>
                        <span className="font-mono-tabular text-xs font-bold text-[#1A202C]">
                          {res.verificationReference}
                        </span>
                        <span className="font-mono-tabular text-xs font-semibold text-[#059669]">
                          Score: {res.overallScore}/1000
                        </span>
                        <span className="text-xs text-slate-500">
                          {formatDateTime(res.verifiedAt)}
                        </span>
                      </div>
                      <h3 className="font-display font-bold text-base text-[#1A202C]">
                        {res.productName}
                      </h3>
                      <p className="text-xs text-slate-600">
                        <span>{res.companyName}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono-tabular">Order {res.orderNumber}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono-tabular">Seal {res.sealCode}</span>
                      </p>
                      <p className="text-xs text-slate-500 pt-1">{res.decisionReason}</p>
                    </div>

                    <div className="shrink-0">
                      <button
                        type="button"
                        disabled={downloadingId === res.id}
                        onClick={() => void handleDownload(res.id, res.verificationReference, true)}
                        className="neu-btn rounded-xl px-3.5 py-2 text-xs font-semibold text-[#1A202C] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        <Download className="w-3.5 h-3.5 text-[#059669]" />
                        <span>{downloadingId === res.id ? 'Downloading...' : 'Dual-Layer Report'}</span>
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          {logs.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-display text-lg font-bold text-[#1A202C]">
                Cryptographic QR Verification Logs ({logs.length})
              </h2>
              <div className="space-y-3">
                {logs.map((log) => (
                  <article
                    key={log.id}
                    className="neu-card rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <StatusLabel status={log.result} />
                        <span className="font-mono-tabular text-xs font-bold text-[#1A202C]">
                          {log.verificationReference}
                        </span>
                        <span className="text-xs text-slate-500">
                          {formatDateTime(log.createdAt)}
                        </span>
                      </div>
                      <h3 className="font-display font-bold text-base text-[#1A202C]">
                        {log.productName}
                      </h3>
                      <p className="text-xs text-slate-600">
                        <span>{log.companyName}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono-tabular">Order {log.orderNumber}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono-tabular">SN: {log.serialNumber}</span>
                      </p>
                      <p className="text-xs text-slate-500 pt-1">{log.reason}</p>
                    </div>

                    <div className="shrink-0">
                      <button
                        type="button"
                        disabled={downloadingId === log.id}
                        onClick={() => void handleDownload(log.id, log.verificationReference, false)}
                        className="neu-btn rounded-xl px-3.5 py-2 text-xs font-semibold text-[#1A202C] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        <Download className="w-3.5 h-3.5 text-[#059669]" />
                        <span>{downloadingId === log.id ? 'Downloading...' : 'Download Report'}</span>
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
