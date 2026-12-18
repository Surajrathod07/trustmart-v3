import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { apiRequest } from '../../services/api';
import { PWAInstallButton } from '../../components/PWAInstallButton';

export const CompanySettings: React.FC = () => {
  const { user, refreshUser } = useAuth();
  const { showToast } = useToast();

  const [companyName, setCompanyName] = useState(user?.companyProfile?.companyName || '');
  const [companyDescription, setCompanyDescription] = useState(
    user?.companyProfile?.companyDescription || ''
  );
  const [contactName, setContactName] = useState(user?.name || '');
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/api/company/settings', {
        method: 'PATCH',
        body: JSON.stringify({ companyName, companyDescription, contactName }),
      });
      await refreshUser();
      showToast('Company profile updated.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update settings', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="font-display text-2xl md:text-3xl font-bold text-[#1A202C]">
          Company Settings
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Update your manufacturer profile displayed on verified customer certificates.
        </p>
      </div>

      <form onSubmit={handleSave} className="neu-card rounded-2xl p-6 space-y-4">
        <div>
          <label htmlFor="settings-company-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Manufacturer Name
          </label>
          <input
            id="settings-company-name"
            type="text"
            required
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
            className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm"
          />
        </div>

        <div>
          <label htmlFor="settings-contact-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Operations Contact Name
          </label>
          <input
            id="settings-contact-name"
            type="text"
            required
            value={contactName}
            onChange={(e) => setContactName(e.target.value)}
            className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm"
          />
        </div>

        <div>
          <label htmlFor="settings-company-desc" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Description
          </label>
          <textarea
            id="settings-company-desc"
            rows={3}
            value={companyDescription}
            onChange={(e) => setCompanyDescription(e.target.value)}
            className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm"
          />
        </div>

        <div className="pt-2 flex items-center justify-between gap-4">
          <PWAInstallButton />
          <button
            type="submit"
            disabled={saving}
            className="neu-btn-primary rounded-xl px-5 py-2.5 text-sm font-semibold disabled:opacity-60 cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>

      <div className="neu-inset rounded-2xl p-5 flex items-start gap-3 text-xs text-slate-600">
        <ShieldCheck className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          Prototype Notice: Manufacturers registered in this environment are self-registered demo
          entities. QR cryptographic tokens are encrypted at rest with AES-256-GCM on the server.
        </p>
      </div>
    </div>
  );
};
