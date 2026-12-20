import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  ClipboardCopy,
  KeyRound,
  ShieldCheck,
  Users,
  History,
  CheckCircle2,
  XCircle,
  PauseCircle,
  PlayCircle,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { NeuButton, NeuCard, NeuInput, SkeletonBlock } from '../../components/NeumorphicUI';
import type { V4Role } from '../../shared/authRoles';

interface Facility {
  id: string;
  code: string;
  name: string;
  checkpointType: V4Role;
  address: string;
  status: string;
}

interface InvitationRow {
  id: string;
  invitedEmail: string;
  role: V4Role;
  facilityId: string | null;
  facilityName: string | null;
  status: string;
  expiresAt: string;
  createdAt: string;
}

interface MembershipRow {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  userStatus: string;
  role: V4Role;
  facilityId: string | null;
  facilityName: string | null;
  status: string;
  version: number;
}

interface ApplicationRow {
  id: string;
  applicantName: string;
  applicantEmail: string;
  companyName: string;
  companyDescription: string;
  requestedCheckpoint: V4Role;
  status: string;
  createdAt: string;
}

interface AuditRow {
  id: string;
  action: string;
  outcome: string;
  role: V4Role | null;
  createdAt: string;
  metadataJson: string;
}

type AdminTab = 'memberships' | 'invitations' | 'facilities' | 'applications' | 'audit';

