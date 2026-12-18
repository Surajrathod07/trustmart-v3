import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { QrCode, Download, Printer, Eye, Search, Ban, X, ShieldCheck, Fingerprint } from 'lucide-react';
import { apiRequest, formatDateTime } from '../../services/api';
import { downloadQrPngLabel } from '../../utils/fileDownload';
import { useAutoSync } from '../../hooks/useAutoSync';
import { useToast } from '../../contexts/ToastContext';
import { SkeletonBlock, EmptyState, StatusLabel } from '../../components/NeumorphicUI';
import type { ProductUnitSummary } from '../../types';

interface QrDetailResponse {
  unitId: string;
  unitCode: string;
  serialNumber: string;
  batchNumber: string;
  manufacturingDate: string;
  productName: string;
  brand: string;
  maskedHash: string;
  status: string;
  createdAt: string;
  qrDataUrl: string;
}

export const QRManagement: React.FC = () => {
  const { showToast } = useToast();
  const [units, setUnits] = useState<ProductUnitSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [selectedQr, setSelectedQr] = useState<QrDetailResponse | null>(null);
  const [loadingQr, setLoadingQr] = useState(false);
  const [downloadingUnitId, setDownloadingUnitId] = useState<string | null>(null);

  const loadUnits = useCallback(async () => {
    try {
      const data = await apiRequest<{ units: ProductUnitSummary[] }>('/api/company/units');
      setUnits(data.units);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load product units', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadUnits();
  }, [loadUnits]);

  useAutoSync(loadUnits, 5000);

  const handleDownloadPng = async (unitId: string, serialNumber: string) => {
    setDownloadingUnitId(unitId);
    try {
      await downloadQrPngLabel(unitId, serialNumber);
      showToast(`Downloaded QR PNG label for ${serialNumber}.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'QR PNG download failed', 'error');
    } finally {
      setDownloadingUnitId(null);
    }
  };

  const openQrModal = async (unitId: string) => {
    setLoadingQr(true);
    try {
      const detail = await apiRequest<QrDetailResponse>(`/api/company/units/${unitId}/qr`);
      setSelectedQr(detail);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to decrypt unit QR', 'error');
    } finally {
      setLoadingQr(false);
    }
  };

  const handleRevoke = async (unitId: string, serialNumber: string) => {
    try {
      await apiRequest(`/api/company/units/${unitId}/revoke`, { method: 'PATCH' });
      showToast(`Identity for ${serialNumber} revoked.`, 'info');
      await loadUnits();
      if (selectedQr?.unitId === unitId) {
        setSelectedQr((prev) => (prev ? { ...prev, status: 'REVOKED' } : null));
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to revoke identity', 'error');
    }
  };

  const filtered = units.filter((u) => {
    const matchesStatus = statusFilter === 'ALL' || u.status === statusFilter;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      u.serialNumber.toLowerCase().includes(q) ||
      u.batchNumber.toLowerCase().includes(q) ||
      u.unitCode.toLowerCase().includes(q) ||
      (u.productName || '').toLowerCase().includes(q);
    return matchesStatus && matchesSearch;
  });

  return (
    <div className="space-y-6">
      <div className="no-print">
        <h1 className="font-display text-2xl md:text-3xl font-bold text-[#1A202C]">
          QR Management
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Recover and print deterministic QR labels from AES-256-GCM escrow without regenerating
          product identities.
        </p>
      </div>

      <div className="flex flex-col md:flex-row gap-4 justify-between no-print">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by serial, batch, unit code, or product..."
            aria-label="Search registered units"
            className="w-full neu-input rounded-xl pl-10 pr-4 py-2.5 text-sm"
          />
        </div>

        <div className="flex items-center gap-1.5 p-1 neu-inset rounded-xl overflow-x-auto">
          {['ALL', 'AVAILABLE', 'ASSIGNED', 'VERIFIED', 'REVOKED'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                statusFilter === st ? 'neu-card-sm text-[#059669]' : 'text-slate-600'
              }`}
            >
              {st === 'ALL' ? 'All' : st.charAt(0) + st.slice(1).toLowerCase()}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <SkeletonBlock className="h-72" />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<QrCode className="w-6 h-6" />}
          title="No registered product units found"
          description="Register physical product units to view and download their cryptographic QR labels."
        />
      ) : (
        <div className="neu-card rounded-2xl overflow-hidden no-print">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-300/60 text-xs font-semibold text-slate-600">
                  <th className="py-3.5 px-4">Product & Unit ID</th>
                  <th className="py-3.5 px-4">Serial / Batch</th>
                  <th className="py-3.5 px-4">Masked SHA-256 Hash</th>
                  <th className="py-3.5 px-4">Registered</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-300/40 text-sm">
                {filtered.map((unit) => (
                  <tr key={unit.id} className="hover:bg-white/40 transition-colors">
                    <td className="py-3.5 px-4">
                      <p className="font-semibold text-[#1A202C]">{unit.productName}</p>
                      <p className="font-mono-tabular text-xs text-slate-500 mt-0.5">
                        {unit.unitCode}
                      </p>
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-mono-tabular font-semibold text-[#1A202C]">
                        {unit.serialNumber}
                      </p>
                      <p className="text-xs text-slate-600">Batch {unit.batchNumber}</p>
                    </td>
                    <td className="py-3.5 px-4 font-mono-tabular text-xs text-slate-600">
                      {unit.maskedHash}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {formatDateTime(unit.createdAt)}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusLabel status={unit.status} />
                        {unit.hasPufSeal && unit.pufSealCode && (
                          <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 font-mono-tabular text-[10px] font-semibold text-[#059669]">
                            PUF: {unit.pufSealCode}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center justify-end gap-2">
                        {unit.status === 'AVAILABLE' && (
                          <Link
                            to={`/company/puf-enrollment?unit=${unit.id}`}
                            aria-label={`Enroll Optical PUF for ${unit.serialNumber}`}
                            className="neu-btn rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#1A202C] inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Fingerprint className="w-3.5 h-3.5 text-[#059669]" />
                            <span>{unit.hasPufSeal ? 'Re-enroll PUF' : 'Enroll PUF'}</span>
                          </Link>
                        )}
                        <button
                          type="button"
                          onClick={() => openQrModal(unit.id)}
                          disabled={loadingQr}
                          aria-label={`View QR for ${unit.serialNumber}`}
                          className="neu-btn rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#1A202C] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <Eye className="w-3.5 h-3.5 text-[#059669]" />
                          <span>View QR</span>
                        </button>
                        <button
                          type="button"
                          disabled={downloadingUnitId === unit.id}
                          onClick={() => void handleDownloadPng(unit.id, unit.serialNumber)}
                          aria-label={`Download PNG QR for ${unit.serialNumber}`}
                          className="neu-btn rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#1A202C] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
                        >
                          <Download className="w-3.5 h-3.5 text-[#059669]" />
                          <span>{downloadingUnitId === unit.id ? '...' : 'PNG'}</span>
                        </button>
                        {unit.status !== 'REVOKED' && (
                          <button
                            type="button"
                            onClick={() => handleRevoke(unit.id, unit.serialNumber)}
                            aria-label={`Revoke identity for ${unit.serialNumber}`}
                            className="neu-btn rounded-lg p-1.5 text-slate-500 hover:text-[#DC2626] cursor-pointer"
                            title="Revoke Identity"
                          >
                            <Ban className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* QR Detail & Printable Label Modal */}
      {selectedQr && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="qr-modal-title"
        >
          <div className="neu-card rounded-3xl max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-4 no-print">
              <h2 id="qr-modal-title" className="font-display text-lg font-bold text-[#1A202C]">
                Cryptographic QR Label
              </h2>
              <button
                type="button"
                onClick={() => setSelectedQr(null)}
                aria-label="Close QR modal"
                className="neu-btn rounded-lg p-2 text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Printable Label Surface */}
            <div className="bg-white rounded-2xl p-6 border border-slate-200 text-center shadow-xs">
              <div className="flex items-center justify-center gap-2 text-[#059669] mb-2">
                <ShieldCheck className="w-5 h-5" />
                <span className="font-display font-bold text-sm tracking-tight text-[#1A202C]">
                  TrustMart Verified Identity
                </span>
              </div>
              <p className="font-display font-bold text-base text-[#1A202C]">
                {selectedQr.productName}
              </p>
              <p className="text-xs text-slate-600 mt-0.5">
                {selectedQr.brand} · Batch {selectedQr.batchNumber}
              </p>

              <div className="my-4 flex justify-center">
                <img
                  src={selectedQr.qrDataUrl}
                  alt={`QR code for ${selectedQr.serialNumber}`}
                  className="w-56 h-56 border border-slate-100 rounded-xl"
                />
              </div>

              <p className="font-mono-tabular text-sm font-bold text-[#1A202C]">
                SN: {selectedQr.serialNumber}
              </p>
              <p className="font-mono-tabular text-[11px] text-slate-500 mt-0.5">
                {selectedQr.unitCode} · {selectedQr.maskedHash}
              </p>
              <p className="mt-3 pt-2.5 border-t border-slate-200 text-xs font-semibold text-[#059669]">
                Scan to Verify via TrustMart
              </p>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3 no-print">
              <button
                type="button"
                disabled={downloadingUnitId === selectedQr.unitId}
                onClick={() => void handleDownloadPng(selectedQr.unitId, selectedQr.serialNumber)}
                className="neu-btn-primary rounded-xl py-2.5 px-3 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <Download className="w-4 h-4" />
                <span>
                  {downloadingUnitId === selectedQr.unitId ? 'Downloading...' : 'Download PNG'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="neu-btn rounded-xl py-2.5 px-3 text-xs font-semibold text-[#1A202C] inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Printer className="w-4 h-4 text-[#059669]" />
                <span>Print Label</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
