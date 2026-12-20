import React, { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  PanelLeftClose,
  PanelLeftOpen,
  LogOut,
  WifiOff,
  Menu,
  X,
  ArrowLeftRight,
} from 'lucide-react';
import { TrustMartLogo } from '../components/NeumorphicUI';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { useAuth } from '../contexts/AuthContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export interface NavItem {
  to: string;
  label: string;
  shortLabel?: string;
  icon: React.ReactNode;
  end?: boolean;
  mobilePrimary?: boolean;
}

interface DashboardLayoutProps {
  portalTitle: string;
  subtitle: string;
  roleBadge?: string | null;
  switchRolePath?: string;
  navItems: NavItem[];
  children: React.ReactNode;
}

export const DashboardLayout: React.FC<DashboardLayoutProps> = ({
  portalTitle,
  subtitle,
  roleBadge,
  switchRolePath,
  navItems,
  children,
}) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const isOnline = useOnlineStatus();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  const mobileBottomItems = navItems.filter((item) => item.mobilePrimary).slice(0, 4);

  return (
    <div className="min-h-screen bg-[#EAECEF] text-[#1A202C] flex flex-col md:flex-row">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden md:flex flex-col shrink-0 border-r border-white/60 bg-[#EAECEF] transition-all duration-200 no-print ${
          collapsed ? 'w-[78px]' : 'w-[252px]'
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-slate-300/40">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="text-left focus-visible:outline-2 focus-visible:outline-[#059669] rounded-lg"
            aria-label="TrustMart Home"
          >
            <TrustMartLogo compact={collapsed} />
          </button>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="neu-btn rounded-lg p-1.5 text-slate-600 cursor-pointer"
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        {!collapsed && (
          <div className="px-4 py-3.5 border-b border-slate-300/40 space-y-1">
            <p className="text-xs font-semibold text-[#059669] tracking-wide">{portalTitle}</p>
            <p className="text-sm font-semibold text-[#1A202C] truncate">{subtitle}</p>
            {roleBadge && (
              <p className="text-[11px] font-semibold text-slate-600">{roleBadge}</p>
            )}
          </div>
        )}

        <nav aria-label={portalTitle} className="flex-1 px-3 py-4 space-y-1.5 overflow-y-auto">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              title={collapsed ? item.label : undefined}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all whitespace-nowrap ${
                  isActive
                    ? 'neu-inset text-[#059669] font-semibold'
                    : 'text-slate-700 hover:bg-[#F2F4F7]/70 hover:text-[#1A202C]'
                }`
              }
            >
              <span className="shrink-0">{item.icon}</span>
              {!collapsed && <span className="truncate">{item.label}</span>}
            </NavLink>
          ))}
        </nav>

        <div className="p-3 border-t border-slate-300/40 space-y-2.5">
          {!collapsed && (
            <div className="px-2 py-1">
              <p className="text-xs font-medium text-[#1A202C] truncate">{user?.name}</p>
              <p className="text-xs text-slate-500 truncate">{user?.email}</p>
            </div>
          )}
          {switchRolePath && (
            <button
              type="button"
              onClick={() => navigate(switchRolePath)}
              className={`w-full neu-btn rounded-xl py-2 px-3 text-xs font-semibold text-slate-700 hover:text-[#059669] flex items-center ${
                collapsed ? 'justify-center' : 'gap-2.5'
              } cursor-pointer`}
              aria-label="Switch checkpoint or role"
            >
              <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
              {!collapsed && <span>Switch Role</span>}
            </button>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className={`w-full neu-btn rounded-xl py-2.5 px-3 text-sm font-medium text-slate-700 hover:text-[#DC2626] flex items-center ${
              collapsed ? 'justify-center' : 'gap-2.5'
            } cursor-pointer`}
            aria-label="Sign out"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!collapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Compact Header (<= 52px) */}
      <header className="md:hidden sticky top-0 z-30 h-[52px] px-4 bg-[#EAECEF]/95 backdrop-blur-md border-b border-slate-300/50 flex items-center justify-between no-print">
        <button
          type="button"
          onClick={() => setMobileMenuOpen((v) => !v)}
          aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          className="neu-btn rounded-lg p-2 text-slate-700"
        >
          {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
        </button>

        <div className="flex items-center gap-2 min-w-0">
          <span className="font-display font-bold text-sm text-[#1A202C] truncate">
            {subtitle}
          </span>
        </div>

        <PWAInstallButton compact />
      </header>

      {/* Mobile Slide-down Menu Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden fixed inset-x-0 top-[52px] z-40 bg-[#EAECEF] border-b border-slate-300/60 shadow-lg p-4 space-y-2 no-print">
          <div className="pb-2 border-b border-slate-300/40 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-[#059669]">{portalTitle}</p>
              <p className="text-xs text-slate-600">{user?.email}</p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="neu-btn rounded-lg px-3 py-1.5 text-xs font-semibold text-[#DC2626] inline-flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
          <nav className="grid grid-cols-2 gap-2 pt-1">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMobileMenuOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-medium ${
                    isActive ? 'neu-inset text-[#059669] font-semibold' : 'neu-card-sm text-slate-700'
                  }`
                }
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </NavLink>
            ))}
          </nav>
        </div>
      )}

      {/* Main Content Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Desktop Top Utility Strip */}
        <div className="hidden md:flex h-16 px-8 items-center justify-between border-b border-slate-300/40 no-print">
          <div className="flex items-center gap-2 text-sm text-slate-600">
            <span className="font-semibold text-[#1A202C]">{portalTitle}</span>
            <span aria-hidden="true">·</span>
            <span>Cryptographic Product Authentication</span>
          </div>
          <div className="flex items-center gap-3">
            <PWAInstallButton />
          </div>
        </div>

        {!isOnline && (
          <div
            role="alert"
            className="mx-4 md:mx-8 mt-4 neu-card-sm rounded-xl px-4 py-2.5 flex items-center gap-2.5 text-xs font-medium text-amber-800 bg-amber-50/70 no-print"
          >
            <WifiOff className="w-4 h-4 shrink-0 text-amber-600" />
            <span>
              You are offline. Application shell is available, but cryptographic verification requires a live backend connection.
            </span>
          </div>
        )}

        <main className="flex-1 p-4 md:p-8 pb-24 md:pb-10 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation (<= 56px) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 h-[56px] bg-[#EAECEF]/95 backdrop-blur-md border-t border-slate-300/60 grid grid-cols-4 px-1 no-print"
      >
        {mobileBottomItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                isActive ? 'text-[#059669] font-semibold' : 'text-slate-600'
              }`
            }
          >
            {item.icon}
            <span className="truncate max-w-[76px]">{item.shortLabel || item.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
};
