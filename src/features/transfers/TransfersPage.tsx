import React, { useMemo, useState } from 'react';
import { Send, CheckCircle2, Lock, ArrowRight, RotateCcw } from 'lucide-react';
import { apiRequest, ApiClientError } from '../../lib/api.ts';
import { formatMinorUnits, parseMajorToMinor } from '../../shared/currency.ts';
import { formatDateTime, generateIdempotencyKey } from '../../lib/utils.ts';
import { useAuth } from '../../hooks/useAuth.tsx';
import type { BankAccount, Beneficiary, LedgerTransaction } from '../../types/banking.ts';
import {
  AlertBanner,
  Button,
  FormField,
  SelectInput,
  StatusText,
  Surface,
  TextInput,
} from '../../components/ui/Primitives.tsx';

export function TransfersPage({
  accounts,
  beneficiaries,
  onTransferComplete,
}: {
  accounts: BankAccount[];
  beneficiaries: Beneficiary[];
  onTransferComplete: () => Promise<void>;
}) {
  const { hideBalances } = useAuth();
  const [railTab, setRailTab] = useState<'internal' | 'external'>('internal');
  const [step, setStep] = useState<'form' | 'review' | 'receipt'>('form');

  const [sourceAccountId, setSourceAccountId] = useState(accounts[0]?.id ?? '');
  const [destinationAccountId, setDestinationAccountId] = useState('');
  const [amountInput, setAmountInput] = useState('150.00');
  const [description, setDescription] = useState('Internal funds allocation');
  const [idemKey, setIdemKey] = useState(() => generateIdempotencyKey());

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{
    transaction: LedgerTransaction;
    sourceAccount: BankAccount;
    destinationAccount: BankAccount;
  } | null>(null);

  const sourceAccount = accounts.find((a) => a.id === sourceAccountId) ?? accounts[0];

  // Eligible destinations: user's other active accounts of same currency + registered internal simulated beneficiaries
  const destinationOptions = useMemo(() => {
    if (!sourceAccount) return [];
    const own = accounts
      .filter(
        (a) =>
          a.id !== sourceAccount.id &&
          a.currency === sourceAccount.currency &&
          a.status === 'ACTIVE'
      )
      .map((a) => ({
        id: a.id,
        label: `${a.display_name} (${a.masked_number}) — Your ${a.account_type}`,
      }));

    const internalBens = beneficiaries
      .filter(
        (b) =>
          b.beneficiary_type === 'INTERNAL_SIMULATED' &&
          b.target_account_id &&
          b.currency === sourceAccount.currency
      )
      .map((b) => ({
        id: b.target_account_id!,
        label: `${b.display_name} (${b.masked_account}) — Simulated Beneficiary`,
      }));

    return [...own, ...internalBens];
  }, [accounts, beneficiaries, sourceAccount]);

  const effectiveDestId =
    destinationOptions.find((d) => d.id === destinationAccountId)?.id ??
    destinationOptions[0]?.id ??
    '';

  const handleReview = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!sourceAccount) {
      setError('No active source account available.');
      return;
    }
    if (!effectiveDestId) {
      setError('Select a valid same-currency destination account or internal simulated beneficiary.');
      return;
    }
    try {
      const minor = parseMajorToMinor(amountInput, sourceAccount.currency);
      if (minor > sourceAccount.available_balance_minor) {
        setError('Insufficient available balance in source account.');
        return;
      }
      setStep('review');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid amount.');
    }
  };

  const handleConfirmTransfer = async () => {
    if (!sourceAccount || !effectiveDestId) return;
    setError(null);
    setSubmitting(true);
    try {
      const amountMinor = parseMajorToMinor(amountInput, sourceAccount.currency);
      const res = await apiRequest<{
        transaction: LedgerTransaction;
        sourceAccount: BankAccount;
        destinationAccount: BankAccount;
      }>('/api/transfers/internal', {
        method: 'POST',
        body: {
          sourceAccountId: sourceAccount.id,
          destinationAccountId: effectiveDestId,
          amountMinor,
          description: description.trim() || 'Internal transfer',
          idempotencyKey: idemKey,
        },
      });
      setReceipt(res);
      setStep('receipt');
      await onTransferComplete();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Transfer could not be processed.');
    } finally {
      setSubmitting(false);
    }
  };

  const resetWizard = () => {
    setReceipt(null);
    setStep('form');
    setIdemKey(generateIdempotencyKey());
    setError(null);
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            Money Transfers
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Atomic server-side double-entry transfers with currency matching and idempotency keys.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setRailTab('internal')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              railTab === 'internal'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Internal Simulated
          </button>
          <button
            type="button"
            onClick={() => setRailTab('external')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              railTab === 'external'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            External Rails
          </button>
        </div>
      </div>

      {railTab === 'external' ? (
        <Surface className="p-6 space-y-4">
          <div className="flex items-center gap-2.5 text-amber-700 dark:text-amber-400">
            <Lock className="w-4 h-4" />
            <h3 className="text-sm font-semibold">External Payment Rails Disabled in Simulation</h3>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Outward bank-to-bank wires (ACH / SEPA / SWIFT) and mobile money payouts (M-Pesa Daraja API) require regulated payment processor onboarding and private server-side API credentials. Vespera never fabricates external settlement confirmations.
          </p>
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 text-xs space-y-1.5">
            <p className="font-semibold text-slate-900 dark:text-slate-100">
              Configured Adapter Interfaces Ready:
            </p>
            <p className="text-slate-600 dark:text-slate-400 font-mono">
              PaymentProvider · BankingProvider · IdentityVerificationProvider
            </p>
            <p className="text-slate-500 dark:text-slate-400">
              To enable real payouts later, supply licensed provider credentials in server environment variables and implement the provider adapter in <span className="font-mono">src/server/integrations/adapters.ts</span>.
            </p>
          </div>
        </Surface>
      ) : (
        <Surface className="p-6">
          {error && (
            <div className="mb-4">
              <AlertBanner type="error" message={error} />
            </div>
          )}

          {step === 'form' && (
            <form onSubmit={handleReview} className="space-y-5">
              <FormField label="From Account" htmlFor="tr-source">
                <SelectInput
                  id="tr-source"
                  value={sourceAccount?.id ?? ''}
                  onChange={(e) => {
                    setSourceAccountId(e.target.value);
                    setDestinationAccountId('');
                  }}
                >
                  {accounts
                    .filter((a) => a.status === 'ACTIVE')
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.display_name} ({a.masked_number}) —{' '}
                        {formatMinorUnits(a.available_balance_minor, a.currency, {
                          masked: hideBalances,
                        })}
                      </option>
                    ))}
                </SelectInput>
              </FormField>

              <FormField
                label="To Destination Account / Internal Beneficiary"
                htmlFor="tr-dest"
                hint="Currency must match source account. Add external-user internal accounts on the Beneficiaries tab."
              >
                <SelectInput
                  id="tr-dest"
                  value={effectiveDestId}
                  onChange={(e) => setDestinationAccountId(e.target.value)}
                >
                  {destinationOptions.length === 0 ? (
                    <option value="">No matching same-currency destination accounts</option>
                  ) : (
                    destinationOptions.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.label}
                      </option>
                    ))
                  )}
                </SelectInput>
              </FormField>

              <div className="grid sm:grid-cols-2 gap-4">
                <FormField
                  label={`Transfer Amount (${sourceAccount?.currency ?? 'USD'})`}
                  htmlFor="tr-amount"
                >
                  <TextInput
                    id="tr-amount"
                    required
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    className="font-mono tabular-nums"
                  />
                </FormField>
                <FormField label="Reference Note" htmlFor="tr-desc">
                  <TextInput
                    id="tr-desc"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    maxLength={140}
                  />
                </FormField>
              </div>

              <div className="flex justify-end">
                <Button type="submit" disabled={destinationOptions.length === 0}>
                  <span>Review Transfer</span>
                  <ArrowRight className="w-4 h-4" />
                </Button>
              </div>
            </form>
          )}

          {step === 'review' && sourceAccount && (
            <div className="space-y-5">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Review Simulated Transfer
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Verify source, recipient, and settlement amount before posting to the double-entry ledger.
                </p>
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg text-sm">
                <div className="p-3.5 flex justify-between">
                  <span className="text-slate-500">From</span>
                  <span className="font-medium">
                    {sourceAccount.display_name} ({sourceAccount.masked_number})
                  </span>
                </div>
                <div className="p-3.5 flex justify-between">
                  <span className="text-slate-500">To</span>
                  <span className="font-medium">
                    {destinationOptions.find((d) => d.id === effectiveDestId)?.label}
                  </span>
                </div>
                <div className="p-3.5 flex justify-between">
                  <span className="text-slate-500">Amount</span>
                  <span className="font-mono tabular-nums font-semibold">
                    {formatMinorUnits(
                      parseMajorToMinor(amountInput, sourceAccount.currency),
                      sourceAccount.currency
                    )}
                  </span>
                </div>
                <div className="p-3.5 flex justify-between">
                  <span className="text-slate-500">Description</span>
                  <span>{description || 'Internal transfer'}</span>
                </div>
                <div className="p-3.5 flex justify-between text-xs">
                  <span className="text-slate-500">Idempotency Key</span>
                  <span className="font-mono text-slate-500">{idemKey.slice(0, 18)}...</span>
                </div>
              </div>

              <div className="flex justify-between gap-3">
                <Button variant="secondary" onClick={() => setStep('form')} disabled={submitting}>
                  Back
                </Button>
                <Button onClick={handleConfirmTransfer} disabled={submitting}>
                  <Send className="w-4 h-4" />
                  <span>{submitting ? 'Executing Atomic Transfer...' : 'Confirm & Execute'}</span>
                </Button>
              </div>
            </div>
          )}

          {step === 'receipt' && receipt && (
            <div className="space-y-5">
              <div className="flex items-center gap-3 text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-6 h-6" />
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Transfer Confirmed & Settled
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Reference: <span className="font-mono">{receipt.transaction.reference}</span>
                  </p>
                </div>
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg text-sm">
                <div className="p-3.5 flex justify-between">
                  <span className="text-slate-500">Status</span>
                  <StatusText status={receipt.transaction.status} />
                </div>
                <div className="p-3.5 flex justify-between">
                  <span className="text-slate-500">Amount Settled</span>
                  <span className="font-mono tabular-nums font-semibold">
                    {formatMinorUnits(receipt.transaction.amount_minor, receipt.transaction.currency)}
                  </span>
                </div>
                <div className="p-3.5 flex justify-between">
                  <span className="text-slate-500">Source New Balance</span>
                  <span className="font-mono tabular-nums">
                    {formatMinorUnits(
                      receipt.sourceAccount.current_balance_minor,
                      receipt.sourceAccount.currency
                    )}
                  </span>
                </div>
                <div className="p-3.5 flex justify-between">
                  <span className="text-slate-500">Timestamp</span>
                  <span className="text-xs">{formatDateTime(receipt.transaction.created_at)}</span>
                </div>
              </div>

              <Button variant="secondary" onClick={resetWizard}>
                <RotateCcw className="w-4 h-4" />
                <span>Start Another Transfer</span>
              </Button>
            </div>
          )}
        </Surface>
      )}
    </div>
  );
}
