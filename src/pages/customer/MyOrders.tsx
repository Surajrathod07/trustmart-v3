import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { PackageCheck, ScanLine, ShoppingBag, Eye, X, CheckCircle2 } from 'lucide-react';
import { apiRequest, formatDateTime, formatInr } from '../../services/api';
import { useAutoSync } from '../../hooks/useAutoSync';
import { useToast } from '../../contexts/ToastContext';
import { ProductImage, SkeletonBlock, EmptyState, StatusLabel } from '../../components/NeumorphicUI';
import type { OrderRecord } from '../../types';

const LIFECYCLE_STEPS = [
  { key: 'PLACED', label: 'Order Placed' },
  { key: 'ALLOCATED', label: 'Confirmed / Allocated' },
  { key: 'SHIPPED', label: 'Shipped' },
  { key: 'DELIVERED', label: 'Delivered' },
  { key: 'VERIFIED', label: 'Verified' },
] as const;

function getProgressStepIndex(order: OrderRecord): number {
  if (order.status === 'VERIFIED') return 4;
  if (order.status === 'DELIVERED') return 3;
  if (order.status === 'SHIPPED') return 2;
  if (order.status === 'PROCESSING') return 1;
  return 1; // Placed orders immediately allocate physical units in TrustMart
}

function getOrderDisplayStatus(order: OrderRecord): string {
  const verifiedCount = order.items.filter((i) => i.verificationStatus === 'VERIFIED').length;
  if (order.status === 'DELIVERED' && verifiedCount > 0 && verifiedCount < order.items.length) {
    return 'PARTIALLY_VERIFIED';
  }
  return order.status;
}

function getVerificationEligibilityText(order: OrderRecord): string {
  const total = order.items.length;
  const verifiedCount = order.items.filter((i) => i.verificationStatus === 'VERIFIED').length;
  if (order.status === 'VERIFIED' || (total > 0 && verifiedCount === total)) {
    return `All ${total} ${total === 1 ? 'unit' : 'units'} cryptographically verified`;
  }
  if (order.status === 'DELIVERED') {
    if (verifiedCount > 0) {
      return `Eligible (${verifiedCount} of ${total} units verified — partially verified)`;
    }
    return 'Delivery confirmed — ready for QR verification';
  }
  if (order.status === 'SHIPPED') {
    return 'Order shipped — confirm delivery once parcel arrives to unlock verification';
  }
  return 'Physical unit allocated — awaiting manufacturer shipment';
}

