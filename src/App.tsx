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
  Users,
  ArrowRightLeft,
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
import { CustodyWorkflowPage } from './pages/company/CustodyWorkflowPage';
import { AdminManagementPage } from './pages/company/AdminManagementPage';
import { AccessDeniedPage } from './pages/AccessDeniedPage';
import { SkeletonBlock } from './components/NeumorphicUI';
import { ROLE_DEFINITIONS, type V4Role } from './shared/authRoles';

interface CompanyNavItem extends NavItem {
  allowedRoles: readonly V4Role[];
}

const COMPANY_NAV_DEF: CompanyNavItem[] = [
  {
    to: '/company',
    label: 'Overview',
    shortLabel: 'Overview',
    icon: <LayoutDashboard className="w-4 h-4" />,
    end: true,
    mobilePrimary: true,
    allowedRoles: ['CP1', 'CP2', 'CP3', 'CP4', 'COMPANY_ADMIN'],
  },
  {
    to: '/company/products',
    label: 'Product Catalogue',
    shortLabel: 'Catalogue',
    icon: <Package className="w-4 h-4" />,
    mobilePrimary: true,
    allowedRoles: ['CP1', 'CP2', 'CP3', 'COMPANY_ADMIN'],
  },
  {
    to: '/company/register-unit',
    label: 'Register Product',
    shortLabel: 'Register',
    icon: <PlusCircle className="w-4 h-4" />,
    allowedRoles: ['CP1'],
  },
  {
    to: '/company/puf-enrollment',
    label: 'Optical PUF Seals',
    shortLabel: 'PUF Seals',
    icon: <Fingerprint className="w-4 h-4" />,
    allowedRoles: ['CP1'],
  },
  {
    to: '/company/qr-management',
    label: 'QR Management',
    shortLabel: 'QR Labels',
    icon: <QrCode className="w-4 h-4" />,
    mobilePrimary: true,
    allowedRoles: ['CP1', 'CP2', 'CP3'],
  },
  {
    to: '/company/orders',
    label: 'Orders',
    shortLabel: 'Orders',
    icon: <ShoppingBag className="w-4 h-4" />,
    mobilePrimary: true,
    allowedRoles: ['CP1', 'CP2', 'CP3', 'CP4', 'COMPANY_ADMIN'],
  },
  {
    to: '/company/custody',
    label: 'Custody Handover',
    shortLabel: 'Custody',
    icon: <ArrowRightLeft className="w-4 h-4" />,
    allowedRoles: ['CP1', 'CP2', 'CP3', 'CP4', 'COMPANY_ADMIN'],
  },
  {
    to: '/company/verifications',
    label: 'Verification Logs',
    shortLabel: 'Logs',
    icon: <ShieldCheck className="w-4 h-4" />,
    allowedRoles: ['CP1', 'CP2', 'CP3', 'CP4', 'COMPANY_ADMIN'],
  },
  {
    to: '/company/admin',
    label: 'Company Admin',
    shortLabel: 'Admin',
    icon: <Users className="w-4 h-4" />,
    allowedRoles: ['COMPANY_ADMIN'],
  },
  {
    to: '/company/settings',
    label: 'Settings',
    shortLabel: 'Settings',
    icon: <Settings className="w-4 h-4" />,
    allowedRoles: ['COMPANY_ADMIN'],
  },
];

const CUSTOMER_NAV: NavItem[] = [
  { to: '/customer', label: 'Overview', shortLabel: 'Overview', icon: <LayoutDashboard className="w-4 h-4" />, end: true, mobilePrimary: true },
  { to: '/customer/explore', label: 'Explore Products', shortLabel: 'Explore', icon: <Compass className="w-4 h-4" />, mobilePrimary: true },
  { to: '/customer/orders', label: 'My Orders', shortLabel: 'Orders', icon: <ShoppingBag className="w-4 h-4" />, mobilePrimary: true },
  { to: '/customer/scan', label: 'Scan & Verify', shortLabel: 'Verify', icon: <ScanLine className="w-4 h-4" />, mobilePrimary: true },
  { to: '/customer/history', label: 'Verification History', shortLabel: 'History', icon: <History className="w-4 h-4" /> },
  { to: '/customer/profile', label: 'Profile', shortLabel: 'Profile', icon: <User className="w-4 h-4" /> },
];

