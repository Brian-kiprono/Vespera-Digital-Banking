import React, { useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  AreaChart,
  Area,
  Legend,
} from 'recharts';
import { apiRequest } from '../../lib/api.ts';
import { formatMinorUnits, SUPPORTED_CURRENCIES, type SupportedCurrency } from '../../shared/currency.ts';
import { useAuth } from '../../hooks/useAuth.tsx';
import type { AnalyticsSummary } from '../../types/banking.ts';
import { EmptyState, SelectInput, Surface } from '../../components/ui/Primitives.tsx';

export function AnalyticsPage() {
  const { user, hideBalances } = useAuth();
  const [days, setDays] = useState(90);
  const [currency, setCurrency] = useState<SupportedCurrency>(user?.preferredCurrency ?? 'USD');
  const [data, setData] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    apiRequest<AnalyticsSummary>(`/api/analytics?days=${days}&currency=${currency}`)
      .then(setData)
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [days, currency]);

  const cashFlowChart =
    data?.monthlyCashFlow.map((m) => ({
      month: m.month,
      Income: Number((m.incomeMinor / 100).toFixed(2)),
      Expenses: Number((m.expenseMinor / 100).toFixed(2)),
    })) ?? [];

  const balanceChart =
    data?.balanceTrend.map((b) => ({
      date: b.date,
      Balance: Number((b.balanceMinor / 100).toFixed(2)),
    })) ?? [];

  const totalCategorySpend =
    data?.byCategory.reduce((sum, c) => sum + c.amountMinor, 0) ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            Financial Analytics & Cash Flow
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Calculated exclusively from settled ledger transactions (excludes failed, cancelled, and pending items).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg">
            {[30, 90, 180, 365].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  days === d
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {d}d
              </button>
            ))}
          </div>

          <SelectInput
            aria-label="Analytics currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value as SupportedCurrency)}
            className="w-28"
          >
            {SUPPORTED_CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </SelectInput>
        </div>
      </div>

      {/* Period Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Surface className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Money Received ({days}d)</p>
          <p className="mt-2 font-mono tabular-nums text-2xl font-semibold text-emerald-700 dark:text-emerald-400">
            {formatMinorUnits(data?.totalIncomeMinor ?? 0, currency, { masked: hideBalances })}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Prior {days}d: {formatMinorUnits(data?.previousPeriodIncomeMinor ?? 0, currency, { masked: hideBalances })}
          </p>
        </Surface>

        <Surface className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Money Spent ({days}d)</p>
          <p className="mt-2 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-slate-100">
            {formatMinorUnits(data?.totalExpenseMinor ?? 0, currency, { masked: hideBalances })}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Prior {days}d: {formatMinorUnits(data?.previousPeriodExpenseMinor ?? 0, currency, { masked: hideBalances })}
          </p>
        </Surface>

        <Surface className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Net Cash Flow</p>
          <p
            className={`mt-2 font-mono tabular-nums text-2xl font-semibold ${
              (data?.netCashFlowMinor ?? 0) >= 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-red-700 dark:text-red-400'
            }`}
          >
            {formatMinorUnits(data?.netCashFlowMinor ?? 0, currency, {
              showSign: true,
              masked: hideBalances,
            })}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Internal transfers: {formatMinorUnits(data?.totalTransfersMinor ?? 0, currency, { masked: hideBalances })}
          </p>
        </Surface>

        <Surface className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Pending Activity</p>
          <p className="mt-2 font-mono tabular-nums text-2xl font-semibold text-amber-700 dark:text-amber-400">
            {formatMinorUnits(data?.pendingAmountMinor ?? 0, currency, { masked: hideBalances })}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {data?.pendingCount ?? 0} pending / processing items
          </p>
        </Surface>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Surface className="lg:col-span-7 p-6">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Monthly Income vs. Expenses ({currency})
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            Aggregated by settled calendar month
          </p>
          {loading ? (
            <div className="h-72 bg-slate-100 dark:bg-slate-800/50 rounded-lg animate-pulse" />
          ) : cashFlowChart.length === 0 ? (
            <EmptyState
              title="No cash flow data in this range"
              description="Adjust the currency filter or date window to view settled income and spending."
            />
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={cashFlowChart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      border: '1px solid #1e293b',
                      borderRadius: '8px',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="Income" fill="#16a34a" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Expenses" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Surface>

        <Surface className="lg:col-span-5 p-6">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Spending by Category
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            Share of settled payments and withdrawals
          </p>
          {loading ? (
            <div className="h-72 bg-slate-100 dark:bg-slate-800/50 rounded-lg animate-pulse" />
          ) : !data || data.byCategory.length === 0 ? (
            <EmptyState
              title="No spending categories recorded"
              description="Completed payments and withdrawals will break down by category here."
            />
          ) : (
            <div className="space-y-3.5">
              {data.byCategory.map((item) => {
                const pct =
                  totalCategorySpend > 0
                    ? Math.round((item.amountMinor / totalCategorySpend) * 100)
                    : 0;
                return (
                  <div key={item.category} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {item.category}
                      </span>
                      <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {formatMinorUnits(item.amountMinor, currency, { masked: hideBalances })} · {pct}%
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-indigo-600 dark:bg-indigo-500 rounded-full"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Surface>
      </div>

      {/* Balance Trend */}
      <Surface className="p-6">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Cumulative Ledger Balance ({currency})
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
          Daily closing balance across all {currency} accounts
        </p>
        {balanceChart.length === 0 ? (
          <EmptyState
            title="No balance checkpoints in range"
            description="Select another currency or simulate transactions to inspect balance progression."
          />
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={balanceChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip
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
                  dataKey="Balance"
                  stroke="#4f46e5"
                  fill="#4f46e5"
                  fillOpacity={0.14}
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </Surface>
    </div>
  );
}
