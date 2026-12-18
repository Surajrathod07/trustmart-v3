import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Package,
  QrCode,
  ShoppingBag,
  ShieldCheck,
  AlertTriangle,
  Truck,
  Plus,
} from 'lucide-react';
import { apiRequest, formatDateTime } from '../../services/api';
import { useAutoSync } from '../../hooks/useAutoSync';
import { SkeletonBlock, StatusLabel, EmptyState } from '../../components/NeumorphicUI';
import type { CompanyDashboardData } from '../../types';

export const CompanyOverview: React.FC = () => {
  const [data, setData] = useState<CompanyDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = useCallback(async () => {
    try {
      const result = await apiRequest<CompanyDashboardData>('/api/company/dashboard');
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
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <SkeletonBlock key={i} className="h-28" />
          ))}
        </div>
        <SkeletonBlock className="h-64" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <EmptyState
        icon={<AlertTriangle className="w-6 h-6" />}
        title="Unable to load company overview"
        description={error || 'Please refresh the page to try again.'}
      />
    );
  }

  const statCards = [
    {
      label: 'Total Registered Units',
      value: data.stats.totalRegisteredUnits,
      icon: <QrCode className="w-5 h-5 text-[#059669]" />,
    },
    {
      label: 'Available Inventory',
      value: data.stats.availableInventory,
      icon: <Package className="w-5 h-5 text-[#059669]" />,
    },
    {
      label: 'Total Orders',
      value: data.stats.totalOrders,
      icon: <ShoppingBag className="w-5 h-5 text-slate-600" />,
    },
    {
      label: 'Verified Products',
      value: data.stats.verifiedProducts,
      icon: <ShieldCheck className="w-5 h-5 text-[#059669]" />,
    },
    {
      label: 'Failed Verifications',
      value: data.stats.failedVerifications,
      icon: <AlertTriangle className="w-5 h-5 text-[#DC2626]" />,
    },
    {
      label: 'Pending Deliveries',
      value: data.stats.pendingDeliveries,
      icon: <Truck className="w-5 h-5 text-slate-600" />,
    },
  ];

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl md:text-3xl font-bold text-[#1A202C]">
            Manufacturer Overview
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Live cryptographic inventory, order allocation, and customer authentication metrics.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link
            to="/company/register-unit"
            className="neu-btn-primary rounded-xl px-4 py-2.5 text-xs md:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Register Units</span>
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 md:gap-5">
        {statCards.map((card) => (
          <div key={card.label} className="neu-card rounded-2xl p-5 flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-slate-600">{card.label}</p>
              <p className="font-display text-2xl md:text-3xl font-bold text-[#1A202C] mt-2 tabular-nums">
                {card.value}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl neu-inset flex items-center justify-center shrink-0">
              {card.icon}
            </div>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <section className="neu-card rounded-2xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-lg font-bold text-[#1A202C]">Recent Orders</h2>
            <Link to="/company/orders" className="text-xs font-semibold text-[#059669] hover:underline">
              Manage All
            </Link>
          </div>
          {data.recentOrders.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              No customer orders have been placed yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-300/50">
              {data.recentOrders.map((order) => (
                <div key={`${order.orderId}-${order.serialNumber}`} className="py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#1A202C] truncate">
                      {order.productName}
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      <span className="font-mono-tabular">{order.orderNumber}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{order.customerName}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono-tabular">{order.serialNumber}</span>
                    </p>
                  </div>
                  <StatusLabel status={order.status} />
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="neu-card rounded-2xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-lg font-bold text-[#1A202C]">
              Recent Verification Activity
            </h2>
            <Link
              to="/company/verifications"
              className="text-xs font-semibold text-[#059669] hover:underline"
            >
              View Logs
            </Link>
          </div>
          {data.recentVerifications.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              No customer QR scans recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-300/50">
              {data.recentVerifications.map((log) => (
                <div key={log.id} className="py-3.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#1A202C] truncate">
                      {log.productName}
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      <span className="font-mono-tabular">{log.verificationReference}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono-tabular">{log.serialNumber}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{formatDateTime(log.createdAt)}</span>
                    </p>
                  </div>
                  <StatusLabel status={log.result} />
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
