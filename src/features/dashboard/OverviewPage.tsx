import React, { useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Send,
  PlusCircle,
  FileText,
  CreditCard,
  UserPlus,
  ListFilter,
  CheckCircle2,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { useAuth } from '../../hooks/useAuth.tsx';
import { apiRequest, ApiClientError } from '../../lib/api.ts';
import { formatMinorUnits } from '../../shared/currency.ts';
import { formatShortDate } from '../../lib/utils.ts';
import type {
  AnalyticsSummary,
  BankAccount,
  LedgerTransaction,
} from '../../types/banking.ts';
import type { NavSection } from '../../components/layout/AppShell.tsx';
import {
  AlertBanner,
  Button,
  EmptyState,
  StatusText,
  Surface,
} from '../../components/ui/Primitives.tsx';

export function OverviewPage({
  accounts,
  transactions,
  onNavigate,
  onOpenDepositModal,
  onInspectTransaction,
  onboardingVerifyToken,
  onDismissOnboarding,
}: {
  accounts: BankAccount[];
  transactions: LedgerTransaction[];
  onNavigate: (section: NavSection) => void;
  onOpenDepositModal: () => void;
  onInspectTransaction: (txId: string) => void;
  onboardingVerifyToken: string | null;
  onDismissOnboarding: () => void;
}) {
  const { user, hideBalances, refreshUser } = useAuth();
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verifyMsg, setVerifyMsg] = useState<string | null>(null);

  const primaryCurrency = accounts[0]?.currency ?? user?.preferredCurrency ?? 'USD';

  useEffect(() => {
    apiRequest<AnalyticsSummary>(`/api/analytics?days=90&currency=${primaryCurrency}`)
      .then(setAnalytics)
      .catch(() => setAnalytics(null));
  }, [primaryCurrency, transactions.length]);

  const sameCurrencyAccounts = accounts.filter((a) => a.currency === primaryCurrency);
  const totalBalanceMinor = sameCurrencyAccounts.reduce(
    (sum, a) => sum + Number(a.current_balance_minor),
    0
  );
  const totalAvailableMinor = sameCurrencyAccounts.reduce(
    (sum, a) => sum + Number(a.available_balance_minor),
    0
  );
  const primaryAccount = sameCurrencyAccounts[0] ?? accounts[0];

  const todayFormatted = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date());

  const handleSimulatedEmailVerify = async () => {
    if (!onboardingVerifyToken) return;
    setVerifying(true);
    try {
      await apiRequest('/api/auth/verify-email', {
        method: 'POST',
        body: { token: onboardingVerifyToken },
      });
      setVerifyMsg('Email verified in simulated profile.');
      await refreshUser();
      onDismissOnboarding();
    } catch (err) {
      setVerifyMsg(err instanceof ApiClientError ? err.message : 'Verification failed.');
    } finally {
      setVerifying(false);
    }
  };

  const chartData =
    analytics?.balanceTrend.map((p) => ({
      date: p.date.slice(5),
      balance: Number((p.balanceMinor / 100).toFixed(2)),
    })) ?? [];

  return (
    <div className="space-y-6">
      {/* Welcome Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">{todayFormatted}</p>
          <h2 className="mt-1 font-display text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Welcome back, {user?.fullName.split(' ')[0]}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={onOpenDepositModal}>
            <PlusCircle className="w-4 h-4" />
            <span>Simulate Deposit</span>
          </Button>
          <Button size="sm" onClick={() => onNavigate('transfers')}>
            <Send className="w-4 h-4" />
            <span>Send Money</span>
          </Button>
        </div>
      </div>

      {/* Onboarding Banner for newly registered users */}
      {(!user?.emailVerified || onboardingVerifyToken) && (
        <Surface className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Complete Simulated Profile Onboarding
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Your simulated Current and Savings accounts are active. Verify your email or configure TOTP MFA in Settings.
            </p>
            {verifyMsg && <AlertBanner type="success" message={verifyMsg} />}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onboardingVerifyToken && !user?.emailVerified && (
              <Button size="sm" onClick={handleSimulatedEmailVerify} disabled={verifying}>
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{verifying ? 'Verifying...' : 'Verify Email (Sim)'}</span>
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={() => onNavigate('settings')}>
              Security Settings
            </Button>
          </div>
        </Surface>
      )}

      {/* Primary Balance Summary & 4 KPI Metrics */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Surface className="lg:col-span-5 p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Total Simulated Balance ({primaryCurrency})
              </p>
              {primaryAccount && <StatusText status={primaryAccount.status} />}
            </div>
            <p className="mt-3 font-mono tabular-nums text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              {formatMinorUnits(totalBalanceMinor, primaryCurrency, { masked: hideBalances })}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              Available: {formatMinorUnits(totalAvailableMinor, primaryCurrency, { masked: hideBalances })}
            </p>
          </div>

          {primaryAccount && (
            <div className="mt-6 pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>
                {primaryAccount.display_name} · {primaryAccount.account_type}
              </span>
              <span className="font-mono">{primaryAccount.masked_number}</span>
            </div>
          )}
        </Surface>

        <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-4">
          <Surface className="p-5">
            <p className="text-xs text-slate-500 dark:text-slate-400">90d Income ({primaryCurrency})</p>
            <p className="mt-2 font-mono tabular-nums text-xl font-semibold text-emerald-700 dark:text-emerald-400">
              {formatMinorUnits(analytics?.totalIncomeMinor ?? 0, primaryCurrency, { masked: hideBalances })}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Settled deposits & refunds
            </p>
          </Surface>

          <Surface className="p-5">
            <p className="text-xs text-slate-500 dark:text-slate-400">90d Expenses ({primaryCurrency})</p>
            <p className="mt-2 font-mono tabular-nums text-xl font-semibold text-slate-900 dark:text-slate-100">
              {formatMinorUnits(analytics?.totalExpenseMinor ?? 0, primaryCurrency, { masked: hideBalances })}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Payments & withdrawals
            </p>
          </Surface>

          <Surface className="p-5">
            <p className="text-xs text-slate-500 dark:text-slate-400">Internal Transfers</p>
            <p className="mt-2 font-mono tabular-nums text-xl font-semibold text-slate-900 dark:text-slate-100">
              {formatMinorUnits(analytics?.totalTransfersMinor ?? 0, primaryCurrency, { masked: hideBalances })}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Between simulated accounts
            </p>
          </Surface>

          <Surface className="p-5">
            <p className="text-xs text-slate-500 dark:text-slate-400">Net Cash Flow</p>
            <p
              className={`mt-2 font-mono tabular-nums text-xl font-semibold ${
                (analytics?.netCashFlowMinor ?? 0) >= 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-red-700 dark:text-red-400'
              }`}
            >
              {formatMinorUnits(analytics?.netCashFlowMinor ?? 0, primaryCurrency, {
                showSign: true,
                masked: hideBalances,
              })}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              {analytics?.pendingCount ?? 0} pending entries
            </p>
          </Surface>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {(
          [
            { label: 'Send Money', icon: Send, action: () => onNavigate('transfers') },
            { label: 'Receive / Deposit', icon: PlusCircle, action: onOpenDepositModal },
            { label: 'Transactions', icon: ListFilter, action: () => onNavigate('transactions') },
            { label: 'Add Beneficiary', icon: UserPlus, action: () => onNavigate('beneficiaries') },
            { label: 'View Statements', icon: FileText, action: () => onNavigate('statements') },
            { label: 'Manage Cards', icon: CreditCard, action: () => onNavigate('cards') },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.label}
              type="button"
              onClick={item.action}
              className="min-h-[52px] px-3.5 py-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:border-indigo-300 dark:hover:border-indigo-700 flex items-center gap-2.5 text-left transition-colors cursor-pointer"
            >
              <Icon className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span className="text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap truncate">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Balance Trend Chart + Accounts Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Surface className="lg:col-span-8 p-6">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Ledger Balance Trajectory ({primaryCurrency})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Computed from settled double-entry ledger postings over 90 days
              </p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => onNavigate('analytics')}>
              Full Analytics
            </Button>
          </div>
          {chartData.length > 0 ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="balanceGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#4f46e5" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.18)" />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    tickFormatter={(v) => (hideBalances ? '•••' : `${v}`)}
                  />
                  <Tooltip
                    formatter={(value) =>
                      hideBalances
                        ? '••••••'
                        : formatMinorUnits(Math.round(Number(value ?? 0) * 100), primaryCurrency)
                    }
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      border: '1px solid #1e293b',
                      borderRadius: '8px',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="balance"
                    stroke="#4f46e5"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#balanceGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState
              title="No balance history yet"
              description="Post a simulated deposit or transfer to plot your ledger trajectory."
              actionLabel="Simulate Deposit"
              onAction={onOpenDepositModal}
            />
          )}
        </Surface>

        <Surface className="lg:col-span-4 p-6 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              My Accounts
            </h3>
            <Button variant="ghost" size="sm" onClick={() => onNavigate('accounts')}>
              Manage
            </Button>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 flex-1">
            {accounts.map((acc) => (
              <div key={acc.id} className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                    {acc.display_name}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                    {acc.account_type} · {acc.masked_number}
                  </p>
                </div>
                <p className="font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                  {formatMinorUnits(acc.current_balance_minor, acc.currency, { masked: hideBalances })}
                </p>
              </div>
            ))}
          </div>
        </Surface>
      </div>

      {/* Recent Transactions */}
      <Surface className="overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Recent Ledger Activity
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Click any entry to inspect its balanced double-entry journal lines
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => onNavigate('transactions')}>
            View All
          </Button>
        </div>

        {transactions.length === 0 ? (
          <EmptyState
            title="No transactions recorded"
            description="Start by simulating a deposit or an internal transfer."
            actionLabel="Simulate Deposit"
            onAction={onOpenDepositModal}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-6">Description</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Reference</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-6 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {transactions.slice(0, 7).map((tx) => {
                  const isCredit = tx.tx_type === 'DEPOSIT_SIM' || tx.tx_type === 'REFUND';
                  const signedAmount = isCredit ? tx.amount_minor : -tx.amount_minor;
                  return (
                    <tr
                      key={tx.id}
                      onClick={() => onInspectTransaction(tx.id)}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                    >
                      <td className="py-3.5 px-6">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {isCredit ? (
                            <ArrowDownLeft className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          ) : (
                            <ArrowUpRight className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                          )}
                          <span className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-[240px]">
                            {tx.description}
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {tx.category}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {tx.reference}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatShortDate(tx.created_at)}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <StatusText status={tx.status} />
                      </td>
                      <td
                        className={`py-3.5 px-6 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                          isCredit
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {formatMinorUnits(signedAmount, tx.currency, {
                          showSign: true,
                          masked: hideBalances,
                        })}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Surface>
    </div>
  );
}
