import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { UserCheck, ArrowLeft, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { TrustMartLogo } from '../../components/NeumorphicUI';
import { isFirebaseClientConfigured } from '../../lib/firebase';

export const CustomerAuthPage: React.FC = () => {
  const { user, login, registerCustomer, signInWithGoogle } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (user?.role === 'CUSTOMER') {
      navigate('/customer', { replace: true });
    }
  }, [user, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password, 'CUSTOMER');
        showToast('Signed in to Customer Portal.', 'success');
      } else {
        await registerCustomer({ name, email, password });
        showToast('Customer account created.', 'success');
      }
      navigate('/customer');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleAuth = async () => {
    setError('');
    setSubmitting(true);
    try {
      await signInWithGoogle('CUSTOMER');
      showToast('Signed in with Google.', 'success');
      navigate('/customer');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const fillDemo = () => {
    setMode('login');
    setEmail('customer@trustmart.demo');
    setPassword('TrustMart@123');
    setError('');
  };

  return (
    <div className="min-h-screen bg-[#EAECEF] flex flex-col justify-between p-4 md:p-8">
      <div className="max-w-5xl w-full mx-auto flex items-center justify-between">
        <Link
          to="/"
          className="neu-btn rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-700 inline-flex items-center gap-2"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to TrustMart</span>
        </Link>
        <Link to="/company/auth" className="text-xs font-semibold text-[#059669] hover:underline">
          Switch to Company Portal
        </Link>
      </div>

      <div className="max-w-md w-full mx-auto my-8 neu-card rounded-3xl p-6 md:p-8">
        <div className="flex items-center justify-between mb-6">
          <TrustMartLogo />
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#059669]">
            <UserCheck className="w-4 h-4" />
            Customer Portal
          </span>
        </div>

        <h1 className="font-display text-2xl font-bold text-[#1A202C]">
          {mode === 'login' ? 'Customer Sign In' : 'Create Customer Account'}
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Order registered products, confirm delivery, and scan QR seals to verify authenticity.
        </p>

        <div className="mt-6 grid grid-cols-2 gap-1.5 p-1.5 neu-inset rounded-xl">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
            }}
            className={`py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              mode === 'login' ? 'neu-card-sm text-[#1A202C]' : 'text-slate-600'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError('');
            }}
            className={`py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              mode === 'register' ? 'neu-card-sm text-[#1A202C]' : 'text-slate-600'
            }`}
          >
            Create Account
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-medium text-[#DC2626]"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {mode === 'register' && (
            <div>
              <label htmlFor="customer-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Full Name
              </label>
              <input
                id="customer-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Priya Nair"
                className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm"
              />
            </div>
          )}

          <div>
            <label htmlFor="customer-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Email Address
            </label>
            <input
              id="customer-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="customer-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Password
            </label>
            <input
              id="customer-password"
              type="password"
              required
              minLength={8}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 8 characters"
              className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full neu-btn-primary rounded-xl py-3 text-sm font-semibold disabled:opacity-60 cursor-pointer"
          >
            {submitting
              ? 'Authenticating...'
              : mode === 'login'
              ? 'Sign In to Customer Dashboard'
              : 'Create Customer Account'}
          </button>
        </form>

        <div className="mt-4 space-y-2.5">
          {isFirebaseClientConfigured && (
            <button
              type="button"
              onClick={handleGoogleAuth}
              disabled={submitting}
              className="w-full neu-btn rounded-xl py-2.5 text-xs font-semibold text-[#1A202C] cursor-pointer"
            >
              Continue with Google
            </button>
          )}

          {(import.meta.env.DEV || import.meta.env.VITE_ENABLE_DEMO_AUTH === 'true') && (
            <button
              type="button"
              onClick={fillDemo}
              className="w-full text-center text-xs font-medium text-[#059669] hover:underline py-1 cursor-pointer"
            >
              Use Demo Customer Credentials (customer@trustmart.demo)
            </button>
          )}
        </div>

        <div className="mt-5 pt-4 border-t border-slate-300/50 flex items-start gap-2 text-[11px] text-slate-500">
          <ShieldCheck className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
          <span>
            Verification hashes are bound automatically to your orders; raw cryptographic tokens are
            never revealed before physical delivery.
          </span>
        </div>
      </div>

      <p className="text-center text-xs text-slate-500">TrustMart Customer Verification Portal</p>
    </div>
  );
};