const CompanyGuard: React.FC<{
  allowedRoles?: readonly V4Role[];
  children: React.ReactNode;
}> = ({ allowedRoles, children }) => {
  const { user, loading, scopeEpoch } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen bg-[#EAECEF] p-8">
        <SkeletonBlock className="h-64 max-w-4xl mx-auto" />
      </div>
    );
  }
  if (!user || user.portal !== 'COMPANY' || user.isIdentityOnly || !user.activeRole || !user.companyProfile) {
    return <Navigate to="/company/auth" replace />;
  }

  const activeRole = user.activeRole;
  const filteredNav = COMPANY_NAV_DEF.filter((item) => item.allowedRoles.includes(activeRole));
  const roleBadge = ROLE_DEFINITIONS[activeRole]?.label || activeRole;
  const permitted = !allowedRoles || allowedRoles.includes(activeRole);

  return (
    <DashboardLayout
      key={`company-${scopeEpoch}-${activeRole}`}
      portalTitle="Company Portal"
      subtitle={user.companyProfile.companyName}
      roleBadge={
        user.activeFacilityCode
          ? `${roleBadge} · ${user.activeFacilityCode}`
          : roleBadge
      }
      switchRolePath="/company/auth"
      navItems={filteredNav}
    >
      {permitted ? (
        children
      ) : (
        <AccessDeniedPage
          title="Role Authorization Required"
          message={
            activeRole === 'COMPANY_ADMIN'
              ? 'Company Administrators cannot process units, enroll seals, or modify checkpoint inventory. Switch to an assigned operational checkpoint role.'
              : `Your active role (${activeRole}) does not have permission for this screen.`
          }
          backTo="/company/auth"
          backLabel="Switch Role / Checkpoint"
        />
      )}
    </DashboardLayout>
  );
};

const CustomerGuard: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading, scopeEpoch } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen bg-[#EAECEF] p-8">
        <SkeletonBlock className="h-64 max-w-4xl mx-auto" />
      </div>
    );
  }
  if (!user || user.portal !== 'CUSTOMER' || user.activeRole !== 'CUSTOMER') {
    return <Navigate to="/customer/auth" replace />;
  }
  return (
    <DashboardLayout
      key={`customer-${scopeEpoch}`}
      portalTitle="Customer Portal"
      subtitle={user.name}
      roleBadge="Verified Google Customer"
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
            <Route path="/access-denied" element={<AccessDeniedPage />} />

            <Route
              path="/company"
              element={
                <CompanyGuard allowedRoles={['CP1', 'CP2', 'CP3', 'CP4', 'COMPANY_ADMIN']}>
                  <CompanyOverview />
                </CompanyGuard>
              }
            />
            <Route
              path="/company/products"
              element={
                <CompanyGuard allowedRoles={['CP1', 'CP2', 'CP3', 'COMPANY_ADMIN']}>
                  <ProductCatalogue />
                </CompanyGuard>
              }
            />
            <Route
              path="/company/register-unit"
              element={
                <CompanyGuard allowedRoles={['CP1']}>
                  <RegisterUnits />
                </CompanyGuard>
              }
            />
            <Route
              path="/company/puf-enrollment"
              element={
                <CompanyGuard allowedRoles={['CP1']}>
                  <PufEnrollmentPage />
                </CompanyGuard>
              }
            />
            <Route
              path="/company/qr-management"
              element={
                <CompanyGuard allowedRoles={['CP1', 'CP2', 'CP3']}>
                  <QRManagement />
                </CompanyGuard>
              }
            />
            <Route
              path="/company/orders"
              element={
                <CompanyGuard allowedRoles={['CP1', 'CP2', 'CP3', 'CP4', 'COMPANY_ADMIN']}>
                  <CompanyOrders />
                </CompanyGuard>
              }
            />
            <Route
              path="/company/custody"
              element={
                <CompanyGuard allowedRoles={['CP1', 'CP2', 'CP3', 'CP4', 'COMPANY_ADMIN']}>
                  <CustodyWorkflowPage />
                </CompanyGuard>
              }
            />
            <Route
              path="/company/verifications"
              element={
                <CompanyGuard allowedRoles={['CP1', 'CP2', 'CP3', 'CP4', 'COMPANY_ADMIN']}>
                  <VerificationLogs />
                </CompanyGuard>
              }
            />
            <Route
              path="/company/admin"
              element={
                <CompanyGuard allowedRoles={['COMPANY_ADMIN']}>
                  <AdminManagementPage />
                </CompanyGuard>
              }
            />
            <Route
              path="/company/settings"
              element={
                <CompanyGuard allowedRoles={['COMPANY_ADMIN']}>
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
