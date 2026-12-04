import React, { useCallback, useEffect, useState } from 'react';
import { Search, ArrowDownLeft, ArrowUpRight, RotateCcw } from 'lucide-react';
import { apiRequest, ApiClientError } from '../../lib/api.ts';
import { formatMinorUnits } from '../../shared/currency.ts';
import { TRANSACTION_CATEGORIES } from '../../shared/validation.ts';
import { formatDateTime, formatShortDate } from '../../lib/utils.ts';
import { useAuth } from '../../hooks/useAuth.tsx';
import type { BankAccount, LedgerEntry, LedgerTransaction } from '../../types/banking.ts';
import {
  AlertBanner,
  Button,
  EmptyState,
  Modal,
  SelectInput,
  StatusText,
  Surface,
  TextInput,
} from '../../components/ui/Primitives.tsx';

export function TransactionsPage({
  accounts,
  initialAccountId,
  inspectedTxId,
  onClearInspectedTx,
  onRefreshParent,
}: {
  accounts: BankAccount[];
  initialAccountId?: string;
  inspectedTxId: string | null;
  onClearInspectedTx: () => void;
  onRefreshParent: () => Promise<void>;
}) {
  const { hideBalances } = useAuth();
  const [items, setItems] = useState<LedgerTransaction[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  const [accountId, setAccountId] = useState(initialAccountId ?? '');
  const [search, setSearch] = useState('');
  const [txType, setTxType] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [category, setCategory] = useState('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [sortBy, setSortBy] = useState<'created_at' | 'amount_minor'>('created_at');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');

  // Detail modal state
  const [detail, setDetail] = useState<{
    transaction: LedgerTransaction;
    entries: LedgerEntry[];
  } | null>(null);
  const [reversing, setReversing] = useState(false);
  const [reverseReason, setReverseReason] = useState('Duplicate or customer-requested reversal');
  const [detailError, setDetailError] = useState<string | null>(null);

  useEffect(() => {
    if (initialAccountId) setAccountId(initialAccountId);
  }, [initialAccountId]);

  const loadTransactions = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: '15',
        sortBy,
        sortOrder,
        txType,
        status,
        category,
      });
      if (accountId) qs.set('accountId', accountId);
      if (search.trim()) qs.set('search', search.trim());
      if (fromDate) qs.set('from', fromDate);
      if (toDate) qs.set('to', toDate);
      const res = await apiRequest<{ items: LedgerTransaction[]; total: number }>(
        `/api/transactions?${qs.toString()}`
      );
      setItems(res.items);
      setTotal(res.total);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [page, accountId, search, txType, status, category, fromDate, toDate, sortBy, sortOrder]);

  useEffect(() => {
    void loadTransactions();
  }, [loadTransactions]);

  const openDetail = useCallback(async (txId: string) => {
    setDetailError(null);
    try {
      const res = await apiRequest<{ transaction: LedgerTransaction; entries: LedgerEntry[] }>(
        `/api/transactions/${txId}`
      );
      setDetail(res);
    } catch (err) {
      setDetailError(err instanceof ApiClientError ? err.message : 'Unable to load transaction.');
    }
  }, []);

  useEffect(() => {
    if (inspectedTxId) {
      void openDetail(inspectedTxId);
    }
  }, [inspectedTxId, openDetail]);

  const handleReverse = async () => {
    if (!detail) return;
    setDetailError(null);
    setReversing(true);
    try {
      await apiRequest(`/api/transactions/${detail.transaction.id}/reverse`, {
        method: 'POST',
        body: { reason: reverseReason },
      });
      await openDetail(detail.transaction.id);
      await loadTransactions();
      await onRefreshParent();
    } catch (err) {
      setDetailError(err instanceof ApiClientError ? err.message : 'Reversal failed.');
    } finally {
      setReversing(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / 15));

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
          Transaction History & Ledger Journal
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Search, filter, and inspect double-entry ledger postings. Completed entries are immutable; corrections use compensating reversals.
        </p>
      </div>

      {/* Filters */}
      <Surface className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="sm:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <TextInput
            aria-label="Search transactions"
            placeholder="Search description or TXN reference..."
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            className="pl-9"
          />
        </div>

        <SelectInput
          aria-label="Filter by account"
          value={accountId}
          onChange={(e) => {
            setPage(1);
            setAccountId(e.target.value);
          }}
        >
          <option value="">All Accounts</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.display_name} ({a.currency})
            </option>
          ))}
        </SelectInput>

        <SelectInput
          aria-label="Filter by type"
          value={txType}
          onChange={(e) => {
            setPage(1);
            setTxType(e.target.value);
          }}
        >
          <option value="ALL">All Types</option>
          <option value="DEPOSIT_SIM">Deposit Sim</option>
          <option value="WITHDRAWAL_SIM">Withdrawal Sim</option>
          <option value="PAYMENT_SIM">Payment Sim</option>
          <option value="INTERNAL_TRANSFER">Internal Transfer</option>
          <option value="REVERSAL">Reversal</option>
        </SelectInput>

        <SelectInput
          aria-label="Filter by status"
          value={status}
          onChange={(e) => {
            setPage(1);
            setStatus(e.target.value);
          }}
        >
          <option value="ALL">All Statuses</option>
          <option value="COMPLETED">Completed</option>
          <option value="REVERSED">Reversed</option>
          <option value="PENDING">Pending</option>
          <option value="FAILED">Failed</option>
        </SelectInput>

        <SelectInput
          aria-label="Filter by category"
          value={category}
          onChange={(e) => {
            setPage(1);
            setCategory(e.target.value);
          }}
        >
          <option value="ALL">All Categories</option>
          {TRANSACTION_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </SelectInput>

        <TextInput
          type="date"
          aria-label="Filter from date"
          value={fromDate}
          onChange={(e) => {
            setPage(1);
            setFromDate(e.target.value);
          }}
        />

        <div className="flex gap-2">
          <TextInput
            type="date"
            aria-label="Filter to date"
            value={toDate}
            onChange={(e) => {
              setPage(1);
              setToDate(e.target.value);
            }}
          />
          <SelectInput
            aria-label="Sort transactions"
            value={`${sortBy}:${sortOrder}`}
            onChange={(e) => {
              const [col, ord] = e.target.value.split(':');
              setSortBy(col as 'created_at' | 'amount_minor');
              setSortOrder(ord as 'asc' | 'desc');
            }}
          >
            <option value="created_at:desc">Newest</option>
            <option value="created_at:asc">Oldest</option>
            <option value="amount_minor:desc">Highest</option>
            <option value="amount_minor:asc">Lowest</option>
          </SelectInput>
        </div>
      </Surface>

      {/* Table */}
      <Surface className="overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-10 rounded-lg bg-slate-100 dark:bg-slate-800/60 animate-pulse"
              />
            ))}
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            title="No matching transactions"
            description="Try adjusting your search query, account selection, or category filter."
            actionLabel="Reset Filters"
            onAction={() => {
              setAccountId('');
              setSearch('');
              setTxType('ALL');
              setStatus('ALL');
              setCategory('ALL');
              setFromDate('');
              setToDate('');
            }}
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-6">Description</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Reference</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-6 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                  {items.map((tx) => {
                    const isCredit = tx.tx_type === 'DEPOSIT_SIM' || tx.tx_type === 'REFUND';
                    return (
                      <tr
                        key={tx.id}
                        onClick={() => void openDetail(tx.id)}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                      >
                        <td className="py-3.5 px-6">
                          <div className="flex items-center gap-2.5">
                            {isCredit ? (
                              <ArrowDownLeft className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            ) : (
                              <ArrowUpRight className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                            )}
                            <div className="min-w-0">
                              <p className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-[240px]">
                                {tx.description}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                {tx.account_name} · {tx.account_masked}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-xs font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {tx.tx_type.replace(/_/g, ' ')}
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
                          {formatMinorUnits(isCredit ? tx.amount_minor : -tx.amount_minor, tx.currency, {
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
            <div className="px-6 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>
                Showing {items.length} of {total} ledger transactions
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <span className="font-mono">
                  {page} / {totalPages}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          </>
        )}
      </Surface>

      {/* Transaction Detail & Double-Entry Ledger Inspector */}
      <Modal
        open={Boolean(detail)}
        onClose={() => {
          setDetail(null);
          onClearInspectedTx();
        }}
        title={detail?.transaction.reference ?? 'Transaction Details'}
        subtitle={detail ? `${detail.transaction.tx_type} · ${formatDateTime(detail.transaction.created_at)}` : undefined}
      >
        {detail && (
          <div className="space-y-5">
            {detailError && <AlertBanner type="error" message={detailError} />}
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <p className="text-slate-500 dark:text-slate-400">Description</p>
                <p className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                  {detail.transaction.description}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Status</p>
                <div className="mt-0.5">
                  <StatusText status={detail.transaction.status} />
                </div>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Amount</p>
                <p className="mt-0.5 font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                  {formatMinorUnits(detail.transaction.amount_minor, detail.transaction.currency)}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Category</p>
                <p className="mt-0.5 text-slate-900 dark:text-slate-100">{detail.transaction.category}</p>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
                Double-Entry Ledger Postings (Immutable)
              </p>
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="py-2 px-3 text-left">Account</th>
                      <th className="py-2 px-3 text-left">Entry</th>
                      <th className="py-2 px-3 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {detail.entries.map((entry) => (
                      <tr key={entry.id}>
                        <td className="py-2 px-3">
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            {entry.account_name}
                          </span>
                          <span className="ml-1.5 font-mono text-[11px] text-slate-500">
                            {entry.masked_number}
                          </span>
                        </td>
                        <td className="py-2 px-3 font-mono font-semibold">{entry.entry_type}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">
                          {formatMinorUnits(entry.amount_minor, entry.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {detail.transaction.status === 'COMPLETED' && detail.transaction.tx_type !== 'REVERSAL' && (
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Post Compensating Reversal
                </p>
                <TextInput
                  aria-label="Reversal reason"
                  value={reverseReason}
                  onChange={(e) => setReverseReason(e.target.value)}
                />
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={reversing}
                  onClick={handleReverse}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{reversing ? 'Posting Reversal...' : 'Reverse Transaction'}</span>
                </Button>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
