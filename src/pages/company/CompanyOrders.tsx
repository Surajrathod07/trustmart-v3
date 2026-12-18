import React, { useEffect, useState, useCallback } from 'react';
import {
  ShoppingBag,
  Truck,
  PackageCheck,
  Eye,
  QrCode,
  Download,
  Printer,
  X,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';
import { apiRequest, formatDateTime, formatInr } from '../../services/api';
import { downloadQrPngLabel } from '../../utils/fileDownload';
import { useAutoSync } from '../../hooks/useAutoSync';
import { useToast } from '../../contexts/ToastContext';
import {
  SkeletonBlock,
  EmptyState,
  StatusLabel,
  ProductImage,
} from '../../components/NeumorphicUI';
import type {
  OrderRecord,
  OrderShippingLabel,
  OrderShippingLabelsResponse,
} from '../../types';

export const CompanyOrders: React.FC = () => {
  const { showToast } = useToast();
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [downloadingUnitId, setDownloadingUnitId] = useState<string | null>(null);

  const [modalMode, setModalMode] = useState<'details' | 'ship' | null>(null);
  const [modalOrder, setModalOrder] = useState<OrderRecord | null>(null);
  const [labelsData, setLabelsData] = useState<OrderShippingLabelsResponse | null>(null);
  const [loadingLabels, setLoadingLabels] = useState(false);
  const [focusedLabel, setFocusedLabel] = useState<OrderShippingLabel | null>(null);

  const loadOrders = useCallback(async () => {
    try {
      const data = await apiRequest<{ orders: OrderRecord[] }>('/api/company/orders');
      setOrders(data.orders);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load orders', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  useAutoSync(loadOrders, 5000);

  const openOrderModal = async (order: OrderRecord, mode: 'details' | 'ship') => {
    setModalOrder(order);
    setModalMode(mode);
    setLabelsData(null);
    setFocusedLabel(null);
    setLoadingLabels(true);
    try {
      const res = await apiRequest<OrderShippingLabelsResponse>(
        `/api/company/orders/${order.id}/shipping-labels`
      );
      setLabelsData(res);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to load allocated QR labels',
        'error'
      );
    } finally {
      setLoadingLabels(false);
    }
  };

  const closeOrderModal = () => {
    setModalMode(null);
    setModalOrder(null);
    setLabelsData(null);
    setFocusedLabel(null);
  };

  const updateStatus = async (orderId: string, status: 'PROCESSING' | 'SHIPPED') => {
    setUpdatingId(orderId);
    try {
      await apiRequest(`/api/company/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      showToast(
        status === 'SHIPPED'
          ? 'Shipment confirmed and synced with customer order.'
          : 'Order marked as processing.',
        'success'
      );
      await loadOrders();
      if (status === 'SHIPPED') {
        closeOrderModal();
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update order status', 'error');
    } finally {
      setUpdatingId(null);
    }
  };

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

  const handlePrintLabel = (label: OrderShippingLabel) => {
    setFocusedLabel(label);
    window.setTimeout(() => {
      window.print();
    }, 150);
  };

  return (
    <div className="space-y-6">
      <div className="no-print">
        <h1 className="font-display text-2xl md:text-3xl font-bold text-[#1A202C]">
          Order Management & QR Label Dispatch
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Inspect allocated physical units, download/print exact QR labels, and confirm shipments.
        </p>
      </div>

      {loading ? (
        <SkeletonBlock className="h-72" />
      ) : orders.length === 0 ? (
        <EmptyState
          icon={<ShoppingBag className="w-6 h-6" />}
          title="No orders yet"
          description="Orders placed by customers for your products will appear here."
        />
      ) : (
        <div className="neu-card rounded-2xl overflow-hidden no-print">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-300/60 text-xs font-semibold text-slate-600">
                  <th className="py-3.5 px-4">Order</th>
                  <th className="py-3.5 px-4">Customer</th>
                  <th className="py-3.5 px-4">Assigned Product & Physical Units</th>
                  <th className="py-3.5 px-4">Order Status</th>
                  <th className="py-3.5 px-4">Verification</th>
                  <th className="py-3.5 px-4 text-right">Fulfilment Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-300/40 text-sm">
                {orders.map((order) => {
                  const verifiedCount = order.items.filter(
                    (i) => i.verificationStatus === 'VERIFIED'
                  ).length;
                  const canShip = order.status === 'PLACED' || order.status === 'PROCESSING';

                  return (
                    <tr key={order.id} className="hover:bg-white/40 transition-colors">
                      <td className="py-3.5 px-4">
                        <p className="font-mono-tabular font-bold text-[#1A202C]">
                          {order.orderNumber}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {formatDateTime(order.createdAt)} · {formatInr(order.totalAmount)}
                        </p>
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-medium text-[#1A202C]">{order.customerName}</p>
                        {order.customerEmail && (
                          <p className="text-xs text-slate-500">{order.customerEmail}</p>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="space-y-1.5">
                          {order.items.map((item) => (
                            <div key={item.id}>
                              <p className="font-medium text-[#1A202C]">{item.productName}</p>
                              <p className="font-mono-tabular text-xs text-slate-600">
                                {item.unitCode} · SN: {item.serialNumber}
                              </p>
                            </div>
                          ))}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusLabel status={order.status} />
                        {order.shippedAt && (
                          <p className="text-[11px] text-slate-500 mt-1">
                            Shipped {formatDateTime(order.shippedAt)}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        {verifiedCount > 0 && verifiedCount < order.items.length ? (
                          <div className="space-y-1">
                            <StatusLabel status="PARTIALLY_VERIFIED" />
                            <p className="text-[11px] text-slate-500 tabular-nums">
                              {verifiedCount} of {order.items.length} verified
                            </p>
                          </div>
                        ) : (
                          <div className="space-y-1">
                            {order.items.map((item) => (
                              <StatusLabel key={item.id} status={item.verificationStatus} />
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-end gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => void openOrderModal(order, 'details')}
                            className="neu-btn rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#1A202C] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#059669]" />
                            <span>View Order</span>
                          </button>

                          {order.status === 'PLACED' && (
                            <button
                              type="button"
                              disabled={updatingId === order.id}
                              onClick={() => void updateStatus(order.id, 'PROCESSING')}
                              className="neu-btn rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#1A202C] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                            >
                              <PackageCheck className="w-3.5 h-3.5 text-[#059669]" />
                              <span>Process</span>
                            </button>
                          )}

                          {canShip && (
                            <button
                              type="button"
                              disabled={updatingId === order.id}
                              onClick={() => void openOrderModal(order, 'ship')}
                              className="neu-btn-primary rounded-lg px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                            >
                              <Truck className="w-3.5 h-3.5" />
                              <span>Ship Order</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Order Details & Shipping Confirmation Modal */}
      {modalMode && modalOrder && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="company-order-modal-title"
        >
          <div className="neu-card rounded-3xl max-w-4xl w-full p-6 my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-300/60">
              <div>
                <div className="flex flex-wrap items-center gap-3">
                  <h2
                    id="company-order-modal-title"
                    className="font-display text-xl font-bold text-[#1A202C]"
                  >
                    {modalMode === 'ship'
                      ? `Shipping Label Verification — ${modalOrder.orderNumber}`
                      : `Order Details — ${modalOrder.orderNumber}`}
                  </h2>
                  <StatusLabel status={modalOrder.status} />
                </div>
                <p className="text-xs text-slate-600 mt-1">
                  Customer: <span className="font-semibold text-[#1A202C]">{modalOrder.customerName}</span>
                  {modalOrder.customerEmail ? ` (${modalOrder.customerEmail})` : ''} · Ordered{' '}
                  {formatDateTime(modalOrder.createdAt)} · Qty {modalOrder.items.length} ·{' '}
                  {formatInr(modalOrder.totalAmount)}
                </p>
              </div>
              <button
                type="button"
                onClick={closeOrderModal}
                aria-label="Close order modal"
                className="neu-btn rounded-lg p-2 text-slate-600 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalMode === 'ship' && (
              <div
                role="alert"
                className="mt-4 rounded-2xl bg-amber-50 border border-amber-300 px-4 py-3 flex items-start gap-3 text-xs text-amber-900"
              >
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-sm text-amber-950">
                    Attach the corresponding QR label to the assigned physical product before confirming shipment.
                  </p>
                  <p className="mt-0.5 text-amber-800">
                    Each physical unit below is bound permanently to its serial number and SHA-256 hash. Download or print every label before sealing the parcel.
                  </p>
                </div>
              </div>
            )}

            <div className="mt-5 grid sm:grid-cols-3 gap-3 text-xs">
              <div className="neu-inset rounded-xl p-3">
                <p className="text-slate-500">Order Placed</p>
                <p className="font-semibold text-[#1A202C] mt-0.5">
                  {formatDateTime(modalOrder.createdAt)}
                </p>
              </div>
              <div className="neu-inset rounded-xl p-3">
                <p className="text-slate-500">Shipped Timestamp</p>
                <p className="font-semibold text-[#1A202C] mt-0.5">
                  {modalOrder.shippedAt ? formatDateTime(modalOrder.shippedAt) : 'Not shipped yet'}
                </p>
              </div>
              <div className="neu-inset rounded-xl p-3">
                <p className="text-slate-500">Delivered Timestamp</p>
                <p className="font-semibold text-[#1A202C] mt-0.5">
                  {modalOrder.deliveredAt
                    ? formatDateTime(modalOrder.deliveredAt)
                    : 'Awaiting buyer receipt'}
                </p>
              </div>
            </div>

            {loadingLabels ? (
              <div className="mt-5 grid md:grid-cols-2 gap-4">
                <SkeletonBlock className="h-56" />
                <SkeletonBlock className="h-56" />
              </div>
            ) : labelsData ? (
              <div className="mt-5 space-y-4">
                <h3 className="font-display text-sm font-bold text-[#1A202C]">
                  Allocated Physical Units & Assigned QR Labels ({labelsData.labels.length})
                </h3>
                <div className="grid gap-4">
                  {labelsData.labels.map((label, idx) => (
                    <div
                      key={label.orderItemId}
                      className="neu-inset rounded-2xl p-4 flex flex-col md:flex-row gap-5 items-start md:items-center justify-between"
                    >
                      <div className="flex items-start gap-4 min-w-0 flex-1">
                        <div className="w-16 h-16 rounded-xl overflow-hidden bg-[#E3E6EB] shrink-0">
                          <ProductImage
                            src={label.imageUrl}
                            alt={label.productName}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0 space-y-1 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono-tabular font-bold text-[#059669]">
                              Unit {idx + 1} of {labelsData.labels.length}
                            </span>
                            <StatusLabel status={label.verificationStatus} />
                          </div>
                          <p className="font-display font-bold text-sm text-[#1A202C]">
                            {label.productName}
                          </p>
                          <p className="text-slate-600">
                            {label.brand} · {formatInr(label.unitPrice)}
                          </p>
                          <div className="grid sm:grid-cols-2 gap-x-6 gap-y-1 pt-1 font-mono-tabular text-[11px] text-slate-700">
                            <span>Physical ID: {label.unitCode}</span>
                            <span>Serial: {label.serialNumber}</span>
                            <span>Batch: {label.batchNumber}</span>
                            <span>Mfg Date: {label.manufacturingDate}</span>
                          </div>
                          <p className="font-mono-tabular text-[11px] text-[#059669] pt-0.5">
                            SHA-256 Fingerprint: {label.maskedHash}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row md:flex-col items-center gap-3 shrink-0 w-full md:w-auto">
                        <div className="bg-white rounded-xl p-2 border border-slate-200 shadow-xs">
                          <img
                            src={label.qrDataUrl}
                            alt={`Assigned QR code for ${label.serialNumber}`}
                            className="w-28 h-28 object-contain"
                          />
                        </div>

                        <div className="flex flex-wrap md:flex-col gap-2 w-full md:w-44">
                          <button
                            type="button"
                            onClick={() => setFocusedLabel(label)}
                            className="flex-1 neu-btn rounded-xl py-2 px-3 text-xs font-semibold text-[#1A202C] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <QrCode className="w-3.5 h-3.5 text-[#059669]" />
                            <span>View Assigned QR</span>
                          </button>
                          <button
                            type="button"
                            disabled={downloadingUnitId === label.productUnitId}
                            onClick={() =>
                              void handleDownloadPng(label.productUnitId, label.serialNumber)
                            }
                            className="flex-1 neu-btn-primary rounded-xl py-2 px-3 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>
                              {downloadingUnitId === label.productUnitId
                                ? 'Downloading...'
                                : 'Download PNG Label'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handlePrintLabel(label)}
                            className="flex-1 neu-btn rounded-xl py-2 px-3 text-xs font-semibold text-[#1A202C] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5 text-[#059669]" />
                            <span>Print Label</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="mt-6 pt-4 border-t border-slate-300/60 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={closeOrderModal}
                className="neu-btn rounded-xl px-4 py-2.5 text-xs font-semibold text-[#1A202C] cursor-pointer"
              >
                Close
              </button>

              <div className="flex items-center gap-3">
                {modalMode === 'details' &&
                  (modalOrder.status === 'PLACED' || modalOrder.status === 'PROCESSING') && (
                    <button
                      type="button"
                      onClick={() => setModalMode('ship')}
                      className="neu-btn-primary rounded-xl px-5 py-2.5 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                    >
                      <Truck className="w-4 h-4" />
                      <span>Ship Order</span>
                    </button>
                  )}

                {modalMode === 'ship' && (
                  <button
                    type="button"
                    disabled={updatingId === modalOrder.id || loadingLabels}
                    onClick={() => void updateStatus(modalOrder.id, 'SHIPPED')}
                    className="neu-btn-primary rounded-xl px-5 py-2.5 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    <Truck className="w-4 h-4" />
                    <span>
                      {updatingId === modalOrder.id
                        ? 'Confirming Shipment...'
                        : 'Confirm Shipment'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Focused Printable Assigned QR Label Dialog */}
      {focusedLabel && (
        <div
          className="fixed inset-0 z-[60] bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="assigned-qr-title"
        >
          <div className="neu-card rounded-3xl max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-4 no-print">
              <h3 id="assigned-qr-title" className="font-display text-lg font-bold text-[#1A202C]">
                Assigned Parcel QR Label
              </h3>
              <button
                type="button"
                onClick={() => setFocusedLabel(null)}
                aria-label="Close label preview"
                className="neu-btn rounded-lg p-2 text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-white rounded-2xl p-6 border border-slate-200 text-center">
              <div className="flex items-center justify-center gap-2 text-[#059669] mb-2">
                <ShieldCheck className="w-5 h-5" />
                <span className="font-display font-bold text-sm text-[#1A202C]">
                  TrustMart Order-Bound Seal
                </span>
              </div>
              <p className="font-display font-bold text-base text-[#1A202C]">
                {focusedLabel.productName}
              </p>
              <p className="text-xs text-slate-600 mt-0.5">
                {focusedLabel.brand} · Order {modalOrder?.orderNumber}
              </p>
              <div className="my-4 flex justify-center">
                <img
                  src={focusedLabel.qrDataUrl}
                  alt={`QR code for ${focusedLabel.serialNumber}`}
                  className="w-56 h-56 border border-slate-100 rounded-xl"
                />
              </div>
              <p className="font-mono-tabular text-sm font-bold text-[#1A202C]">
                SN: {focusedLabel.serialNumber}
              </p>
              <p className="font-mono-tabular text-[11px] text-slate-500 mt-0.5">
                {focusedLabel.unitCode} · Batch {focusedLabel.batchNumber} · Mfg{' '}
                {focusedLabel.manufacturingDate}
              </p>
              <p className="font-mono-tabular text-[11px] text-[#059669] mt-1">
                {focusedLabel.maskedHash}
              </p>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 no-print">
              <button
                type="button"
                disabled={downloadingUnitId === focusedLabel.productUnitId}
                onClick={() =>
                  void handleDownloadPng(focusedLabel.productUnitId, focusedLabel.serialNumber)
                }
                className="neu-btn-primary rounded-xl py-2.5 px-3 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <Download className="w-4 h-4" />
                <span>Download PNG</span>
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
