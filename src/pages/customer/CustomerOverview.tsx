import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  ShoppingBag,
  Clock,
  ShieldCheck,
  ScanLine,
  ArrowRight,
  AlertTriangle,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { apiRequest, formatDateTime, formatInr } from '../../services/api';
import { useAutoSync } from '../../hooks/useAutoSync';
import { SkeletonBlock, EmptyState, StatusLabel } from '../../components/NeumorphicUI';
import type { CustomerDashboardData } from '../../types';

export const CustomerOverview: React.FC = () => {
  const { user } = useAuth();
  const [data, setData] = useState<CustomerDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = useCallback(async () => {
    try {
      const result = await apiRequest<CustomerDashboardData>('/api/customer/dashboard');
      setData(result);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useAutoSync(loadDashboard, 5000);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid sm:grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <SkeletonBlock key={i} className="h-28" />
          ))}
        </div>
        <SkeletonBlock className="h-60" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <EmptyState
        icon={<AlertTriangle className="w-6 h-6" />}
        title="Unable to load customer overview"
        description={error || 'Please refresh the page.'}
      />
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl md:text-3xl font-bold text-[#1A202C]">
            Welcome, {user?.name}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Track your deliveries and verify received products against manufacturer identities.
          </p>
        </div>
        <Link
          to="/customer/scan"
          className="neu-btn-primary rounded-xl px-4 py-2.5 text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap"
        >
          <ScanLine className="w-4 h-4" />
          <span>Scan & Verify</span>
        </Link>
      </div>

      <div className="grid sm:grid-cols-3 gap-5">
        <div className="neu-card rounded-2xl p-5 flex items-start justify-between">
          <div>
            <p className="text-xs font-medium text-slate-600">Total Orders</p>
            <p className="font-display text-3xl font-bold text-[#1A202C] mt-2 tabular-nums">
              {data.stats.totalOrders}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl neu-inset flex items-center justify-center text-slate-600">
            <ShoppingBag className="w-5 h-5" />
          </div>
        </div>

        <div className="neu-card rounded-2xl p-5 flex items-start justify-between">
          <div>
            <p className="text-xs font-medium text-slate-600">Awaiting Verification</p>
            <p className="font-display text-3xl font-bold text-[#1A202C] mt-2 tabular-nums">
              {data.stats.awaitingVerification}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl neu-inset flex items-center justify-center text-amber-600">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        <div className="neu-card rounded-2xl p-5 flex items-start justify-between">
          <div>
            <p className="text-xs font-medium text-slate-600">Verified Products</p>
            <p className="font-display text-3xl font-bold text-[#059669] mt-2 tabular-nums">
              {data.stats.verifiedProducts}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl neu-inset flex items-center justify-center text-[#059669]">
            <ShieldCheck className="w-5 h-5" />
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-8 neu-card rounded-2xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-lg font-bold text-[#1A202C]">Recent Orders</h2>
            <Link to="/customer/orders" className="text-xs font-semibold text-[#059669] hover:underline">
              View All Orders
            </Link>
          </div>

          {data.recentOrders.length === 0 ? (
            <EmptyState
              icon={<ShoppingBag className="w-6 h-6" />}
              title="No orders placed yet"
              description="Browse registered products to place your first verified order."
              action={
                <Link
                  to="/customer/explore"
                  className="neu-btn-primary rounded-xl px-4 py-2 text-xs font-semibold"
                >
                  Explore Products
                </Link>
              }
            />
          ) : (
            <div className="divide-y divide-slate-300/50">
              {data.recentOrders.map((order) => (
                <div key={order.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-mono-tabular text-sm font-bold text-[#1A202C]">
                      {order.orderNumber}
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      <span>{order.items.map((i) => i.productName).join(', ')}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{formatDateTime(order.createdAt)}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="tabular-nums font-medium">{formatInr(order.totalAmount)}</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <StatusLabel status={order.status} />
                    {order.status === 'DELIVERED' && order.items[0] && (
                      <Link
                        to={`/customer/scan?item=${order.items[0].id}`}
                        className="neu-btn-primary rounded-lg px-3 py-1.5 text-xs font-semibold"
                      >
                        Verify Now
                      </Link>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-4 neu-card rounded-2xl p-6">
          <div className="w-11 h-11 rounded-xl neu-inset flex items-center justify-center text-[#059669] mb-4">
            <ScanLine className="w-5 h-5" />
          </div>
          <h2 className="font-display text-lg font-bold text-[#1A202C]">
            Quick Scan & Verify
          </h2>
          <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
            Once you confirm delivery of a shipped package, scan the QR seal using your phone
            camera or upload the QR label image.
          </p>
          <Link
            to="/customer/scan"
            className="mt-5 w-full neu-btn-primary rounded-xl py-2.5 px-4 text-sm font-semibold inline-flex items-center justify-center gap-2"
          >
            <span>Open Scanner</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </section>
      </div>
    </div>
  );
};
