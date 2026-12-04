import React, { useState } from 'react';
import { Plus, Pencil, ArrowDownToLine, ArrowUpFromLine, Copy, Check } from 'lucide-react';
import { apiRequest, ApiClientError } from '../../lib/api.ts';
import { formatMinorUnits, parseMajorToMinor, SUPPORTED_CURRENCIES } from '../../shared/currency.ts';
import { ACCOUNT_TYPES, TRANSACTION_CATEGORIES } from '../../shared/validation.ts';
import { formatShortDate, generateIdempotencyKey } from '../../lib/utils.ts';
import { useAuth } from '../../hooks/useAuth.tsx';
import type { BankAccount } from '../../types/banking.ts';
import {
  AlertBanner,
  Button,
  FormField,
  Modal,
  SelectInput,
  StatusText,
  Surface,
  TextInput,
} from '../../components/ui/Primitives.tsx';

export function AccountsPage({
  accounts,
  onRefresh,
  onViewAccountTransactions,
  onViewAccountStatement,
}: {
  accounts: BankAccount[];
  onRefresh: () => Promise<void>;
  onViewAccountTransactions: (accountId: string) => void;
  onViewAccountStatement: (accountId: string) => void;
}) {
  const { hideBalances } = useAuth();
  const [createOpen, setCreateOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<BankAccount | null>(null);
  const [cashAction, setCashAction] = useState<{
    mode: 'deposit' | 'withdraw';
    account: BankAccount;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Create form
  const [displayName, setDisplayName] = useState('');
  const [accountType, setAccountType] = useState<'CURRENT' | 'SAVINGS' | 'WALLET'>('SAVINGS');
  const [currency, setCurrency] = useState<'USD' | 'EUR' | 'GBP' | 'KES'>('USD');

  // Cash action form
  const [amountInput, setAmountInput] = useState('250.00');
  const [cashDescription, setCashDescription] = useState('');
  const [cashCategory, setCashCategory] = useState('Income');
  const [idemKey, setIdemKey] = useState(() => generateIdempotencyKey());

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await apiRequest('/api/accounts', {
        method: 'POST',
        body: { displayName, accountType, currency },
      });
      setCreateOpen(false);
      setDisplayName('');
      setFeedback('New simulated account opened.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to create account.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget) return;
    setError(null);
    setSubmitting(true);
    try {
      await apiRequest(`/api/accounts/${renameTarget.id}`, {
        method: 'PATCH',
        body: { displayName },
      });
      setRenameTarget(null);
      setDisplayName('');
      setFeedback('Account display name updated.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to rename account.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCashSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cashAction) return;
    setError(null);
    setSubmitting(true);
    try {
      const amountMinor = parseMajorToMinor(amountInput, cashAction.account.currency);
      const endpoint =
        cashAction.mode === 'deposit' ? '/api/transactions/deposit' : '/api/transactions/withdraw';
      await apiRequest(endpoint, {
        method: 'POST',
        body: {
          accountId: cashAction.account.id,
          amountMinor,
          description:
            cashDescription.trim() ||
            (cashAction.mode === 'deposit' ? 'Simulated Deposit' : 'Simulated Withdrawal'),
          category: cashCategory,
          idempotencyKey: idemKey,
        },
      });
      setCashAction(null);
      setCashDescription('');
      setFeedback(
        cashAction.mode === 'deposit'
          ? 'Simulated deposit posted to double-entry ledger.'
          : 'Simulated withdrawal posted to double-entry ledger.'
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Transaction failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const copyCode = (code: string) => {
    void navigator.clipboard?.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 1800);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            Simulated Accounts
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            All account balances are derived and validated against immutable ledger entries.
          </p>
        </div>
        <Button onClick={() => { setError(null); setCreateOpen(true); }}>
          <Plus className="w-4 h-4" />
          <span>Open Simulated Account</span>
        </Button>
      </div>

      {feedback && <AlertBanner type="success" message={feedback} />}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {accounts.map((acc) => (
          <Surface key={acc.id} className="p-6 flex flex-col justify-between gap-5">
            <div>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {acc.account_type} · {acc.currency}
                  </p>
                  <div className="mt-1 flex items-center gap-2">
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {acc.display_name}
                    </h3>
                    <button
                      type="button"
                      aria-label={`Rename ${acc.display_name}`}
                      onClick={() => {
                        setRenameTarget(acc);
                        setDisplayName(acc.display_name);
                        setError(null);
                      }}
                      className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <StatusText status={acc.status} />
              </div>

              <div className="mt-5">
                <p className="text-xs text-slate-500 dark:text-slate-400">Current Balance</p>
                <p className="mt-1 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-slate-100">
                  {formatMinorUnits(acc.current_balance_minor, acc.currency, { masked: hideBalances })}
                </p>
                <p className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  Available: {formatMinorUnits(acc.available_balance_minor, acc.currency, { masked: hideBalances })}
                </p>
              </div>

              <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-1.5 text-xs text-slate-500 dark:text-slate-400">
                <div className="flex items-center justify-between">
                  <span>Masked Number</span>
                  <span className="font-mono">{acc.masked_number}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Internal Routing Code</span>
                  <button
                    type="button"
                    onClick={() => copyCode(acc.account_code)}
                    className="inline-flex items-center gap-1 font-mono text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    <span>{acc.account_code}</span>
                    {copiedCode === acc.account_code ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                  </button>
                </div>
                <div className="flex items-center justify-between">
                  <span>Opened</span>
                  <span>{formatShortDate(acc.created_at)}</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setError(null);
                  setIdemKey(generateIdempotencyKey());
                  setCashCategory('Income');
                  setCashDescription('Simulated Deposit');
                  setCashAction({ mode: 'deposit', account: acc });
                }}
              >
                <ArrowDownToLine className="w-3.5 h-3.5" />
                <span>Deposit</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setError(null);
                  setIdemKey(generateIdempotencyKey());
                  setCashCategory('Other');
                  setCashDescription('Simulated Withdrawal');
                  setCashAction({ mode: 'withdraw', account: acc });
                }}
              >
                <ArrowUpFromLine className="w-3.5 h-3.5" />
                <span>Withdraw</span>
              </Button>
              <Button variant="ghost" size="sm" onClick={() => onViewAccountTransactions(acc.id)}>
                Activity
              </Button>
              <Button variant="ghost" size="sm" onClick={() => onViewAccountStatement(acc.id)}>
                Statement
              </Button>
            </div>
          </Surface>
        ))}
      </div>

      {/* Create Simulated Account Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Open Simulated Account"
        subtitle="Creates a persistent simulated account backed by the double-entry ledger."
      >
        <form onSubmit={handleCreateAccount} className="space-y-4">
          {error && <AlertBanner type="error" message={error} />}
          <FormField label="Display Name" htmlFor="new-acc-name">
            <TextInput
              id="new-acc-name"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="e.g. Emergency Reserve"
            />
          </FormField>
          <div className="grid grid-cols-2 gap-4">
            <FormField label="Account Type" htmlFor="new-acc-type">
              <SelectInput
                id="new-acc-type"
                value={accountType}
                onChange={(e) => setAccountType(e.target.value as typeof accountType)}
              >
                {ACCOUNT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </SelectInput>
            </FormField>
            <FormField label="Currency" htmlFor="new-acc-curr">
              <SelectInput
                id="new-acc-curr"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as typeof currency)}
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </SelectInput>
            </FormField>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Creating...' : 'Create Account'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Rename Modal */}
      <Modal
        open={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
        title="Rename Account"
      >
        <form onSubmit={handleRename} className="space-y-4">
          {error && <AlertBanner type="error" message={error} />}
          <FormField label="New Display Name" htmlFor="rename-acc">
            <TextInput
              id="rename-acc"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRenameTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Saving...' : 'Save Name'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Deposit / Withdrawal Simulation Modal */}
      <Modal
        open={Boolean(cashAction)}
        onClose={() => setCashAction(null)}
        title={cashAction?.mode === 'deposit' ? 'Simulate Deposit' : 'Simulate Withdrawal'}
        subtitle={
          cashAction
            ? `${cashAction.account.display_name} (${cashAction.account.masked_number}) · ${cashAction.account.currency}`
            : undefined
        }
      >
        <form onSubmit={handleCashSubmit} className="space-y-4">
          {error && <AlertBanner type="error" message={error} />}
          <FormField
            label={`Amount (${cashAction?.account.currency ?? 'USD'})`}
            htmlFor="cash-amount"
            hint="Converted to integer minor units on the server."
          >
            <TextInput
              id="cash-amount"
              required
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              className="font-mono tabular-nums"
              placeholder="100.00"
            />
          </FormField>
          <FormField label="Description" htmlFor="cash-desc">
            <TextInput
              id="cash-desc"
              required
              value={cashDescription}
              onChange={(e) => setCashDescription(e.target.value)}
            />
          </FormField>
          <FormField label="Category" htmlFor="cash-cat">
            <SelectInput
              id="cash-cat"
              value={cashCategory}
              onChange={(e) => setCashCategory(e.target.value)}
            >
              {TRANSACTION_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </SelectInput>
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCashAction(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Posting Ledger...' : 'Confirm Simulation'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
