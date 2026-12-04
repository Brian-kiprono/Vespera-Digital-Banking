import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Lock, ShieldCheck, Sun, Moon, ArrowRight } from 'lucide-react';
import { apiRequest, ApiClientError } from '../../lib/api.ts';
import { useAuth } from '../../hooks/useAuth.tsx';
import type { SafeUser } from '../../types/banking.ts';
import {
  AlertBanner,
  Button,
  FormField,
  Surface,
  TextInput,
  VesperaLogo,
} from '../../components/ui/Primitives.tsx';

type AuthMode = 'login' | 'register' | 'reset' | 'admin-claim';

export function AuthViews({
  onRegisteredOnboarding,
}: {
  onRegisteredOnboarding: (verificationToken: string) => void;
}) {
  const { setAuthenticatedUser, theme, toggleTheme } = useAuth();
  const [mode, setMode] = useState<AuthMode>('login');
  const [adminClaimed, setAdminClaimed] = useState(true);
  const [adminPasscodeRequired, setAdminPasscodeRequired] = useState(false);

  // Login state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberDevice, setRememberDevice] = useState(false);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [mfaCode, setMfaCode] = useState('');

  // Register state
  const [fullName, setFullName] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);

  // Reset state
  const [resetToken, setResetToken] = useState('');
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');

  // Admin bootstrap state
  const [bootstrapPasscode, setBootstrapPasscode] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ adminClaimed: boolean; adminPasscodeRequired: boolean }>('/api/health')
      .then((res) => {
        setAdminClaimed(res.adminClaimed);
        setAdminPasscodeRequired(res.adminPasscodeRequired);
      })
      .catch(() => {});
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        mfaRequired: boolean;
        user?: SafeUser;
        sessionToken?: string;
      }>('/api/auth/login', {
        method: 'POST',
        body: {
          email,
          password,
          rememberDevice,
          mfaCode: mfaRequired ? mfaCode : undefined,
        },
      });
      if (res.mfaRequired) {
        setMfaRequired(true);
        setInfo('Enter the 6-digit verification code from your authenticator.');
      } else if (res.user && res.sessionToken) {
        setAuthenticatedUser(res.user, res.sessionToken);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoCustomerFill = () => {
    setMode('login');
    setEmail('alex.mercer@vespera.demo');
    setPassword('VesperaDemo#2026');
    setMfaRequired(false);
    setError(null);
    setInfo('Demo customer credentials loaded. Click Sign in to inspect the simulated ledger.');
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        user: SafeUser;
        sessionToken: string;
        simulatedVerificationToken: string;
      }>('/api/auth/register', {
        method: 'POST',
        body: { fullName, email, password, confirmPassword, acceptTerms },
      });
      onRegisteredOnboarding(res.simulatedVerificationToken);
      setAuthenticatedUser(res.user, res.sessionToken);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ message: string; simulatedResetToken: string | null }>(
        '/api/auth/password-reset/request',
        { method: 'POST', body: { email } }
      );
      setResetStep('confirm');
      if (res.simulatedResetToken) {
        setResetToken(res.simulatedResetToken);
        setInfo(
          `Simulated email mode: reset token generated (${res.simulatedResetToken.slice(0, 12)}...). Complete your new password below.`
        );
      } else {
        setInfo(res.message);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not initiate reset.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await apiRequest('/api/auth/password-reset/confirm', {
        method: 'POST',
        body: { token: resetToken, password, confirmPassword },
      });
      setMode('login');
      setResetStep('request');
      setInfo('Password updated and previous sessions revoked. Please sign in.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not reset password.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ user: SafeUser; sessionToken: string }>(
        '/api/auth/admin-bootstrap',
        {
          method: 'POST',
          body: { fullName, email, password, passcode: bootstrapPasscode || undefined },
        }
      );
      setAuthenticatedUser(res.user, res.sessionToken);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Admin setup failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B0F19] flex flex-col">
      <header className="h-16 px-6 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
        <div className="flex items-center gap-3">
          <VesperaLogo />
          <span className="font-display font-semibold text-base tracking-tight">Vespera</span>
        </div>
        <button
          type="button"
          onClick={toggleTheme}
          aria-label="Toggle theme"
          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </header>

      <div className="flex-1 grid lg:grid-cols-12 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 lg:py-14 gap-10 items-center">
        {/* Left Editorial Context */}
        <div className="lg:col-span-6 space-y-6">
          <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
            Simulated Banking Platform · Double-Entry Ledger Architecture
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 [text-wrap:balance]">
            Precision digital banking engineering, built on immutable ledger integrity.
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
            Manage simulated multi-currency accounts, execute atomic internal transfers, inspect double-entry journal postings, and export reconciled PDF statements.
          </p>

          <div className="grid sm:grid-cols-3 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Accounting Model</p>
              <p className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">
                Double-Entry Minor Units
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Session Security</p>
              <p className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">
                Scrypt + TOTP MFA + RBAC
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Regulatory Boundary</p>
              <p className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">
                Local Simulation Only
              </p>
            </div>
          </div>

          <Surface className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Explore Demo Customer Profile
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Pre-seeded with 90 days of balanced USD & EUR ledger history.
              </p>
            </div>
            <Button variant="secondary" size="sm" onClick={handleDemoCustomerFill}>
              <span>Load Demo Account</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          </Surface>
        </div>

        {/* Right Auth Card */}
        <div className="lg:col-span-6">
          <Surface className="p-6 sm:p-8 max-w-md mx-auto w-full">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg mb-6">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                  setInfo(null);
                }}
                className={`flex-1 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  mode === 'login'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                  setInfo(null);
                }}
                className={`flex-1 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  mode === 'register'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Create account
              </button>
              {!adminClaimed && (
                <button
                  type="button"
                  onClick={() => {
                    setMode('admin-claim');
                    setError(null);
                    setInfo(null);
                  }}
                  className={`flex-1 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    mode === 'admin-claim'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Admin setup
                </button>
              )}
            </div>

            <div className="space-y-4">
              {error && <AlertBanner type="error" message={error} />}
              {info && <AlertBanner type="info" message={info} />}
            </div>

            {mode === 'login' && (
              <form onSubmit={handleLogin} className="space-y-4 mt-4">
                <FormField label="Email address" htmlFor="login-email">
                  <TextInput
                    id="login-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                  />
                </FormField>

                <FormField label="Password" htmlFor="login-password">
                  <div className="relative">
                    <TextInput
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="pr-10"
                      placeholder="Enter your password"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </FormField>

                {mfaRequired && (
                  <FormField
                    label="6-Digit Authenticator Code"
                    htmlFor="login-mfa"
                    hint="Enter the TOTP verification code for your profile."
                  >
                    <TextInput
                      id="login-mfa"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      placeholder="000000"
                      className="font-mono tracking-widest"
                    />
                  </FormField>
                )}

                <div className="flex items-center justify-between text-xs">
                  <label className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rememberDevice}
                      onChange={(e) => setRememberDevice(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-700"
                    />
                    <span>Remember this device (14 days)</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('reset');
                      setError(null);
                      setInfo(null);
                    }}
                    className="font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>

                <Button type="submit" className="w-full" disabled={submitting}>
                  <Lock className="w-4 h-4" />
                  <span>{submitting ? 'Authenticating...' : 'Sign in securely'}</span>
                </Button>
              </form>
            )}

            {mode === 'register' && (
              <form onSubmit={handleRegister} className="space-y-4 mt-4">
                <FormField label="Full name" htmlFor="reg-name">
                  <TextInput
                    id="reg-name"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Jordan Blake"
                  />
                </FormField>

                <FormField label="Email address" htmlFor="reg-email">
                  <TextInput
                    id="reg-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="jordan@example.com"
                  />
                </FormField>

                <FormField
                  label="Password"
                  htmlFor="reg-password"
                  hint="Minimum 10 chars with uppercase, lowercase, number, and symbol."
                >
                  <TextInput
                    id="reg-password"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Create strong password"
                  />
                </FormField>

                <FormField label="Confirm password" htmlFor="reg-confirm">
                  <TextInput
                    id="reg-confirm"
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat password"
                  />
                </FormField>

                <label className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acceptTerms}
                    onChange={(e) => setAcceptTerms(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 dark:border-slate-700"
                  />
                  <span>
                    I understand Vespera is a simulated banking prototype and accept the demonstration terms and privacy policy.
                  </span>
                </label>

                <Button type="submit" className="w-full" disabled={submitting}>
                  <span>{submitting ? 'Creating simulated profile...' : 'Create simulated account'}</span>
                </Button>
              </form>
            )}

            {mode === 'reset' && (
              <div className="space-y-4 mt-4">
                {resetStep === 'request' ? (
                  <form onSubmit={handleResetRequest} className="space-y-4">
                    <FormField label="Account email" htmlFor="reset-email">
                      <TextInput
                        id="reset-email"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@example.com"
                      />
                    </FormField>
                    <Button type="submit" className="w-full" disabled={submitting}>
                      <span>{submitting ? 'Generating reset token...' : 'Request password reset'}</span>
                    </Button>
                  </form>
                ) : (
                  <form onSubmit={handleResetConfirm} className="space-y-4">
                    <FormField label="Reset token" htmlFor="reset-token">
                      <TextInput
                        id="reset-token"
                        required
                        value={resetToken}
                        onChange={(e) => setResetToken(e.target.value)}
                        className="font-mono text-xs"
                      />
                    </FormField>
                    <FormField label="New password" htmlFor="reset-new-pw">
                      <TextInput
                        id="reset-new-pw"
                        type="password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                    </FormField>
                    <FormField label="Confirm new password" htmlFor="reset-confirm-pw">
                      <TextInput
                        id="reset-confirm-pw"
                        type="password"
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                      />
                    </FormField>
                    <Button type="submit" className="w-full" disabled={submitting}>
                      <span>{submitting ? 'Updating password...' : 'Confirm password reset'}</span>
                    </Button>
                  </form>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setResetStep('request');
                  }}
                  className="text-xs text-slate-600 dark:text-slate-400 hover:underline cursor-pointer"
                >
                  Back to sign in
                </button>
              </div>
            )}

            {mode === 'admin-claim' && !adminClaimed && (
              <form onSubmit={handleAdminBootstrap} className="space-y-4 mt-4">
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  First-run Administrator Claim: create the initial platform administrator account. Once claimed, this setup route locks permanently.
                </p>
                <FormField label="Administrator name" htmlFor="adm-name">
                  <TextInput
                    id="adm-name"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Operations Admin"
                  />
                </FormField>
                <FormField label="Administrator email" htmlFor="adm-email">
                  <TextInput
                    id="adm-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@vespera.local"
                  />
                </FormField>
                <FormField label="Strong password" htmlFor="adm-pw">
                  <TextInput
                    id="adm-pw"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </FormField>
                {adminPasscodeRequired && (
                  <FormField label="Server bootstrap passcode" htmlFor="adm-passcode">
                    <TextInput
                      id="adm-passcode"
                      type="password"
                      required
                      value={bootstrapPasscode}
                      onChange={(e) => setBootstrapPasscode(e.target.value)}
                    />
                  </FormField>
                )}
                <Button type="submit" className="w-full" disabled={submitting}>
                  <ShieldCheck className="w-4 h-4" />
                  <span>{submitting ? 'Claiming Admin Role...' : 'Claim Administrator Access'}</span>
                </Button>
              </form>
            )}
          </Surface>
        </div>
      </div>
    </div>
  );
}