export const AdminManagementPage: React.FC = () => {
  const { scopeEpoch, user } = useAuth();
  const { showToast } = useToast();
  const [tab, setTab] = useState<AdminTab>('memberships');
  const [loading, setLoading] = useState(true);
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [invitations, setInvitations] = useState<InvitationRow[]>([]);
  const [memberships, setMemberships] = useState<MembershipRow[]>([]);
  const [applications, setApplications] = useState<ApplicationRow[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditRow[]>([]);

  // Invite form state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'CP1' | 'CP2' | 'CP3' | 'CP4' | 'COMPANY_ADMIN'>('CP1');
  const [inviteFacilityId, setInviteFacilityId] = useState('');
  const [inviteHours, setInviteHours] = useState(48);
  const [oneTimeToken, setOneTimeToken] = useState<string | null>(null);

  // Facility form state
  const [facCode, setFacCode] = useState('');
  const [facName, setFacName] = useState('');
  const [facType, setFacType] = useState<'CP1' | 'CP2' | 'CP3' | 'CP4'>('CP1');
  const [facAddress, setFacAddress] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [facRes, invRes, memRes, appRes, audRes] = await Promise.all([
        apiRequest<{ facilities: Facility[] }>('/api/admin/facilities'),
        apiRequest<{ invitations: InvitationRow[] }>('/api/admin/invitations'),
        apiRequest<{ memberships: MembershipRow[] }>('/api/admin/memberships'),
        apiRequest<{ applications: ApplicationRow[] }>('/api/admin/applications'),
        apiRequest<{ events: AuditRow[] }>('/api/admin/audit-events'),
      ]);
      setFacilities(facRes.facilities);
      setInvitations(invRes.invitations);
      setMemberships(memRes.memberships);
      setApplications(appRes.applications);
      setAuditEvents(audRes.events);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load admin records.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, scopeEpoch]);

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{
        oneTimeToken: string;
        notice: string;
      }>('/api/admin/invitations', {
        method: 'POST',
        body: JSON.stringify({
          invitedEmail: inviteEmail,
          role: inviteRole,
          facilityId: inviteFacilityId || null,
          expiresInHours: inviteHours,
        }),
      });
      setOneTimeToken(res.oneTimeToken);
      setInviteEmail('');
      showToast('One-time invitation token created. Copy it now.', 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not create invitation.', 'error');
    }
  };

  const handleRevokeInvite = async (id: string) => {
    try {
      await apiRequest(`/api/admin/invitations/${id}/revoke`, { method: 'POST' });
      showToast('Invitation revoked.', 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not revoke invitation.', 'error');
    }
  };

  const handleCreateFacility = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/facilities', {
        method: 'POST',
        body: JSON.stringify({
          code: facCode,
          name: facName,
          checkpointType: facType,
          address: facAddress,
        }),
      });
      setFacCode('');
      setFacName('');
      setFacAddress('');
      showToast('Facility created.', 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not create facility.', 'error');
    }
  };

  const handleSuspendMembership = async (id: string) => {
    try {
      await apiRequest(`/api/admin/memberships/${id}/suspend`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Suspended by company administrator' }),
      });
      showToast('Membership suspended and active sessions revoked.', 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not suspend membership.', 'error');
    }
  };

  const handleReactivateMembership = async (id: string) => {
    try {
      await apiRequest(`/api/admin/memberships/${id}/reactivate`, { method: 'POST' });
      showToast('Membership reactivated.', 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not reactivate membership.', 'error');
    }
  };

  const handleReviewApplication = async (id: string, decision: 'APPROVE' | 'REJECT') => {
    try {
      await apiRequest(`/api/admin/applications/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      showToast(`Application ${decision.toLowerCase()}d.`, 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not review application.', 'error');
    }
  };

  const copyToken = async () => {
    if (!oneTimeToken) return;
    await navigator.clipboard.writeText(oneTimeToken);
    showToast('Invitation token copied to clipboard.', 'success');
  };

  const tabs: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
    { id: 'memberships', label: 'Memberships', icon: <Users className="w-4 h-4" /> },
    { id: 'invitations', label: 'Invitations', icon: <KeyRound className="w-4 h-4" /> },
    { id: 'facilities', label: 'Facilities', icon: <Building2 className="w-4 h-4" /> },
    { id: 'applications', label: 'Requests', icon: <ShieldCheck className="w-4 h-4" /> },
    { id: 'audit', label: 'Audit Log', icon: <History className="w-4 h-4" /> },
  ];

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-wider text-[#059669]">
          Restricted Management Workspace
        </p>
        <h1 className="font-display text-2xl md:text-3xl font-bold text-[#1A202C]">
          Company Administration
        </h1>
        <p className="text-sm text-slate-600">
          Manage authority, facility scope, invitations, and audit history for{' '}
          <span className="font-semibold text-[#1A202C]">{user?.companyProfile?.companyName}</span>.
          Admin accounts cannot process units or mark optical seals as passed.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-all cursor-pointer ${
              tab === item.id ? 'neu-inset text-[#059669]' : 'neu-btn text-slate-700'
            }`}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </div>

      {loading ? (
        <SkeletonBlock className="h-64" />
      ) : (
        <>
          {tab === 'memberships' && (
            <NeuCard className="p-5 overflow-x-auto">
              <h2 className="text-base font-bold text-[#1A202C] mb-4">Company Role Assignments</h2>
              <table className="w-full text-left text-xs min-w-[640px]">
                <thead>
                  <tr className="border-b border-slate-300/60 text-slate-500">
                    <th className="py-2 pr-3">Staff Member</th>
                    <th className="py-2 pr-3">Role</th>
                    <th className="py-2 pr-3">Facility</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Version</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70">
                  {memberships.map((m) => (
                    <tr key={m.id}>
                      <td className="py-3 pr-3">
                        <p className="font-semibold text-[#1A202C]">{m.userName}</p>
                        <p className="text-slate-500">{m.userEmail}</p>
                      </td>
                      <td className="py-3 pr-3 font-semibold text-[#059669]">{m.role}</td>
                      <td className="py-3 pr-3 text-slate-600">{m.facilityName || 'All company'}</td>
                      <td className="py-3 pr-3 font-semibold">{m.status}</td>
                      <td className="py-3 pr-3 font-mono text-slate-500">v{m.version}</td>
                      <td className="py-3 text-right">
                        {m.status === 'ACTIVE' ? (
                          <button
                            type="button"
                            onClick={() => void handleSuspendMembership(m.id)}
                            className="neu-btn rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#DC2626] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <PauseCircle className="w-3.5 h-3.5" />
                            Suspend
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleReactivateMembership(m.id)}
                            className="neu-btn rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#059669] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <PlayCircle className="w-3.5 h-3.5" />
                            Reactivate
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {memberships.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-500">
                        No memberships recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </NeuCard>
          )}

          {tab === 'invitations' && (
            <div className="space-y-5">
              <NeuCard className="p-5 space-y-4">
                <h2 className="text-base font-bold text-[#1A202C]">Create One-Time Invitation</h2>
                <p className="text-xs text-slate-600">
                  Generates a single-use, expiring token stored only as a SHA-256 digest. Invitations are not emailed automatically — copy and deliver securely.
                </p>
                <form onSubmit={handleCreateInvite} className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <NeuInput
                    type="email"
                    placeholder="staff@company.com"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    required
                  />
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as typeof inviteRole)}
                    className="neu-input rounded-xl px-3 py-2.5 text-sm text-[#1A202C]"
                  >
                    <option value="CP1">CP1 — Manufacturer</option>
                    <option value="CP2">CP2 — Inventory</option>
                    <option value="CP3">CP3 — Dispatch</option>
                    <option value="CP4">CP4 — Delivery</option>
                    <option value="COMPANY_ADMIN">Company Administrator</option>
                  </select>
                  <select
                    value={inviteFacilityId}
                    onChange={(e) => setInviteFacilityId(e.target.value)}
                    className="neu-input rounded-xl px-3 py-2.5 text-sm text-[#1A202C]"
                  >
                    <option value="">All company facilities</option>
                    {facilities.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} ({f.code})
                      </option>
                    ))}
                  </select>
                  <NeuInput
                    type="number"
                    min={1}
                    max={168}
                    value={inviteHours}
                    onChange={(e) => setInviteHours(Number(e.target.value))}
                    placeholder="Expiry hours"
                  />
                  <div className="sm:col-span-2 lg:col-span-4">
                    <NeuButton type="submit" variant="primary">
                      Generate Copy-Once Token
                    </NeuButton>
                  </div>
                </form>

                {oneTimeToken && (
                  <div className="rounded-xl p-4 bg-emerald-50 border border-emerald-200 space-y-2">
                    <p className="text-xs font-bold text-emerald-900">
                      One-time invitation token (shown once — copy now)
                    </p>
                    <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                      <code className="flex-1 p-2.5 rounded-lg bg-white border border-emerald-200 text-xs font-mono break-all">
                        {oneTimeToken}
                      </code>
                      <NeuButton type="button" onClick={() => void copyToken()} className="inline-flex items-center gap-1.5">
                        <ClipboardCopy className="w-4 h-4" />
                        Copy
                      </NeuButton>
                      <NeuButton type="button" onClick={() => setOneTimeToken(null)}>
                        Hide
                      </NeuButton>
                    </div>
                  </div>
                )}
              </NeuCard>

              <NeuCard className="p-5 overflow-x-auto">
                <h2 className="text-base font-bold text-[#1A202C] mb-4">Issued Invitations</h2>
                <table className="w-full text-left text-xs min-w-[600px]">
                  <thead>
                    <tr className="border-b border-slate-300/60 text-slate-500">
                      <th className="py-2 pr-3">Exact Email</th>
                      <th className="py-2 pr-3">Role</th>
                      <th className="py-2 pr-3">Facility</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3">Expires</th>
                      <th className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70">
                    {invitations.map((inv) => (
                      <tr key={inv.id}>
                        <td className="py-2.5 pr-3 font-medium text-[#1A202C]">{inv.invitedEmail}</td>
                        <td className="py-2.5 pr-3 font-semibold text-[#059669]">{inv.role}</td>
                        <td className="py-2.5 pr-3 text-slate-600">{inv.facilityName || 'All'}</td>
                        <td className="py-2.5 pr-3 font-semibold">{inv.status}</td>
                        <td className="py-2.5 pr-3 text-slate-500">
                          {new Date(inv.expiresAt).toLocaleString()}
                        </td>
                        <td className="py-2.5 text-right">
                          {inv.status === 'PENDING' && (
                            <button
                              type="button"
                              onClick={() => void handleRevokeInvite(inv.id)}
                              className="text-xs font-semibold text-[#DC2626] hover:underline cursor-pointer"
                            >
                              Revoke
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </NeuCard>
            </div>
          )}

          {tab === 'facilities' && (
            <div className="space-y-5">
              <NeuCard className="p-5 space-y-4">
                <h2 className="text-base font-bold text-[#1A202C]">Register Facility</h2>
                <form onSubmit={handleCreateFacility} className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <NeuInput
                    placeholder="Code (e.g. BLR-PLANT-01)"
                    value={facCode}
                    onChange={(e) => setFacCode(e.target.value)}
                    required
                  />
                  <NeuInput
                    placeholder="Facility name"
                    value={facName}
                    onChange={(e) => setFacName(e.target.value)}
                    required
                  />
                  <select
                    value={facType}
                    onChange={(e) => setFacType(e.target.value as typeof facType)}
                    className="neu-input rounded-xl px-3 py-2.5 text-sm text-[#1A202C]"
                  >
                    <option value="CP1">CP1 — Factory</option>
                    <option value="CP2">CP2 — Warehouse</option>
                    <option value="CP3">CP3 — Dispatch Hub</option>
                    <option value="CP4">CP4 — Delivery Station</option>
                  </select>
                  <NeuInput
                    placeholder="Location / address"
                    value={facAddress}
                    onChange={(e) => setFacAddress(e.target.value)}
                  />
                  <div className="sm:col-span-2 lg:col-span-4">
                    <NeuButton type="submit" variant="primary">
                      Add Facility
                    </NeuButton>
                  </div>
                </form>
              </NeuCard>

              <NeuCard className="p-5 grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {facilities.map((f) => (
                  <div key={f.id} className="neu-inset rounded-xl p-4 space-y-1 text-xs">
                    <div className="flex justify-between items-center">
                      <span className="font-mono font-bold text-[#059669]">{f.code}</span>
                      <span className="font-semibold text-slate-600">{f.checkpointType}</span>
                    </div>
                    <p className="text-sm font-bold text-[#1A202C]">{f.name}</p>
                    <p className="text-slate-500">{f.address || 'No address recorded'}</p>
                  </div>
                ))}
                {facilities.length === 0 && (
                  <p className="text-xs text-slate-500">No facilities registered yet.</p>
                )}
              </NeuCard>
            </div>
          )}

          {tab === 'applications' && (
            <NeuCard className="p-5 space-y-3">
              <h2 className="text-base font-bold text-[#1A202C]">Pending Company Access Requests</h2>
              {applications.length === 0 ? (
                <p className="text-xs text-slate-500">No pending requests matching your company.</p>
              ) : (
                applications.map((app) => (
                  <div
                    key={app.id}
                    className="neu-inset rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <p className="text-sm font-bold text-[#1A202C]">{app.applicantName}</p>
                      <p className="text-slate-600">{app.applicantEmail}</p>
                      <p className="text-slate-500 mt-1">
                        Requested checkpoint: <span className="font-semibold">{app.requestedCheckpoint}</span>
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <NeuButton
                        type="button"
                        variant="primary"
                        onClick={() => void handleReviewApplication(app.id, 'APPROVE')}
                        className="inline-flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Approve
                      </NeuButton>
                      <NeuButton
                        type="button"
                        onClick={() => void handleReviewApplication(app.id, 'REJECT')}
                        className="inline-flex items-center gap-1 text-[#DC2626]"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Reject
                      </NeuButton>
                    </div>
                  </div>
                ))
              )}
            </NeuCard>
          )}

          {tab === 'audit' && (
            <NeuCard className="p-5 overflow-x-auto">
              <h2 className="text-base font-bold text-[#1A202C] mb-4">Access Audit Log</h2>
              <table className="w-full text-left text-xs min-w-[600px]">
                <thead>
                  <tr className="border-b border-slate-300/60 text-slate-500">
                    <th className="py-2 pr-3">Timestamp</th>
                    <th className="py-2 pr-3">Action</th>
                    <th className="py-2 pr-3">Role</th>
                    <th className="py-2 pr-3">Outcome</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70">
                  {auditEvents.map((ev) => (
                    <tr key={ev.id}>
                      <td className="py-2.5 pr-3 text-slate-500 whitespace-nowrap">
                        {new Date(ev.createdAt).toLocaleString()}
                      </td>
                      <td className="py-2.5 pr-3 font-mono font-semibold text-[#1A202C]">
                        {ev.action}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600">{ev.role || '—'}</td>
                      <td
                        className={`py-2.5 pr-3 font-semibold ${
                          ev.outcome === 'ALLOWED' ? 'text-[#059669]' : 'text-[#DC2626]'
                        }`}
                      >
                        {ev.outcome}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </NeuCard>
          )}
        </>
      )}
    </div>
  );
};
