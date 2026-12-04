import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, Search, CheckCircle2, AlertTriangle, RefreshCw } from 'lucide-react';
import { apiRequest, ApiClientError } from '../../lib/api.ts';
import { formatMinorUnits, type SupportedCurrency } from '../../shared/currency.ts';
import { formatDateTime } from '../../lib/utils.ts';
import { useAuth } from '../../hooks/useAuth.tsx';
import type { IntegrationCapability } from '../../types/banking.ts';
import {
  AlertBanner,
  Button,
  Modal,
  SelectInput,
  StatusText,
  Surface,
  TextInput,
} from '../../components/ui/Primitives.tsx';

interface AdminOverview {
  callerRole: 'ADMIN' | 'SUPPORT';
  userStats: { totalUsers: number; activeUsers: number; restrictedUsers: number };
  txStats: { totalTx: number; completedTx: number; failedTx: number; reversedTx: number };
  ledgerIntegrity: {
    balanced: boolean;
    totalJournalsChecked: number;
    unbalancedJournalIds: string[];
    accountDiscrepancies: Array<{ accountId: string; storedBalance: number; ledgerDerivedBalance: number }>;
    negativeCustomerAccounts: string[];
    globalDebitMinor: number;
    globalCreditMinor: number;
    checkedAt: string;
  };
  recentAudit: Array<{
    id: string;
    actor_user_id: string | null;
    actor_role: string;
    action: string;
    target_type: string;
    target_id: string | null;
    ip_address: string;
    created_at: string;
  }>;
}

interface AdminUserRow {
  id: string;
  email: string;
  full_name: string;
  role: 'CUSTOMER' | 'SUPPORT' | 'ADMIN';
  status: 'ACTIVE' | 'RESTRICTED' | 'SUSPENDED' | 'DELETED';
  email_verified: number;
  mfa_enabled: number;
  kyc_status: string;
  created_at: string;
}

interface AdminTxRow {
  id: string;
  reference: string;
  tx_type: string;
  amount_minor: number;
  currency: SupportedCurrency;
  category: string;
  status: string;
  created_at: string;
  user_email: string;
}

