import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { NeuCard, TrustMartLogo } from '../../components/NeumorphicUI';

const GoogleIcon: React.FC = () => (
  <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.5 12.27c0-.82-.07-1.61-.21-2.37H12v4.49h6.45c-.28 1.5-1.12 2.77-2.38 3.62v3.01h3.85c2.25-2.07 3.58-5.12 3.58-8.75z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.85-3.01c-1.07.72-2.44 1.15-4.08 1.15-3.14 0-5.8-2.12-6.75-4.97H1.27v3.11A12 12 0 0012 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.25 14.26A7.21 7.21 0 014.87 12c0-.79.14-1.56.38-2.26V6.63H1.27A12 12 0 000 12c0 1.94.46 3.77 1.27 5.37l3.98-3.11z"
    />
    <path
      fill="#EA4335"
      d="M12 4.77c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 001.27 6.63l3.98 3.11c.95-2.85 3.61-4.97 6.75-4.97z"
    />
  </svg>
);

export const CustomerAuthPage: React.FC = () => {
  const { isGoogleConfigured, signInWithGoogle } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      await signInWithGoogle('CUSTOMER');
      showToast('Signed in with Google successfully.', 'success');
      navigate('/customer');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#EAECEF] flex flex-col justify-center px-4 py-10">
      <div className="max-w-md w-full mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-[#1A202C] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to TrustMart
          </Link>
          <TrustMartLogo compact />
        </div>

        <NeuCard className="p-6 md:p-8 space-y-6">
          <div className="space-y-2 text-center">
            <div className="w-12 h-12 mx-auto rounded-2xl neu-inset flex items-center justify-center text-[#059669]">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#059669]">
              Customer Verification Portal
            </p>
            <h1 className="font-display text-2xl font-bold text-[#1A202C]">
              Sign in with Google
            </h1>
            <p className="text-sm text-slate-600">
              Access your orders, confirm deliveries, and verify cryptographic QR tags and optical PUF seals.
            </p>
          </div>

          {!isGoogleConfigured && (
            <div
              role="alert"
              className="rounded-xl p-4 bg-amber-50 border border-amber-200 text-amber-900 text-xs flex gap-2.5"
            >
              <ShieldAlert className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
              <div>
                <p className="font-semibold">Google Sign-In is not configured</p>
                <p className="mt-0.5">
                  Add <code className="font-mono">VITE_FIREBASE_API_KEY</code> and{' '}
                  <code className="font-mono">VITE_FIREBASE_PROJECT_ID</code> to enable authentication.
                </p>
              </div>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl p-3.5 bg-red-50 border border-red-200 text-[#DC2626] text-sm"
            >
              {errorMsg}
            </div>
          )}

          <button
            type="button"
            disabled={busy || !isGoogleConfigured}
            onClick={handleGoogleSignIn}
            className="w-full py-3.5 px-5 rounded-xl bg-white border border-slate-200 shadow-sm hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-3 text-sm font-semibold text-[#1A202C] cursor-pointer"
          >
            <GoogleIcon />
            <span>{busy ? 'Signing in...' : 'Continue with Google'}</span>
          </button>

          <p className="text-xs text-slate-500 text-center">
            TrustMart uses verified Google accounts only. Your orders and verification reports remain strictly private to your account.
          </p>
        </NeuCard>

        <p className="text-center text-xs text-slate-500">
          Company staff or checkpoint operator?{' '}
          <Link to="/company/auth" className="font-semibold text-[#059669] hover:underline">
            Go to Company Sign-In
          </Link>
        </p>
      </div>
    </div>
  );
};
