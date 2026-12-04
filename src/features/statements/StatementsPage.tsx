import React, { useCallback, useEffect, useState } from 'react';
import { FileDown, FileSpreadsheet } from 'lucide-react';
import { apiDownloadFile, apiRequest, ApiClientError } from '../../lib/api.ts';
import { formatMinorUnits } from '../../shared/currency.ts';
import { formatShortDate } from '../../lib/utils.ts';
import { useAuth } from '../../hooks/useAuth.tsx';
import type { BankAccount, StatementData } from '../../types/banking.ts';
import {
  AlertBanner,
  Button,
  EmptyState,
  FormField,
  SelectInput,
  Surface,
  TextInput,
} from '../../components/ui/Primitives.tsx';

export function StatementsPage({
  accounts,
  initialAccountId,
}: {
  accounts: BankAccount[];
  initialAccountId?: string;
}) {
  const { hideBalances } = useAuth();
  const [accountId, setAccountId] = useState(initialAccountId || accounts[0]?.id || '');
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - 90);
    return d.toISOString().slice(0, 10);
  });
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));

  const [statement, setStatement] = useState<StatementData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialAccountId) setAccountId(initialAccountId);
    else if (!accountId && accounts[0]) setAccountId(accounts[0].id);
  }, [initialAccountId, accounts, accountId]);

  const loadStatement = useCallback(async () => {
    if (!accountId) return;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ accountId, from: fromDate, to: toDate, format: 'json' });
      const data = await apiRequest<StatementData>(`/api/statements?${qs.toString()}`);
      setStatement(data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load statement.');
    } finally {
      setLoading(false);
    }
  }, [accountId, fromDate, toDate]);

  useEffect(() => {
    void loadStatement();
  }, [loadStatement]);

  const handleDownload = async (format: 'pdf' | 'csv') => {
    if (!accountId) return;
    const qs = new URLSearchParams({ accountId, from: fromDate, to: toDate, format });
    await apiDownloadFile(
      `/api/statements?${qs.toString()}`,
      `vespera-statement-${fromDate}-to-${toDate}.${format}`
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            Account Statements
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Server-reconciled ledger statements clearly marked as simulated demonstration records.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => void handleDownload('csv')} disabled={!statement}>
            <FileSpreadsheet className="w-4 h-4" />
            <span>Export CSV</span>
          </Button>
          <Button size="sm" onClick={() => void handleDownload('pdf')} disabled={!statement}>
            <FileDown className="w-4 h-4" />
            <span>Download PDF</span>
          </Button>
        </div>
      </div>

      <Surface className="p-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
        <FormField label="Account" htmlFor="stmt-account">
          <SelectInput
            id="stmt-account"
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.display_name} ({a.masked_number}) · {a.currency}
              </option>
            ))}
          </SelectInput>
        </FormField>
        <FormField label="From Date" htmlFor="stmt-from">
          <TextInput
            id="stmt-from"
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
          />
        </FormField>
        <FormField label="To Date" htmlFor="stmt-to">
          <TextInput
            id="stmt-to"
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
          />
        </FormField>
      </Surface>

      {error && <AlertBanner type="error" message={error} />}

      {loading ? (
        <Surface className="p-8 text-center text-xs text-slate-500">
          Reconciling ledger entries...
        </Surface>
      ) : statement ? (
        <Surface className="overflow-hidden">
          <div className="p-6 border-b border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                  DEMONSTRATION RECORD — SIMULATED ACCOUNT STATEMENT
                </p>
                <h3 className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
                  {statement.account.display_name} ({statement.account.masked_number})
                </h3>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                {statement.fromDate} → {statement.toDate}
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Opening Balance</p>
                <p className="mt-1 font-mono tabular-nums text-base font-semibold">
                  {formatMinorUnits(statement.openingBalanceMinor, statement.account.currency, {
                    masked: hideBalances,
                  })}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Total Credits</p>
                <p className="mt-1 font-mono tabular-nums text-base font-semibold text-emerald-700 dark:text-emerald-400">
                  {formatMinorUnits(statement.totalCreditsMinor, statement.account.currency, {
                    masked: hideBalances,
                  })}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Total Debits</p>
                <p className="mt-1 font-mono tabular-nums text-base font-semibold">
                  {formatMinorUnits(statement.totalDebitsMinor, statement.account.currency, {
                    masked: hideBalances,
                  })}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Closing Balance</p>
                <p className="mt-1 font-mono tabular-nums text-base font-semibold">
                  {formatMinorUnits(statement.closingBalanceMinor, statement.account.currency, {
                    masked: hideBalances,
                  })}
                </p>
              </div>
            </div>
          </div>

          {statement.entries.length === 0 ? (
            <EmptyState
              title="No ledger entries in selected period"
              description="Select an earlier start date or post simulated activity to populate this statement."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-6">Date</th>
                    <th className="py-3 px-4">Reference</th>
                    <th className="py-3 px-4">Description</th>
                    <th className="py-3 px-4">Entry</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="py-3 px-6 text-right">Balance After</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {statement.entries.map((entry, idx) => (
                    <tr key={`${entry.reference}-${idx}`}>
                      <td className="py-3 px-6 whitespace-nowrap text-slate-500">
                        {formatShortDate(entry.createdAt)}
                      </td>
                      <td className="py-3 px-4 font-mono whitespace-nowrap text-slate-600 dark:text-slate-400">
                        {entry.reference}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                        {entry.description}
                      </td>
                      <td className="py-3 px-4 font-mono">{entry.entryType}</td>
                      <td
                        className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${
                          entry.entryType === 'CREDIT'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {formatMinorUnits(
                          entry.entryType === 'CREDIT' ? entry.amountMinor : -entry.amountMinor,
                          statement.account.currency,
                          { showSign: true, masked: hideBalances }
                        )}
                      </td>
                      <td className="py-3 px-6 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {formatMinorUnits(entry.balanceAfterMinor, statement.account.currency, {
                          masked: hideBalances,
                        })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Surface>
      ) : null}
    </div>
  );
}