export function AdminConsolePage() {
  const { user } = useAuth();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [transactions, setTransactions] = useState<AdminTxRow[]>([]);
  const [integrations, setIntegrations] = useState<IntegrationCapability[]>([]);

  const [userSearch, setUserSearch] = useState('');
  const [txStatusFilter, setTxStatusFilter] = useState('ALL');
  const [restrictTarget, setRestrictTarget] = useState<AdminUserRow | null>(null);
  const [nextStatus, setNextStatus] = useState<'ACTIVE' | 'RESTRICTED' | 'SUSPENDED'>('ACTIVE');
  const [nextRole, setNextRole] = useState<'CUSTOMER' | 'SUPPORT' | 'ADMIN'>('CUSTOMER');
  const [auditReason, setAuditReason] = useState('Compliance review update');
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [ov, usr, txs, health] = await Promise.all([
        apiRequest<AdminOverview>('/api/admin/overview'),
        apiRequest<{ users: AdminUserRow[] }>(
          `/api/admin/users?search=${encodeURIComponent(userSearch)}`
        ),
        apiRequest<{ transactions: AdminTxRow[] }>(
          `/api/admin/transactions?status=${encodeURIComponent(txStatusFilter)}`
        ),
        apiRequest<{ integrations: IntegrationCapability[] }>('/api/health'),
      ]);
      setOverview(ov);
      setUsers(usr.users);
      setTransactions(txs.transactions);
      setIntegrations(health.integrations);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load admin console.');
    }
  }, [userSearch, txStatusFilter]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveRestriction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restrictTarget) return;
    setError(null);
    try {
      await apiRequest(`/api/admin/users/${restrictTarget.id}/restriction`, {
        method: 'PATCH',
        body: { status: nextStatus, role: nextRole, reason: auditReason },
      });
      setRestrictTarget(null);
      setFeedback('User restriction updated and recorded in audit log.');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to update user.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            Administrative Operations & Ledger Health
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Protected by server-side RBAC ({user?.role}). Sensitive mutations are immutably audit-logged.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => void loadAll()}>
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Re-verify Ledger</span>
        </Button>
      </div>

      {error && <AlertBanner type="error" message={error} />}
      {feedback && <AlertBanner type="success" message={feedback} />}

      {/* KPI & Ledger Health */}
      {overview && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Surface className="p-5">
            <p className="text-xs text-slate-500">Registered Profiles</p>
            <p className="mt-2 font-mono tabular-nums text-2xl font-semibold">
              {overview.userStats.totalUsers}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {overview.userStats.activeUsers} active · {overview.userStats.restrictedUsers} restricted
            </p>
          </Surface>

          <Surface className="p-5">
            <p className="text-xs text-slate-500">Ledger Transactions</p>
            <p className="mt-2 font-mono tabular-nums text-2xl font-semibold">
              {overview.txStats.totalTx}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {overview.txStats.completedTx} completed · {overview.txStats.reversedTx} reversed
            </p>
          </Surface>

          <Surface className="p-5">
            <p className="text-xs text-slate-500">Double-Entry Invariant</p>
            <div className="mt-2 flex items-center gap-2">
              {overview.ledgerIntegrity.balanced ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              ) : (
                <AlertTriangle className="w-5 h-5 text-red-600" />
              )}
              <span className="text-base font-semibold">
                {overview.ledgerIntegrity.balanced ? 'Balanced' : 'Discrepancy'}
              </span>
            </div>
            <p className="mt-1 text-xs font-mono text-slate-500">
              {overview.ledgerIntegrity.totalJournalsChecked} journals verified
            </p>
          </Surface>

          <Surface className="p-5">
            <p className="text-xs text-slate-500">Global Debits == Credits</p>
            <p className="mt-2 font-mono tabular-nums text-base font-semibold">
              {overview.ledgerIntegrity.globalDebitMinor} == {overview.ledgerIntegrity.globalCreditMinor}
            </p>
            <p className="mt-1 text-xs text-slate-500">Minor units reconciled</p>
          </Surface>
        </div>
      )}

      {/* User Directory */}
      <Surface className="overflow-hidden">
        <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <h3 className="text-sm font-semibold">Registered Users</h3>
          <div className="relative w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <TextInput
              aria-label="Search platform users"
              placeholder="Search email or name..."
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              className="pl-9"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-3 px-6">User</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">MFA</th>
                <th className="py-3 px-6 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="py-3 px-6">
                    <p className="font-medium text-slate-900 dark:text-slate-100">{u.full_name}</p>
                    <p className="text-slate-500">{u.email}</p>
                  </td>
                  <td className="py-3 px-4 font-mono">{u.role}</td>
                  <td className="py-3 px-4">
                    <StatusText status={u.status} />
                  </td>
                  <td className="py-3 px-4 font-mono">{u.mfa_enabled ? 'Enabled' : 'Off'}</td>
                  <td className="py-3 px-6 text-right">
                    {user?.role === 'ADMIN' && u.id !== user.id && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setRestrictTarget(u);
                          setNextStatus(u.status === 'DELETED' ? 'SUSPENDED' : u.status);
                          setNextRole(u.role);
                        }}
                      >
                        Manage
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Surface>

      {/* Platform Transactions & Audit Log */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Surface className="overflow-hidden">
          <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold">Platform Transactions</h3>
            <SelectInput
              aria-label="Filter platform transactions"
              value={txStatusFilter}
              onChange={(e) => setTxStatusFilter(e.target.value)}
              className="w-36"
            >
              <option value="ALL">All Statuses</option>
              <option value="COMPLETED">Completed</option>
              <option value="REVERSED">Reversed</option>
              <option value="FAILED">Failed</option>
            </SelectInput>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-96 overflow-y-auto text-xs">
            {transactions.slice(0, 20).map((t) => (
              <div key={t.id} className="p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono font-medium">{t.reference}</p>
                  <p className="text-slate-500 truncate">
                    {t.user_email} · {t.tx_type}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-mono tabular-nums font-semibold">
                    {formatMinorUnits(t.amount_minor, t.currency)}
                  </p>
                  <StatusText status={t.status} />
                </div>
              </div>
            ))}
          </div>
        </Surface>

        <Surface className="overflow-hidden">
          <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <h3 className="text-sm font-semibold">Immutable Audit Trail</h3>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-96 overflow-y-auto text-xs">
            {overview?.recentAudit.map((a) => (
              <div key={a.id} className="p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {a.action}
                  </p>
                  <p className="text-slate-500 truncate">
                    {a.actor_role} · {a.target_type} · {a.ip_address}
                  </p>
                </div>
                <span className="font-mono text-[11px] text-slate-500 shrink-0">
                  {formatDateTime(a.created_at)}
                </span>
              </div>
            ))}
          </div>
        </Surface>
      </div>

      {/* Integration Status Matrix */}
      <Surface className="p-6 space-y-3">
        <h3 className="text-sm font-semibold">External Integration Readiness</h3>
        <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
          {integrations.map((cap) => (
            <div key={cap.name} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <p className="font-medium text-slate-900 dark:text-slate-100">{cap.name}</p>
                <p className="text-slate-500">{cap.description}</p>
              </div>
              <StatusText status={cap.mode === 'configured' ? 'ACTIVE' : 'SIMULATED'} />
            </div>
          ))}
        </div>
      </Surface>

      {/* Manage User Restriction Modal */}
      <Modal
        open={Boolean(restrictTarget)}
        onClose={() => setRestrictTarget(null)}
        title={`Manage User: ${restrictTarget?.full_name ?? ''}`}
      >
        <form onSubmit={handleSaveRestriction} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Account Status</label>
              <SelectInput
                value={nextStatus}
                onChange={(e) => setNextStatus(e.target.value as typeof nextStatus)}
              >
                <option value="ACTIVE">ACTIVE</option>
                <option value="RESTRICTED">RESTRICTED</option>
                <option value="SUSPENDED">SUSPENDED</option>
              </SelectInput>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">RBAC Role</label>
              <SelectInput
                value={nextRole}
                onChange={(e) => setNextRole(e.target.value as typeof nextRole)}
              >
                <option value="CUSTOMER">CUSTOMER</option>
                <option value="SUPPORT">SUPPORT</option>
                <option value="ADMIN">ADMIN</option>
              </SelectInput>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Audit Reason</label>
            <TextInput
              required
              value={auditReason}
              onChange={(e) => setAuditReason(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRestrictTarget(null)}>
              Cancel
            </Button>
            <Button type="submit">Apply & Log</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
