import React from 'react';
import { UserCheck, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { PWAInstallButton } from '../../components/PWAInstallButton';

export const CustomerProfile: React.FC = () => {
  const { user, logout } = useAuth();

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="font-display text-2xl md:text-3xl font-bold text-[#1A202C]">Profile</h1>
        <p className="text-sm text-slate-600 mt-1">
          Customer account details and mobile PWA configuration.
        </p>
      </div>

      <div className="neu-card rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl neu-inset flex items-center justify-center text-[#059669]">
            <UserCheck className="w-6 h-6" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-[#1A202C]">{user?.name}</h2>
            <p className="text-xs text-slate-600">{user?.email}</p>
          </div>
        </div>

        <dl className="grid sm:grid-cols-2 gap-3 text-xs pt-2">
          <div className="neu-inset rounded-xl p-3.5">
            <dt className="text-slate-500">Account Role</dt>
            <dd className="font-semibold text-[#1A202C] mt-0.5">Customer</dd>
          </div>
          <div className="neu-inset rounded-xl p-3.5">
            <dt className="text-slate-500">Verification Scope</dt>
            <dd className="font-semibold text-[#059669] mt-0.5">Order-Bound SHA-256</dd>
          </div>
        </dl>

        <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
          <PWAInstallButton />
          <button
            type="button"
            onClick={() => void logout()}
            className="neu-btn rounded-xl px-4 py-2 text-xs font-semibold text-[#DC2626] cursor-pointer"
          >
            Sign Out
          </button>
        </div>
      </div>

      <div className="neu-inset rounded-2xl p-5 flex items-start gap-3 text-xs text-slate-600">
        <ShieldCheck className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          Your browser session is protected by an HTTP-only cookie. Cryptographic verification
          requires a live backend connection and never runs offline.
        </p>
      </div>
    </div>
  );
};