export const MyOrders: React.FC = () => {
  const { showToast } = useToast();
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [detailOrder, setDetailOrder] = useState<OrderRecord | null>(null);

  const loadOrders = useCallback(async () => {
    try {
      const data = await apiRequest<{ orders: OrderRecord[] }>('/api/customer/orders');
      setOrders(data.orders);
      setDetailOrder((prev) =>
        prev ? data.orders.find((o) => o.id === prev.id) || prev : null
      );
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

  const confirmDelivery = async (orderId: string) => {
    setConfirmingId(orderId);
    try {
      await apiRequest(`/api/customer/orders/${orderId}/confirm-delivery`, { method: 'POST' });
      showToast('Delivery confirmed. You can now scan and verify the product.', 'success');
      await loadOrders();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not confirm delivery', 'error');
    } finally {
      setConfirmingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl md:text-3xl font-bold text-[#1A202C]">My Orders</h1>
        <p className="text-sm text-slate-600 mt-1">
          Track live order progress, confirm receipt of shipped parcels, and authenticate each
          allocated product unit.
        </p>
      </div>

      {loading ? (
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <SkeletonBlock key={i} className="h-36" />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <EmptyState
          icon={<ShoppingBag className="w-6 h-6" />}
          title="No orders yet"
          description="Explore registered products to place an order with bound cryptographic authentication."
          action={
            <Link
              to="/customer/explore"
              className="neu-btn-primary rounded-xl px-5 py-2.5 text-sm font-semibold"
            >
              Explore Products
            </Link>
          }
        />
      ) : (
        <div className="space-y-5">
          {orders.map((order) => {
            const activeStep = getProgressStepIndex(order);
            const displayStatus = getOrderDisplayStatus(order);
            const verifiedCount = order.items.filter(
              (i) => i.verificationStatus === 'VERIFIED'
            ).length;
            const pendingItem = order.items.find((i) => i.verificationStatus !== 'VERIFIED');
            const canVerify = order.status === 'DELIVERED' || order.status === 'VERIFIED';

            return (
              <article key={order.id} className="neu-card rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-300/50">
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <p className="font-mono-tabular text-sm font-bold text-[#1A202C]">
                        {order.orderNumber}
                      </p>
                      <span className="text-xs text-slate-500 tabular-nums">
                        Qty {order.items.length}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Ordered {formatDateTime(order.createdAt)} · Total{' '}
                      <span className="font-semibold text-[#1A202C] tabular-nums">
                        {formatInr(order.totalAmount)}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <StatusLabel status={displayStatus} />
                    <button
                      type="button"
                      onClick={() => setDetailOrder(order)}
                      className="neu-btn rounded-xl px-3 py-1.5 text-xs font-semibold text-[#1A202C] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>View Order</span>
                    </button>
                    {order.status === 'SHIPPED' && (
                      <button
                        type="button"
                        disabled={confirmingId === order.id}
                        onClick={() => confirmDelivery(order.id)}
                        className="neu-btn-primary rounded-xl px-3.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        <PackageCheck className="w-3.5 h-3.5" />
                        <span>
                          {confirmingId === order.id ? 'Confirming...' : 'Confirm Delivery'}
                        </span>
                      </button>
                    )}
                    {canVerify && pendingItem && (
                      <Link
                        to={`/customer/scan?order=${order.id}&item=${pendingItem.id}`}
                        className="neu-btn-primary rounded-xl px-3.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <ScanLine className="w-3.5 h-3.5" />
                        <span>Verify Product</span>
                      </Link>
                    )}
                  </div>
                </div>

                {/* Delivery & Verification Lifecycle Stepper */}
                <div className="neu-inset rounded-xl p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-[#1A202C]">
                      {getVerificationEligibilityText(order)}
                    </span>
                    <span className="text-slate-500 tabular-nums">
                      {verifiedCount}/{order.items.length} verified
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5 pt-1">
                    {LIFECYCLE_STEPS.map((step, idx) => {
                      const reached = idx <= activeStep;
                      return (
                        <div key={step.key} className="space-y-1">
                          <div
                            className={`h-1.5 rounded-full transition-colors ${
                              reached ? 'bg-[#059669]' : 'bg-slate-300/80'
                            }`}
                          />
                          <p
                            className={`text-[10px] leading-tight flex items-center gap-1 ${
                              reached ? 'text-[#047857] font-semibold' : 'text-slate-500'
                            }`}
                          >
                            {reached && <CheckCircle2 className="w-2.5 h-2.5 shrink-0 hidden sm:inline" />}
                            <span className="truncate">{step.label}</span>
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="divide-y divide-slate-300/40">
                  {order.items.map((item, idx) => (
                    <div
                      key={item.id}
                      className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-16 h-16 rounded-xl overflow-hidden bg-[#E3E6EB] shrink-0">
                          <ProductImage
                            src={item.imageUrl}
                            alt={item.productName}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="font-display font-bold text-sm text-[#1A202C] truncate">
                            {item.productName}
                            {order.items.length > 1 ? ` (Unit ${idx + 1} of ${order.items.length})` : ''}
                          </p>
                          <p className="text-xs text-slate-600 mt-0.5">
                            <span>{item.companyName}</span>
                            <span aria-hidden="true"> · </span>
                            <span className="font-mono-tabular">SN: {item.serialNumber}</span>
                            <span aria-hidden="true"> · </span>
                            <span className="font-mono-tabular">{item.unitCode}</span>
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            <StatusLabel status={item.verificationStatus} />
                            {item.hasPufSeal && item.pufSealCode && (
                              <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 font-mono-tabular text-[10px] font-semibold text-[#059669]">
                                Optical PUF: {item.pufSealCode} ·{' '}
                                {(item.dualLayerStatus || 'PENDING').replace(/_/g, ' ')}
                              </span>
                            )}
                            {item.maskedExpectedHash && (
                              <span className="font-mono-tabular text-[11px] text-slate-500">
                                {item.maskedExpectedHash}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0">
                        {canVerify ? (
                          <Link
                            to={`/customer/scan?order=${order.id}&item=${item.id}`}
                            className="neu-btn-primary rounded-xl px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            <ScanLine className="w-3.5 h-3.5" />
                            <span>
                              {item.verificationStatus === 'VERIFIED'
                                ? 'Re-verify Unit'
                                : 'Verify Product'}
                            </span>
                          </Link>
                        ) : (
                          <span className="text-xs text-slate-500">
                            {order.status === 'SHIPPED'
                              ? 'Confirm delivery to verify'
                              : 'Awaiting shipment'}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {detailOrder && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="order-detail-title"
        >
          <div className="neu-card rounded-3xl max-w-xl w-full p-6 my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 id="order-detail-title" className="font-display text-lg font-bold text-[#1A202C]">
                  Order {detailOrder.orderNumber}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Placed {formatDateTime(detailOrder.createdAt)} · Qty {detailOrder.items.length}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailOrder(null)}
                aria-label="Close order details"
                className="neu-btn rounded-lg p-2 text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="neu-inset rounded-xl p-3.5">
                  <span className="text-slate-500 block">Order Status</span>
                  <div className="mt-1">
                    <StatusLabel status={getOrderDisplayStatus(detailOrder)} />
                  </div>
                </div>
                <div className="neu-inset rounded-xl p-3.5">
                  <span className="text-slate-500 block">Total Amount</span>
                  <span className="font-bold text-[#1A202C] tabular-nums text-sm mt-1 block">
                    {formatInr(detailOrder.totalAmount)}
                  </span>
                </div>
                <div className="neu-inset rounded-xl p-3.5">
                  <span className="text-slate-500 block">Shipped Timestamp</span>
                  <span className="font-semibold text-[#1A202C] mt-1 block">
                    {detailOrder.shippedAt
                      ? formatDateTime(detailOrder.shippedAt)
                      : 'Pending dispatch'}
                  </span>
                </div>
                <div className="neu-inset rounded-xl p-3.5">
                  <span className="text-slate-500 block">Delivered Timestamp</span>
                  <span className="font-semibold text-[#1A202C] mt-1 block">
                    {detailOrder.deliveredAt
                      ? formatDateTime(detailOrder.deliveredAt)
                      : 'Pending confirmation'}
                  </span>
                </div>
              </div>

              <div className="space-y-2.5 pt-1">
                <p className="font-semibold text-slate-700">
                  Allocated Physical Units ({detailOrder.items.length})
                </p>
                {detailOrder.items.map((item, idx) => (
                  <div
                    key={item.id}
                    className="neu-inset rounded-xl p-3.5 flex items-start justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[#1A202C] text-sm">
                          {item.productName}
                        </span>
                        {detailOrder.items.length > 1 && (
                          <span className="text-[11px] text-slate-500">#{idx + 1}</span>
                        )}
                      </div>
                      <p className="font-mono-tabular text-slate-600">
                        Serial: {item.serialNumber} · Unit: {item.unitCode}
                      </p>
                      <p className="font-mono-tabular text-slate-500">
                        Batch: {item.batchNumber || 'N/A'} · Mfg:{' '}
                        {item.manufacturingDate || 'N/A'}
                      </p>
                      <p className="font-mono-tabular text-[#059669]">
                        Expected Hash: {item.maskedExpectedHash}
                      </p>
                    </div>
                    <div className="shrink-0 flex flex-col items-end gap-2">
                      <StatusLabel status={item.verificationStatus} />
                      {(detailOrder.status === 'DELIVERED' || detailOrder.status === 'VERIFIED') && (
                        <Link
                          to={`/customer/scan?order=${detailOrder.id}&item=${item.id}`}
                          className="neu-btn-primary rounded-lg px-2.5 py-1.5 text-[11px] font-semibold inline-flex items-center gap-1"
                        >
                          <ScanLine className="w-3 h-3" />
                          <span>Verify</span>
                        </Link>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
