import type { SupportedCurrency } from '../shared/currency.ts';
import type { TransactionCategory, UserRole } from '../shared/validation.ts';

export interface SafeUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  status: string;
  emailVerified: boolean;
  mfaEnabled: boolean;
  kycStatus: string;
  avatarUrl: string | null;
  preferredCurrency: SupportedCurrency;
  preferredLanguage: string;
  preferredTheme: 'light' | 'dark' | 'system';
  createdAt: string;
}

export interface BankAccount {
  id: string;
  user_id: string;
  display_name: string;
  account_type: 'CURRENT' | 'SAVINGS' | 'WALLET';
  currency: SupportedCurrency;
  masked_number: string;
  account_code: string;
  current_balance_minor: number;
  available_balance_minor: number;
  status: 'ACTIVE' | 'FROZEN' | 'CLOSED';
  created_at: string;
  updated_at: string;
}

export interface LedgerTransaction {
  id: string;
  reference: string;
  user_id: string;
  primary_account_id: string;
  counterparty_account_id: string | null;
  tx_type: 'DEPOSIT_SIM' | 'WITHDRAWAL_SIM' | 'INTERNAL_TRANSFER' | 'PAYMENT_SIM' | 'REFUND' | 'REVERSAL';
  amount_minor: number;
  currency: SupportedCurrency;
  description: string;
  category: TransactionCategory | string;
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'CANCELLED' | 'REVERSED';
  related_tx_id: string | null;
  created_at: string;
  processed_at: string | null;
  account_name?: string;
  account_masked?: string;
}

export interface LedgerEntry {
  id: string;
  ledger_tx_id: string;
  account_id: string;
  entry_type: 'DEBIT' | 'CREDIT';
  amount_minor: number;
  currency: SupportedCurrency;
  balance_after_minor: number;
  created_at: string;
  account_name: string;
  masked_number: string;
  is_system: number;
}

export interface Beneficiary {
  id: string;
  user_id: string;
  display_name: string;
  beneficiary_type: 'INTERNAL_SIMULATED' | 'EXTERNAL_PLACEHOLDER';
  target_account_id: string | null;
  masked_account: string;
  provider_name: string;
  currency: SupportedCurrency;
  verification_status: 'SIMULATED_INTERNAL' | 'UNVERIFIED';
  created_at: string;
}

export interface VirtualCard {
  id: string;
  user_id: string;
  account_id: string;
  card_label: string;
  cardholder_name: string;
  masked_pan: string;
  last4: string;
  expiry_month: number;
  expiry_year: number;
  brand: string;
  status: 'ACTIVE' | 'FROZEN';
  daily_limit_minor: number;
  monthly_limit_minor: number;
  account_name: string;
  currency: SupportedCurrency;
  account_masked: string;
}

export interface NotificationItem {
  id: string;
  user_id: string;
  category: 'TRANSFER' | 'SECURITY' | 'TRANSACTION' | 'ACCOUNT';
  title: string;
  message: string;
  is_read: number;
  created_at: string;
}

export interface NotificationPreferences {
  transfer_alerts: number;
  security_alerts: number;
  statement_alerts: number;
  email_digest: number;
}

export interface AnalyticsSummary {
  currency: SupportedCurrency;
  days: number;
  totalIncomeMinor: number;
  totalExpenseMinor: number;
  totalTransfersMinor: number;
  netCashFlowMinor: number;
  previousPeriodIncomeMinor: number;
  previousPeriodExpenseMinor: number;
  pendingCount: number;
  pendingAmountMinor: number;
  byCategory: Array<{ category: string; amountMinor: number }>;
  monthlyCashFlow: Array<{ month: string; incomeMinor: number; expenseMinor: number }>;
  balanceTrend: Array<{ date: string; balanceMinor: number }>;
}

export interface StatementData {
  account: BankAccount;
  fromDate: string;
  toDate: string;
  openingBalanceMinor: number;
  closingBalanceMinor: number;
  totalCreditsMinor: number;
  totalDebitsMinor: number;
  generatedAt: string;
  ownerName: string;
  entries: Array<{
    createdAt: string;
    reference: string;
    description: string;
    category: string;
    entryType: 'DEBIT' | 'CREDIT';
    amountMinor: number;
    balanceAfterMinor: number;
  }>;
}

export interface IntegrationCapability {
  name: string;
  mode: 'simulated' | 'configured';
  requiresExternalCredentials: boolean;
  requiresRegulatedOnboarding: boolean;
  description: string;
  requiredEnvVars: string[];
}
