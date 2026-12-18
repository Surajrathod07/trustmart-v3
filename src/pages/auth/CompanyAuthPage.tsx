import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Building2, ArrowLeft, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { TrustMartLogo } from '../../components/NeumorphicUI';
import { isFirebaseClientConfigured } from '../../lib/firebase';

export const CompanyAuthPage: React.FC = () => {
  const { user, login, registerCompany, signInWithGoogle } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [companyName, setCompanyName] = useState('');
  const [companyDescription, setCompanyDescription] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (user?.role === 'COMPANY') {
      navigate('/company', { replace: true });
    }
  }, [user, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password, 'COMPANY');
        showToast('Signed in to Company Portal.', 'success');
      } else {
        await registerCompany({
          companyName,
          companyDescription,
          email,
          password,
        });
        showToast('Manufacturer account created.', 'success');
      }
      navigate('/company');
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
      await signInWithGoogle('COMPANY', companyName || undefined);
      showToast('Signed in with Google.', 'success');
      navigate('/company');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const fillDemo = () => {
    setMode('login');
    setEmail('company@trustmart.demo');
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
        <Link to="/customer/auth" className="text-xs font-semibold text-[#059669] hover:underline">
          Switch to Customer Portal
        </Link>
      </div>

      <div className="max-w-md w-full mx-auto my-8 neu-card rounded-3xl p-6 md:p-8">
        <div className="flex items-center justify-between mb-6">
          <TrustMartLogo />
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#059669]">
            <Building2 className="w-4 h-4" />
            Company Portal
          </span>
        </div>

        <h1 className="font-display text-2xl font-bold text-[#1A202C]">
          {mode === 'login' ? 'Manufacturer Sign In' : 'Register Manufacturer'}
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Manage product listings, generate cryptographic unit QR labels, and dispatch orders.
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
            <>
              <div>
                <label htmlFor="company-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Company Name
                </label>
                <input
                  id="company-name"
                  type="text"
                  required
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="e.g. Horizon BioLabs Pvt Ltd"
                  className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label htmlFor="company-desc" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Manufacturing Scope (optional)
                </label>
                <input
                  id="company-desc"
                  type="text"
                  value={companyDescription}
                  onChange={(e) => setCompanyDescription(e.target.value)}
                  placeholder="e.g. Skincare & Clinical Supplements"
                  className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>
            </>
          )}

          <div>
            <label htmlFor="company-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Company Email
            </label>
            <input
              id="company-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="ops@manufacturer.com"
              className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="company-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Password
            </label>
            <input
              id="company-password"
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
              ? 'Sign In to Company Dashboard'
              : 'Register Company Account'}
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
              Use Demo Company Credentials (company@trustmart.demo)
            </button>
          )}
        </div>

        <div className="mt-5 pt-4 border-t border-slate-300/50 flex items-start gap-2 text-[11px] text-slate-500">
          <ShieldCheck className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
          <span>
            Companies registered in this prototype are self-registered demo manufacturers; legal
            entity verification is outside prototype scope.
          </span>
        </div>
      </div>

      <p className="text-center text-xs text-slate-500">TrustMart Manufacturer Identity Portal</p>
    </div>
  );
};
