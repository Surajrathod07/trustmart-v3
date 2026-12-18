import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { QrCode, Download, ShieldCheck, ArrowRight, Fingerprint } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { downloadQrPngLabel } from '../../utils/fileDownload';
import { useToast } from '../../contexts/ToastContext';
import { SkeletonBlock, EmptyState } from '../../components/NeumorphicUI';
import type { ProductListing, ProductUnitSummary } from '../../types';

export const RegisterUnits: React.FC = () => {
  const { showToast } = useToast();
  const [products, setProducts] = useState<ProductListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [productListingId, setProductListingId] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [batchNumber, setBatchNumber] = useState('');
  const [manufacturingDate, setManufacturingDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [quantity, setQuantity] = useState(1);
  const [createdUnits, setCreatedUnits] = useState<ProductUnitSummary[]>([]);
  const [downloadingUnitId, setDownloadingUnitId] = useState<string | null>(null);

  const handleDownloadPng = async (unitId: string, serial: string) => {
    setDownloadingUnitId(unitId);
    try {
      await downloadQrPngLabel(unitId, serial);
      showToast(`Downloaded QR PNG label for ${serial}.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'QR PNG download failed', 'error');
    } finally {
      setDownloadingUnitId(null);
    }
  };

  useEffect(() => {
    apiRequest<{ products: ProductListing[] }>('/api/company/products')
      .then((data) => {
        setProducts(data.products);
        if (data.products.length > 0) {
          setProductListingId(data.products[0].id);
        }
      })
      .catch((err) => showToast(err instanceof Error ? err.message : 'Failed to load products', 'error'))
      .finally(() => setLoading(false));
  }, [showToast]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productListingId) return;
    setSubmitting(true);
    try {
      const data = await apiRequest<{ units: ProductUnitSummary[] }>(
        `/api/company/products/${productListingId}/units`,
        {
          method: 'POST',
          body: JSON.stringify({
            serialNumber,
            batchNumber,
            manufacturingDate,
            quantity: Number(quantity),
          }),
        }
      );
      setCreatedUnits(data.units);
      showToast(
        `Generated ${data.units.length} unique cryptographic ${
          data.units.length === 1 ? 'identity' : 'identities'
        }.`,
        'success'
      );
      setSerialNumber('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Registration failed', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <SkeletonBlock className="h-80" />;
  }

  if (products.length === 0) {
    return (
      <EmptyState
        icon={<QrCode className="w-6 h-6" />}
        title="Create a product listing first"
        description="You need at least one product listing in your catalogue before registering individual physical units."
        action={
          <Link
            to="/company/products"
            className="neu-btn-primary rounded-xl px-5 py-2.5 text-sm font-semibold inline-flex items-center gap-2"
          >
            <span>Go to Product Catalogue</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        }
      />
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl md:text-3xl font-bold text-[#1A202C]">
          Register Physical Product Units
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Each physical unit receives a 256-bit CSPRNG token, SHA-256 hash, AES-256-GCM escrow, and
          downloadable QR label.
        </p>
      </div>

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleRegister} className="lg:col-span-5 neu-card rounded-2xl p-6 space-y-4">
          <div>
            <label htmlFor="unit-product" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Product Listing
            </label>
            <select
              id="unit-product"
              value={productListingId}
              onChange={(e) => setProductListingId(e.target.value)}
              className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.brand})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="unit-serial" className="block text-xs font-semibold text-slate-700 mb-1.5">
              {quantity > 1 ? 'Serial Number Prefix' : 'Unique Serial Number'}
            </label>
            <input
              id="unit-serial"
              type="text"
              required
              value={serialNumber}
              onChange={(e) => setSerialNumber(e.target.value)}
              placeholder={quantity > 1 ? 'e.g. SN-2026-ALPHA' : 'e.g. SN-2026-ALPHA-001'}
              className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm font-mono-tabular"
            />
            {quantity > 1 && (
              <p className="text-[11px] text-slate-500 mt-1">
                Units will be numbered {serialNumber || 'PREFIX'}-001 through{' '}
                {serialNumber || 'PREFIX'}-{String(quantity).padStart(3, '0')}.
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="unit-batch" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Batch Number
              </label>
              <input
                id="unit-batch"
                type="text"
                required
                value={batchNumber}
                onChange={(e) => setBatchNumber(e.target.value)}
                placeholder="e.g. B-2026-12"
                className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm font-mono-tabular"
              />
            </div>

            <div>
              <label htmlFor="unit-qty" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Quantity (1–50)
              </label>
              <input
                id="unit-qty"
                type="number"
                min={1}
                max={50}
                required
                value={quantity}
                onChange={(e) => setQuantity(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm tabular-nums"
              />
            </div>
          </div>

          <div>
            <label htmlFor="unit-date" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Manufacturing Date
            </label>
            <input
              id="unit-date"
              type="date"
              required
              value={manufacturingDate}
              onChange={(e) => setManufacturingDate(e.target.value)}
              className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm font-mono-tabular"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full neu-btn-primary rounded-xl py-3 text-sm font-semibold disabled:opacity-60 cursor-pointer"
          >
            {submitting
              ? 'Generating Cryptographic Identities...'
              : 'Generate Identities & QR Codes'}
          </button>
        </form>

        <div className="lg:col-span-7 space-y-4">
          {createdUnits.length === 0 ? (
            <div className="neu-card rounded-2xl p-8 text-center">
              <div className="w-12 h-12 rounded-2xl neu-inset flex items-center justify-center text-[#059669] mx-auto mb-4">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <h2 className="font-display text-lg font-bold text-[#1A202C]">
                Cryptographic Issuance Ready
              </h2>
              <p className="text-sm text-slate-600 mt-1.5 max-w-md mx-auto leading-relaxed">
                Submit the registration form to generate unique 256-bit tokens on the server.
                Downloadable PNG QR labels will appear here immediately.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-bold text-[#1A202C]">
                  Issued Unit Identities ({createdUnits.length})
                </h2>
                <Link
                  to="/company/qr-management"
                  className="text-xs font-semibold text-[#059669] hover:underline"
                >
                  Open QR Management
                </Link>
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                {createdUnits.map((u) => (
                  <div key={u.id} className="neu-card rounded-2xl p-4 flex flex-col justify-between">
                    <div className="flex items-start gap-3">
                      {u.qrDataUrl && (
                        <img
                          src={u.qrDataUrl}
                          alt={`QR code for ${u.serialNumber}`}
                          className="w-24 h-24 rounded-lg bg-white p-1 shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="font-mono-tabular text-xs font-semibold text-[#059669]">
                          {u.unitCode}
                        </p>
                        <p className="font-mono-tabular text-sm font-bold text-[#1A202C] truncate mt-0.5">
                          {u.serialNumber}
                        </p>
                        <p className="text-xs text-slate-600 mt-1">
                          Batch {u.batchNumber}
                        </p>
                        <p className="font-mono-tabular text-[11px] text-slate-500 mt-1 truncate">
                          {u.maskedHash}
                        </p>
                      </div>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={downloadingUnitId === u.id}
                        onClick={() => void handleDownloadPng(u.id, u.serialNumber)}
                        className="neu-btn rounded-xl py-2 px-2.5 text-xs font-semibold text-[#1A202C] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        <Download className="w-3.5 h-3.5 text-[#059669]" />
                        <span>
                          {downloadingUnitId === u.id ? '...' : 'PNG Label'}
                        </span>
                      </button>
                      <Link
                        to={`/company/puf-enrollment?unit=${u.id}`}
                        className="neu-btn rounded-xl py-2 px-2.5 text-xs font-semibold text-[#059669] inline-flex items-center justify-center gap-1.5"
                      >
                        <Fingerprint className="w-3.5 h-3.5" />
                        <span>Enroll PUF</span>
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
