import React, { useCallback, useEffect, useState } from 'react';
import { Shield, KeyRound, Download, Trash2, LogOut, Upload } from 'lucide-react';
import { apiDownloadFile, apiRequest, ApiClientError } from '../../lib/api.ts';
import { SUPPORTED_CURRENCIES } from '../../shared/currency.ts';
import { formatDateTime } from '../../lib/utils.ts';
import { useAuth } from '../../hooks/useAuth.tsx';
import {
  AlertBanner,
  Button,
  FormField,
  SelectInput,
  Surface,
  TextInput,
} from '../../components/ui/Primitives.tsx';

interface SessionRow {
  id: string;
  device_label: string;
  ip_address: string;
  expires_at: string;
  last_active_at: string;
}

interface LoginEventRow {
  id: string;
  email_attempted: string;
  success: number;
  ip_address: string;
  user_agent: string;
  failure_reason: string | null;
  created_at: string;
}

export function SettingsPage() {
  const { user, theme, setTheme, refreshUser, logoutAll } = useAuth();

  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [preferredCurrency, setPreferredCurrency] = useState(user?.preferredCurrency ?? 'USD');
  const [preferredLanguage, setPreferredLanguage] = useState(user?.preferredLanguage ?? 'en');

  const [securityData, setSecurityData] = useState<{
    currentSessionId: string;
    mfaEnabled: boolean;
    sessions: SessionRow[];
    loginEvents: LoginEventRow[];
  } | null>(null);

  const [mfaSetup, setMfaSetup] = useState<{
    secret: string;
    otpauthUrl: string;
    previewCode: string;
  } | null>(null);
  const [mfaCode, setMfaCode] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadSecurity = useCallback(async () => {
    try {
      const res = await apiRequest<NonNullable<typeof securityData>>('/api/auth/security');
      setSecurityData(res);
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    void loadSecurity();
  }, [loadSecurity]);

  useEffect(() => {
    if (user) {
      setFullName(user.fullName);
      setPreferredCurrency(user.preferredCurrency);
      setPreferredLanguage(user.preferredLanguage);
    }
  }, [user]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setSaving(true);
    try {
      await apiRequest('/api/profile', {
        method: 'PATCH',
        body: {
          fullName,
          preferredCurrency,
          preferredLanguage,
          preferredTheme: theme,
        },
      });
      await refreshUser();
      setFeedback('Profile and preferences saved.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setFeedback(null);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        await apiRequest('/api/profile/avatar', {
          method: 'POST',
          body: { dataUrl: reader.result },
        });
        await refreshUser();
        setFeedback('Profile image uploaded to private storage.');
      } catch (err) {
        setError(err instanceof ApiClientError ? err.message : 'Upload failed.');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleInitMfa = async () => {
    setError(null);
    try {
      const res = await apiRequest<NonNullable<typeof mfaSetup>>('/api/auth/mfa/setup', {
        method: 'POST',
      });
      setMfaSetup(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'MFA setup failed.');
    }
  };

  const handleEnableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/api/auth/mfa/enable', {
        method: 'POST',
        body: { code: mfaCode },
      });
      setMfaSetup(null);
      setMfaCode('');
      setFeedback('Two-factor authentication enabled.');
      await refreshUser();
      await loadSecurity();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Verification failed.');
    }
  };

  const handleDisableMfa = async () => {
    await apiRequest('/api/auth/mfa/disable', { method: 'POST' });
    setFeedback('Two-factor authentication disabled.');
    await refreshUser();
    await loadSecurity();
  };

  const handleRevokeSession = async (id: string) => {
    await apiRequest(`/api/auth/sessions/${id}`, { method: 'DELETE' });
    await loadSecurity();
  };

  const handleDeactivateProfile = async () => {
    setError(null);
    try {
      await apiRequest('/api/profile', { method: 'DELETE' });
      await logoutAll();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Deactivation failed.');
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
          Profile & Security Settings
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Manage profile preferences, TOTP multi-factor authentication, active device sessions, and personal data exports.
        </p>
      </div>

      {error && <AlertBanner type="error" message={error} />}
      {feedback && <AlertBanner type="success" message={feedback} />}

      {/* Profile & Preferences */}
      <Surface className="p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-4">
            {user?.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.fullName}
                className="w-12 h-12 rounded-full object-cover border border-slate-200 dark:border-slate-700"
              />
            ) : (
              <div className="w-12 h-12 rounded-full bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 flex items-center justify-center font-semibold">
                {user?.fullName.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {user?.fullName}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {user?.email} · Email {user?.emailVerified ? 'Verified (Sim)' : 'Unverified'}
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
            <Upload className="w-3.5 h-3.5" />
            <span>Upload Avatar</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleAvatarUpload}
              className="hidden"
            />
          </label>
        </div>

        <form onSubmit={handleSaveProfile} className="grid sm:grid-cols-2 gap-4">
          <FormField label="Full Name" htmlFor="prof-name">
            <TextInput
              id="prof-name"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
          </FormField>
          <FormField label="Display Currency" htmlFor="prof-curr">
            <SelectInput
              id="prof-curr"
              value={preferredCurrency}
              onChange={(e) => setPreferredCurrency(e.target.value as typeof preferredCurrency)}
            >
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </SelectInput>
          </FormField>
          <FormField label="Language" htmlFor="prof-lang">
            <SelectInput
              id="prof-lang"
              value={preferredLanguage}
              onChange={(e) => setPreferredLanguage(e.target.value)}
            >
              <option value="en">English</option>
              <option value="fr">Français</option>
              <option value="es">Español</option>
              <option value="de">Deutsch</option>
            </SelectInput>
          </FormField>
          <FormField label="Interface Theme" htmlFor="prof-theme">
            <SelectInput
              id="prof-theme"
              value={theme}
              onChange={(e) => setTheme(e.target.value as 'light' | 'dark')}
            >
              <option value="light">Light Theme</option>
              <option value="dark">Dark Charcoal Theme</option>
            </SelectInput>
          </FormField>
          <div className="sm:col-span-2 flex justify-end">
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving...' : 'Save Profile Settings'}
            </Button>
          </div>
        </form>
      </Surface>

      {/* Two-Factor Authentication */}
      <Surface className="p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <KeyRound className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Two-Factor Authentication (TOTP)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Status: {securityData?.mfaEnabled ? 'Enabled' : 'Disabled'}
              </p>
            </div>
          </div>

          {securityData?.mfaEnabled ? (
            <Button variant="secondary" size="sm" onClick={() => void handleDisableMfa()}>
              Disable MFA
            </Button>
          ) : (
            <Button variant="secondary" size="sm" onClick={() => void handleInitMfa()}>
              Configure TOTP MFA
            </Button>
          )}
        </div>

        {mfaSetup && (
          <form onSubmit={handleEnableMfa} className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
            <p className="font-medium text-slate-900 dark:text-slate-100">
              Add this Base32 secret to your authenticator app:
            </p>
            <p className="font-mono bg-slate-100 dark:bg-slate-900 p-2 rounded select-all">
              {mfaSetup.secret}
            </p>
            <p className="text-slate-500 dark:text-slate-400">
              Current TOTP code preview (for local testing):{' '}
              <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                {mfaSetup.previewCode}
              </span>
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <TextInput
                aria-label="6-digit verification code"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                placeholder="Enter 6-digit code"
                maxLength={6}
                className="w-44 font-mono"
              />
              <Button type="submit" size="sm">
                Verify & Activate
              </Button>
            </div>
          </form>
        )}
      </Surface>

      {/* Active Sessions & Login History */}
      <Surface className="p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Active Sessions & Sign-In History
            </h3>
          </div>
          <Button variant="secondary" size="sm" onClick={() => void logoutAll()}>
            <LogOut className="w-3.5 h-3.5" />
            <span>Revoke All Devices</span>
          </Button>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
          {securityData?.sessions.map((s) => (
            <div key={s.id} className="py-3 flex items-center justify-between gap-3">
              <div>
                <p className="font-medium text-slate-900 dark:text-slate-100">
                  {s.device_label}
                  {s.id === securityData.currentSessionId ? ' (Current Session)' : ''}
                </p>
                <p className="text-slate-500 font-mono">
                  {s.ip_address} · Last active {formatDateTime(s.last_active_at)}
                </p>
              </div>
              {s.id !== securityData.currentSessionId && (
                <Button variant="ghost" size="sm" onClick={() => void handleRevokeSession(s.id)}>
                  Revoke
                </Button>
              )}
            </div>
          ))}
        </div>

        <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
          <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
            Recent Authentication Events
          </p>
          <div className="space-y-1.5 text-xs">
            {securityData?.loginEvents.slice(0, 6).map((ev) => (
              <div key={ev.id} className="flex flex-wrap justify-between gap-2 text-slate-500">
                <span>
                  {ev.success ? 'Successful sign-in' : `Failed (${ev.failure_reason})`} ·{' '}
                  <span className="font-mono">{ev.ip_address}</span>
                </span>
                <span className="font-mono">{formatDateTime(ev.created_at)}</span>
              </div>
            ))}
          </div>
        </div>
      </Surface>

      {/* Privacy, Data Export & Account Deactivation */}
      <Surface className="p-6 space-y-4">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Data Governance & Privacy Retention
        </h3>
        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          You may export a complete JSON archive of your simulated profile, accounts, and transaction history at any time. Deactivating your profile revokes credentials and anonymizes personal identifiers while preserving immutable double-entry ledger entries required for accounting integrity.
        </p>
        <div className="flex flex-wrap gap-3">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void apiDownloadFile('/api/profile/export', 'vespera-profile-export.json')}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Personal Data (JSON)</span>
          </Button>
          {user?.role !== 'ADMIN' && (
            <Button variant="danger" size="sm" onClick={() => void handleDeactivateProfile()}>
              <Trash2 className="w-3.5 h-3.5" />
              <span>Deactivate Profile</span>
            </Button>
          )}
        </div>
      </Surface>
    </div>
  );
}
