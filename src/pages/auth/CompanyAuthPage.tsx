import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Factory,
  KeyRound,
  Lock,
  LogOut,
  PackageCheck,
  ShieldAlert,
  ShieldCheck,
  Truck,
  Warehouse,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import {
  NeuButton,
  NeuCard,
  NeuInput,
  NeuTextarea,
  TrustMartLogo,
} from '../../components/NeumorphicUI';
import {
  CHECKPOINT_ROLES,
  ROLE_DEFINITIONS,
  type CheckpointRole,
} from '../../shared/authRoles';

const CHECKPOINT_ICONS: Record<CheckpointRole, React.ReactNode> = {
  CP1: <Factory className="w-5 h-5" />,
  CP2: <Warehouse className="w-5 h-5" />,
  CP3: <Truck className="w-5 h-5" />,
  CP4: <PackageCheck className="w-5 h-5" />,
};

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

export const CompanyAuthPage: React.FC = () => {
  const {
    user,
    scopes,
    pendingApplications,
    isGoogleConfigured,
    signInWithGoogle,
    activateScope,
    acceptInvitation,
    submitCompanyApplication,
    logout,
  } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [selectedCheckpoint, setSelectedCheckpoint] = useState<CheckpointRole>('CP1');
  const [selectedMembershipId, setSelectedMembershipId] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Onboarding sub-panels
  const [activePanel, setActivePanel] = useState<'none' | 'invite' | 'apply'>('none');
  const [inviteToken, setInviteToken] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [companyDescription, setCompanyDescription] = useState('');

  const isCompanyAuthenticated = Boolean(user && user.portal === 'COMPANY');

  const checkpointScopes = useMemo(
    () => scopes.filter((s) => s.role === selectedCheckpoint),
    [scopes, selectedCheckpoint]
  );

  const adminScopes = useMemo(
    () => scopes.filter((s) => s.role === 'COMPANY_ADMIN'),
    [scopes]
  );

  const unlockedCheckpoints = useMemo(
    () => new Set(scopes.map((s) => s.role)),
    [scopes]
  );

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      const result = await signInWithGoogle('COMPANY', selectedCheckpoint);
      const matching = result.scopes.find((s) => s.role === selectedCheckpoint);
      if (matching) {
        setSelectedMembershipId(matching.membershipId);
      } else if (result.scopes.length > 0) {
        const firstCp = result.scopes.find((s) => s.role !== 'COMPANY_ADMIN');
        if (firstCp) {
          setSelectedCheckpoint(firstCp.role as CheckpointRole);
          setSelectedMembershipId(firstCp.membershipId);
        }
      }
      showToast('Google identity verified. Please confirm your authorized role.', 'success');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmScope = async (membershipId: string, targetRole: string) => {
    setErrorMsg(null);
    setBusy(true);
    try {
      await activateScope({ portal: 'COMPANY', membershipId });
      showToast('Role session activated.', 'success');
      if (targetRole === 'COMPANY_ADMIN') {
        navigate('/company/admin');
      } else {
        navigate('/company');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to activate role.');
    } finally {
      setBusy(false);
    }
  };

  const handleAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setBusy(true);
    try {
      const result = await acceptInvitation(inviteToken);
      setInviteToken('');
      setActivePanel('none');
      showToast(result.message, 'success');
      setSelectedMembershipId(result.membershipId);
      if (result.role !== 'COMPANY_ADMIN') {
        setSelectedCheckpoint(result.role as CheckpointRole);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invitation acceptance failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setBusy(true);
    try {
      const result = await submitCompanyApplication({
        companyName,
        companyDescription,
        requestedCheckpoint: selectedCheckpoint,
      });
      setCompanyName('');
      setCompanyDescription('');
      setActivePanel('none');
      showToast(result.message, 'success');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not submit application.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#EAECEF] flex flex-col justify-center px-4 py-10">
      <div className="max-w-2xl w-full mx-auto space-y-6">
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
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#059669]">
              Company Operations Portal
            </p>
            <h1 className="font-display text-2xl md:text-3xl font-bold text-[#1A202C]">
              Which checkpoint are you working at?
            </h1>
            <p className="text-sm text-slate-600">
              Select your operational checkpoint below. Access is granted exclusively after Google Sign-In and explicit confirmation of an approved company membership.
            </p>
          </div>

          {!isGoogleConfigured && (
            <div
              role="alert"
              className="rounded-xl p-4 bg-amber-50 border border-amber-200 text-amber-900 text-sm flex gap-3"
            >
              <ShieldAlert className="w-5 h-5 shrink-0 text-amber-600 mt-0.5" />
              <div>
                <p className="font-semibold">Google Sign-In configuration missing</p>
                <p className="text-xs mt-0.5">
                  Configure <code className="font-mono">VITE_FIREBASE_API_KEY</code>,{' '}
                  <code className="font-mono">VITE_FIREBASE_PROJECT_ID</code>, and server-side Firebase Admin credentials to enable staff authentication.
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

          {/* 4 Labelled Operational Checkpoint Buttons (never a 5th admin button here) */}
          <div className="grid sm:grid-cols-2 gap-3" role="radiogroup" aria-label="Select checkpoint">
            {CHECKPOINT_ROLES.map((cp) => {
              const def = ROLE_DEFINITIONS[cp];
              const isSelected = selectedCheckpoint === cp;
              const isLocked = isCompanyAuthenticated && !unlockedCheckpoints.has(cp);

              return (
                <button
                  key={cp}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  disabled={isLocked}
                  onClick={() => {
                    setSelectedCheckpoint(cp);
                    const first = scopes.find((s) => s.role === cp);
                    setSelectedMembershipId(first?.membershipId || '');
                  }}
                  className={`text-left p-4 rounded-2xl transition-all border ${
                    isLocked
                      ? 'opacity-55 cursor-not-allowed bg-slate-200/60 border-slate-300/70'
                      : isSelected
                      ? 'neu-inset border-[#059669]/50 cursor-pointer'
                      : 'neu-card-sm border-white/60 hover:bg-[#F2F4F7] cursor-pointer'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`p-2 rounded-xl ${
                          isLocked
                            ? 'bg-slate-300/60 text-slate-500'
                            : isSelected
                            ? 'bg-[#059669] text-white'
                            : 'bg-white/80 text-[#1A202C]'
                        }`}
                      >
                        {CHECKPOINT_ICONS[cp]}
                      </span>
                      <div>
                        <p className="text-xs font-bold text-[#059669]">{def.code}</p>
                        <p className="text-sm font-bold text-[#1A202C]">{def.shortTitle}</p>
                      </div>
                    </div>
                    {isLocked ? (
                      <Lock className="w-4 h-4 text-slate-500 shrink-0 mt-1" />
                    ) : isSelected ? (
                      <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0 mt-1" />
                    ) : null}
                  </div>
                  <p className="text-xs text-slate-600 mt-2.5 leading-relaxed">{def.description}</p>
                </button>
              );
            })}
          </div>

          {/* Pre-Sign-In State */}
          {!isCompanyAuthenticated && (
            <div className="space-y-4 pt-2">
              <button
                type="button"
                disabled={busy || !isGoogleConfigured}
                onClick={handleGoogleSignIn}
                className="w-full py-3.5 px-5 rounded-xl bg-white border border-slate-200 shadow-sm hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-3 text-sm font-semibold text-[#1A202C] cursor-pointer"
              >
                <GoogleIcon />
                <span>
                  {busy
                    ? 'Verifying Google identity...'
                    : `Continue with Google (${selectedCheckpoint})`}
                </span>
              </button>

              <p className="text-xs text-slate-500 text-center">
                Legacy password sign-in, public staff registration, and demo login accounts are disabled.
              </p>
            </div>
          )}

          {/* Post-Sign-In Explicit Role Confirmation (even if user has only 1 grant) */}
          {isCompanyAuthenticated && user && (
            <div className="space-y-5 pt-2 border-t border-slate-300/50">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-slate-500">Signed in with Google as</p>
                  <p className="text-sm font-semibold text-[#1A202C]">{user.email}</p>
                </div>
                <button
                  type="button"
                  onClick={() => logout()}
                  className="neu-btn rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-700 hover:text-[#DC2626] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              </div>

              {checkpointScopes.length > 0 ? (
                <div className="space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Confirm authorized assignment ({selectedCheckpoint})
                  </p>
                  {checkpointScopes.map((scope) => {
                    const checked =
                      selectedMembershipId === scope.membershipId ||
                      (!selectedMembershipId && checkpointScopes.length === 1);
                    return (
                      <div
                        key={scope.membershipId}
                        onClick={() => setSelectedMembershipId(scope.membershipId)}
                        className={`p-3.5 rounded-xl border transition-all cursor-pointer ${
                          checked ? 'neu-inset border-[#059669]/50' : 'neu-card-sm border-white/60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="text-sm font-bold text-[#1A202C]">{scope.companyName}</p>
                            <p className="text-xs text-slate-600">
                              {ROLE_DEFINITIONS[scope.role].label}
                              {scope.facilityName ? ` · ${scope.facilityName} (${scope.facilityCode})` : ' · All assigned company facilities'}
                            </p>
                          </div>
                          <ShieldCheck className="w-4 h-4 text-[#059669] shrink-0" />
                        </div>
                      </div>
                    );
                  })}

                  <NeuButton
                    type="button"
                    variant="primary"
                    className="w-full"
                    disabled={busy}
                    onClick={() => {
                      const chosen =
                        checkpointScopes.find((s) => s.membershipId === selectedMembershipId) ||
                        checkpointScopes[0];
                      if (chosen) {
                        void handleConfirmScope(chosen.membershipId, chosen.role);
                      }
                    }}
                  >
                    {busy ? 'Activating session...' : `Confirm & Enter ${selectedCheckpoint} Workspace`}
                  </NeuButton>
                </div>
              ) : (
                <div className="rounded-xl p-4 bg-slate-100 border border-slate-200 text-sm text-slate-700 space-y-1">
                  <p className="font-semibold text-[#1A202C]">No active {selectedCheckpoint} grant found</p>
                  <p className="text-xs text-slate-600">
                    Your Google identity is verified, but you do not hold an approved assignment for this checkpoint yet. Accept an invitation token below or submit a company access request.
                  </p>
                </div>
              )}

              {/* Onboarding Actions */}
              <div className="flex flex-wrap gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setActivePanel(activePanel === 'invite' ? 'none' : 'invite')}
                  className="neu-btn rounded-xl px-3.5 py-2 text-xs font-semibold text-[#1A202C] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5 text-[#059669]" />
                  Accept Invitation Token
                </button>
                <button
                  type="button"
                  onClick={() => setActivePanel(activePanel === 'apply' ? 'none' : 'apply')}
                  className="neu-btn rounded-xl px-3.5 py-2 text-xs font-semibold text-[#1A202C] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Building2 className="w-3.5 h-3.5 text-[#059669]" />
                  Request Company Access
                </button>
              </div>

              {activePanel === 'invite' && (
                <form onSubmit={handleAcceptInvite} className="neu-inset rounded-2xl p-4 space-y-3">
                  <p className="text-xs font-semibold text-[#1A202C]">
                    Enter your one-time invitation token
                  </p>
                  <p className="text-xs text-slate-600">
                    Tokens are verified against your exact Google email address and consumed once.
                  </p>
                  <NeuInput
                    type="password"
                    autoComplete="off"
                    placeholder="Paste invitation token"
                    value={inviteToken}
                    onChange={(e) => setInviteToken(e.target.value)}
                    required
                  />
                  <div className="flex gap-2">
                    <NeuButton type="submit" variant="primary" disabled={busy || !inviteToken.trim()}>
                      {busy ? 'Verifying...' : 'Verify & Accept'}
                    </NeuButton>
                    <NeuButton type="button" onClick={() => setActivePanel('none')}>
                      Cancel
                    </NeuButton>
                  </div>
                </form>
              )}

              {activePanel === 'apply' && (
                <form onSubmit={handleSubmitApplication} className="neu-inset rounded-2xl p-4 space-y-3">
                  <p className="text-xs font-semibold text-[#1A202C]">
                    Submit a pending company access request ({selectedCheckpoint})
                  </p>
                  <p className="text-xs text-slate-600">
                    Applications remain pending until reviewed by an authorized operator. Submitting never grants administrator access.
                  </p>
                  <NeuInput
                    placeholder="Company name"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    required
                  />
                  <NeuTextarea
                    rows={2}
                    placeholder="Facility or role justification (optional)"
                    value={companyDescription}
                    onChange={(e) => setCompanyDescription(e.target.value)}
                  />
                  <div className="flex gap-2">
                    <NeuButton type="submit" variant="primary" disabled={busy || companyName.trim().length < 2}>
                      {busy ? 'Submitting...' : 'Submit Pending Request'}
                    </NeuButton>
                    <NeuButton type="button" onClick={() => setActivePanel('none')}>
                      Cancel
                    </NeuButton>
                  </div>
                </form>
              )}

              {pendingApplications.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Your Company Requests
                  </p>
                  {pendingApplications.slice(0, 3).map((app) => (
                    <div
                      key={app.id}
                      className="rounded-xl p-3 bg-white/70 border border-slate-200 flex items-center justify-between text-xs"
                    >
                      <div>
                        <p className="font-semibold text-[#1A202C]">{app.companyName}</p>
                        <p className="text-slate-500">Requested: {app.requestedCheckpoint}</p>
                      </div>
                      <span className="font-semibold text-amber-700">{app.status}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Restricted Company Administration Link (NOT a 5th checkpoint) */}
              {adminScopes.length > 0 && (
                <div className="pt-3 border-t border-slate-300/50 space-y-2">
                  <p className="text-xs font-semibold text-slate-600">
                    Restricted Company Administration
                  </p>
                  <div className="space-y-2">
                    {adminScopes.map((scope) => (
                      <button
                        key={scope.membershipId}
                        type="button"
                        disabled={busy}
                        onClick={() => void handleConfirmScope(scope.membershipId, 'COMPANY_ADMIN')}
                        className="w-full text-left px-4 py-2.5 rounded-xl neu-btn flex items-center justify-between text-xs font-semibold text-[#1A202C] hover:text-[#059669] cursor-pointer"
                      >
                        <span>Open Company Admin — {scope.companyName}</span>
                        <ShieldCheck className="w-4 h-4 text-[#059669]" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </NeuCard>

        <p className="text-center text-xs text-slate-500">
          Are you a customer verifying a purchase?{' '}
          <Link to="/customer/auth" className="font-semibold text-[#059669] hover:underline">
            Go to Customer Sign-In
          </Link>
        </p>
      </div>
    </div>
  );
};
