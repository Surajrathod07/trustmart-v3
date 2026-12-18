import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Package,
  PlusCircle,
  QrCode,
  ShoppingBag,
  ShieldCheck,
  Settings,
  Compass,
  ScanLine,
  History,
  User,
  Fingerprint,
} from 'lucide-react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ToastProvider } from './contexts/ToastContext';
import { DashboardLayout, type NavItem } from './layouts/DashboardLayout';
import { LandingPage } from './pages/LandingPage';
import { CompanyAuthPage } from './pages/auth/CompanyAuthPage';
import { CustomerAuthPage } from './pages/auth/CustomerAuthPage';
import { CompanyOverview } from './pages/company/CompanyOverview';
import { ProductCatalogue } from './pages/company/ProductCatalogue';
import { RegisterUnits } from './pages/company/RegisterUnits';
import { QRManagement } from './pages/company/QRManagement';
import { CompanyOrders } from './pages/company/CompanyOrders';
import { VerificationLogs } from './pages/company/VerificationLogs';
import { CompanySettings } from './pages/company/CompanySettings';
import { CustomerOverview } from './pages/customer/CustomerOverview';
import { ExploreProducts } from './pages/customer/ExploreProducts';
import { MyOrders } from './pages/customer/MyOrders';
import { ScanVerifyPage } from './pages/customer/ScanVerifyPage';
import { VerificationHistory } from './pages/customer/VerificationHistory';
import { CustomerProfile } from './pages/customer/CustomerProfile';
import { PufEnrollmentPage } from './pages/company/PufEnrollmentPage';
import { SkeletonBlock } from './components/NeumorphicUI';

const COMPANY_NAV: NavItem[] = [
  { to: '/company', label: 'Overview', shortLabel: 'Overview', icon: <LayoutDashboard className="w-4 h-4" />, end: true, mobilePrimary: true },
  { to: '/company/products', label: 'Product Catalogue', shortLabel: 'Catalogue', icon: <Package className="w-4 h-4" />, mobilePrimary: true },
  { to: '/company/register-unit', label: 'Register Product', shortLabel: 'Register', icon: <PlusCircle className="w-4 h-4" /> },
  { to: '/company/puf-enrollment', label: 'Optical PUF Seals', shortLabel: 'PUF Seals', icon: <Fingerprint className="w-4 h-4" /> },
  { to: '/company/qr-management', label: 'QR Management', shortLabel: 'QR Labels', icon: <QrCode className="w-4 h-4" />, mobilePrimary: true },
  { to: '/company/orders', label: 'Orders', shortLabel: 'Orders', icon: <ShoppingBag className="w-4 h-4" />, mobilePrimary: true },
  { to: '/company/verifications', label: 'Verification Logs', shortLabel: 'Logs', icon: <ShieldCheck className="w-4 h-4" /> },
  { to: '/company/settings', label: 'Settings', shortLabel: 'Settings', icon: <Settings className="w-4 h-4" /> },
];

const CUSTOMER_NAV: NavItem[] = [
  { to: '/customer', label: 'Overview', shortLabel: 'Overview', icon: <LayoutDashboard className="w-4 h-4" />, end: true, mobilePrimary: true },
  { to: '/customer/explore', label: 'Explore Products', shortLabel: 'Explore', icon: <Compass className="w-4 h-4" />, mobilePrimary: true },
  { to: '/customer/orders', label: 'My Orders', shortLabel: 'Orders', icon: <ShoppingBag className="w-4 h-4" />, mobilePrimary: true },
  { to: '/customer/scan', label: 'Scan & Verify', shortLabel: 'Verify', icon: <ScanLine className="w-4 h-4" />, mobilePrimary: true },
  { to: '/customer/history', label: 'Verification History', shortLabel: 'History', icon: <History className="w-4 h-4" /> },
  { to: '/customer/profile', label: 'Profile', shortLabel: 'Profile', icon: <User className="w-4 h-4" /> },
];

const CompanyGuard: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen bg-[#EAECEF] p-8">
        <SkeletonBlock className="h-64 max-w-4xl mx-auto" />
      </div>
    );
  }
  if (!user || user.role !== 'COMPANY') {
    return <Navigate to="/company/auth" replace />;
  }
  return (
    <DashboardLayout
      portalTitle="Company Portal"
      subtitle={user.companyProfile?.companyName || user.name}
      navItems={COMPANY_NAV}
    >
      {children}
    </DashboardLayout>
  );
};

const CustomerGuard: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen bg-[#EAECEF] p-8">
        <SkeletonBlock className="h-64 max-w-4xl mx-auto" />
      </div>
    );
  }
  if (!user || user.role !== 'CUSTOMER') {
    return <Navigate to="/customer/auth" replace />;
  }
  return (
    <DashboardLayout
      portalTitle="Customer Portal"
      subtitle={user.name}
      navItems={CUSTOMER_NAV}
    >
      {children}
    </DashboardLayout>
  );
};

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/company/auth" element={<CompanyAuthPage />} />
            <Route path="/customer/auth" element={<CustomerAuthPage />} />

            <Route
              path="/company"
              element={
                <CompanyGuard>
                  <CompanyOverview />
                </CompanyGuard>
              }
            />
            <Route
              path="/company/products"
              element={
                <CompanyGuard>
                  <ProductCatalogue />
                </CompanyGuard>
              }
            />
            <Route
              path="/company/register-unit"
              element={
                <CompanyGuard>
                  <RegisterUnits />
                </CompanyGuard>
              }
            />
            <Route
              path="/company/puf-enrollment"
              element={
                <CompanyGuard>
                  <PufEnrollmentPage />
                </CompanyGuard>
              }
            />
            <Route
              path="/company/qr-management"
              element={
                <CompanyGuard>
                  <QRManagement />
                </CompanyGuard>
              }
            />
            <Route
              path="/company/orders"
              element={
                <CompanyGuard>
                  <CompanyOrders />
                </CompanyGuard>
              }
            />
            <Route
              path="/company/verifications"
              element={
                <CompanyGuard>
                  <VerificationLogs />
                </CompanyGuard>
              }
            />
            <Route
              path="/company/settings"
              element={
                <CompanyGuard>
                  <CompanySettings />
                </CompanyGuard>
              }
            />

            <Route
              path="/customer"
              element={
                <CustomerGuard>
                  <CustomerOverview />
                </CustomerGuard>
              }
            />
            <Route
              path="/customer/explore"
              element={
                <CustomerGuard>
                  <ExploreProducts />
                </CustomerGuard>
              }
            />
            <Route
              path="/customer/orders"
              element={
                <CustomerGuard>
                  <MyOrders />
                </CustomerGuard>
              }
            />
            <Route
              path="/customer/scan"
              element={
                <CustomerGuard>
                  <ScanVerifyPage />
                </CustomerGuard>
              }
            />
            <Route
              path="/customer/history"
              element={
                <CustomerGuard>
                  <VerificationHistory />
                </CustomerGuard>
              }
            />
            <Route
              path="/customer/profile"
              element={
                <CustomerGuard>
                  <CustomerProfile />
                </CustomerGuard>
              }
            />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
