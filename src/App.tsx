import React, { useCallback, useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './hooks/useAuth.tsx';
import { apiRequest, ApiClientError } from './lib/api.ts';
import { parseMajorToMinor } from './shared/currency.ts';
import { TRANSACTION_CATEGORIES } from './shared/validation.ts';
import { generateIdempotencyKey } from './lib/utils.ts';
import type {
  BankAccount,
  Beneficiary,
  LedgerTransaction,
  NotificationItem,
  NotificationPreferences,
  VirtualCard,
} from './types/banking.ts';
import { AppShell, type NavSection } from './components/layout/AppShell.tsx';
import { AuthViews } from './features/auth/AuthViews.tsx';
import { OverviewPage } from './features/dashboard/OverviewPage.tsx';
import { AccountsPage } from './features/accounts/AccountsPage.tsx';
import { TransactionsPage } from './features/transactions/TransactionsPage.tsx';
import { TransfersPage } from './features/transfers/TransfersPage.tsx';
import { CardsPage } from './features/cards/CardsPage.tsx';
import { BeneficiariesPage } from './features/beneficiaries/BeneficiariesPage.tsx';
import { AnalyticsPage } from './features/analytics/AnalyticsPage.tsx';
import { StatementsPage } from './features/statements/StatementsPage.tsx';
import { NotificationsPage } from './features/notifications/NotificationsPage.tsx';
import { SettingsPage } from './features/settings/SettingsPage.tsx';
import { AdminConsolePage } from './features/admin/AdminConsolePage.tsx';
import {
  AlertBanner,
  Button,
  FormField,
  Modal,
  SelectInput,
  TextInput,
  VesperaLogo,
} from './components/ui/Primitives.tsx';

function BankingWorkspace() {
  const { user, loading } = useAuth();
  const [section, setSection] = useState<NavSection>('overview');
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [transactions, setTransactions] = useState<LedgerTransaction[]>([]);
  const [beneficiaries, setBeneficiaries] = useState<Beneficiary[]>([]);
  const [cards, setCards] = useState<VirtualCard[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferences | null>(null);

  const [selectedAccountFilter, setSelectedAccountFilter] = useState<string | undefined>(undefined);
  const [inspectedTxId, setInspectedTxId] = useState<string | null>(null);
  const [onboardingVerifyToken, setOnboardingVerifyToken] = useState<string | null>(null);

  // Quick deposit modal from Overview
  const [depositModalOpen, setDepositModalOpen] = useState(false);
  const [depositAccountId, setDepositAccountId] = useState('');
  const [depositAmount, setDepositAmount] = useState('500.00');
  const [depositDescription, setDepositDescription] = useState('Simulated Funds Deposit');
  const [depositCategory, setDepositCategory] = useState('Income');
  const [depositIdemKey, setDepositIdemKey] = useState(() => generateIdempotencyKey());
  const [depositBusy, setDepositBusy] = useState(false);
  const [depositErr, setDepositErr] = useState<string | null>(null);

  const loadWorkspaceData = useCallback(async () => {
    if (!user) return;
    try {
      const [accRes, txRes, benRes, cardRes, notifRes] = await Promise.all([
        apiRequest<{ accounts: BankAccount[] }>('/api/accounts'),
        apiRequest<{ items: LedgerTransaction[] }>('/api/transactions?page=1&pageSize=25'),
        apiRequest<{ beneficiaries: Beneficiary[] }>('/api/beneficiaries'),
        apiRequest<{ cards: VirtualCard[] }>('/api/cards'),
        apiRequest<{ notifications: NotificationItem[]; preferences: NotificationPreferences | null }>(
          '/api/notifications'
        ),
      ]);
      setAccounts(accRes.accounts);
      setTransactions(txRes.items);
      setBeneficiaries(benRes.beneficiaries);
      setCards(cardRes.cards);
      setNotifications(notifRes.notifications);
      setNotifPrefs(notifRes.preferences);
      if (!depositAccountId && accRes.accounts[0]) {
        setDepositAccountId(accRes.accounts[0].id);
      }
    } catch {
      // Handled gracefully by individual views
    }
  }, [user, depositAccountId]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-[#0B0F19] gap-3">
        <VesperaLogo className="w-9 h-9" />
        <p className="text-xs text-slate-500 dark:text-slate-400">Initializing secure session...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthViews
        onRegisteredOnboarding={(token) => {
          setOnboardingVerifyToken(token);
          setSection('overview');
        }}
      />
    );
  }

  const unreadCount = notifications.filter((n) => n.is_read === 0).length;

  const handleQuickDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = accounts.find((a) => a.id === depositAccountId) ?? accounts[0];
    if (!target) return;
    setDepositErr(null);
    setDepositBusy(true);
    try {
      const amountMinor = parseMajorToMinor(depositAmount, target.currency);
      await apiRequest('/api/transactions/deposit', {
        method: 'POST',
        body: {
          accountId: target.id,
          amountMinor,
          description: depositDescription.trim() || 'Simulated Deposit',
          category: depositCategory,
          idempotencyKey: depositIdemKey,
        },
      });
      setDepositModalOpen(false);
      setDepositIdemKey(generateIdempotencyKey());
      await loadWorkspaceData();
    } catch (err) {
      setDepositErr(err instanceof ApiClientError ? err.message : 'Deposit failed.');
    } finally {
      setDepositBusy(false);
    }
  };

  return (
    <>
      <AppShell
        activeSection={section}
        onNavigate={(next) => {
          setSelectedAccountFilter(undefined);
          setSection(next);
        }}
        unreadCount={unreadCount}
      >
        {section === 'overview' && (
          <OverviewPage
            accounts={accounts}
            transactions={transactions}
            onNavigate={setSection}
            onOpenDepositModal={() => {
              setDepositErr(null);
              setDepositIdemKey(generateIdempotencyKey());
              if (!depositAccountId && accounts[0]) setDepositAccountId(accounts[0].id);
              setDepositModalOpen(true);
            }}
            onInspectTransaction={(txId) => {
              setInspectedTxId(txId);
              setSection('transactions');
            }}
            onboardingVerifyToken={onboardingVerifyToken}
            onDismissOnboarding={() => setOnboardingVerifyToken(null)}
          />
        )}

        {section === 'accounts' && (
          <AccountsPage
            accounts={accounts}
            onRefresh={loadWorkspaceData}
            onViewAccountTransactions={(id) => {
              setSelectedAccountFilter(id);
              setSection('transactions');
            }}
            onViewAccountStatement={(id) => {
              setSelectedAccountFilter(id);
              setSection('statements');
            }}
          />
        )}

        {section === 'transactions' && (
          <TransactionsPage
            accounts={accounts}
            initialAccountId={selectedAccountFilter}
            inspectedTxId={inspectedTxId}
            onClearInspectedTx={() => setInspectedTxId(null)}
            onRefreshParent={loadWorkspaceData}
          />
        )}

        {section === 'transfers' && (
          <TransfersPage
            accounts={accounts}
            beneficiaries={beneficiaries}
            onTransferComplete={loadWorkspaceData}
          />
        )}

        {section === 'cards' && (
          <CardsPage cards={cards} transactions={transactions} onRefresh={loadWorkspaceData} />
        )}

        {section === 'beneficiaries' && (
          <BeneficiariesPage
            beneficiaries={beneficiaries}
            onRefresh={loadWorkspaceData}
            onStartTransfer={() => setSection('transfers')}
          />
        )}

        {section === 'analytics' && <AnalyticsPage />}

        {section === 'statements' && (
          <StatementsPage accounts={accounts} initialAccountId={selectedAccountFilter} />
        )}

        {section === 'notifications' && (
          <NotificationsPage
            notifications={notifications}
            preferences={notifPrefs}
            onRefresh={loadWorkspaceData}
          />
        )}

        {section === 'settings' && <SettingsPage />}

        {section === 'admin' && (user.role === 'ADMIN' || user.role === 'SUPPORT') && (
          <AdminConsolePage />
        )}
      </AppShell>

      {/* Quick Simulated Deposit Modal */}
      <Modal
        open={depositModalOpen}
        onClose={() => setDepositModalOpen(false)}
        title="Simulate Account Deposit"
        subtitle="Posts a balanced double-entry credit from the simulated clearing account."
      >
        <form onSubmit={handleQuickDeposit} className="space-y-4">
          {depositErr && <AlertBanner type="error" message={depositErr} />}
          <FormField label="Target Account" htmlFor="q-dep-acc">
            <SelectInput
              id="q-dep-acc"
              value={depositAccountId || accounts[0]?.id || ''}
              onChange={(e) => setDepositAccountId(e.target.value)}
            >
              {accounts
                .filter((a) => a.status === 'ACTIVE')
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.display_name} ({a.masked_number}) · {a.currency}
                  </option>
                ))}
            </SelectInput>
          </FormField>
          <FormField label="Amount" htmlFor="q-dep-amt">
            <TextInput
              id="q-dep-amt"
              required
              value={depositAmount}
              onChange={(e) => setDepositAmount(e.target.value)}
              className="font-mono tabular-nums"
            />
          </FormField>
          <FormField label="Description" htmlFor="q-dep-desc">
            <TextInput
              id="q-dep-desc"
              required
              value={depositDescription}
              onChange={(e) => setDepositDescription(e.target.value)}
            />
          </FormField>
          <FormField label="Category" htmlFor="q-dep-cat">
            <SelectInput
              id="q-dep-cat"
              value={depositCategory}
              onChange={(e) => setDepositCategory(e.target.value)}
            >
              {TRANSACTION_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </SelectInput>
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setDepositModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={depositBusy}>
              {depositBusy ? 'Posting...' : 'Post Simulated Deposit'}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BankingWorkspace />
    </AuthProvider>
  );
}
