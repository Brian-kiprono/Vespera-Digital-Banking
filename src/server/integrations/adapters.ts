import { getServerConfig } from '../config/env.ts';

export interface ProviderStatus {
  name: string;
  mode: 'simulated' | 'configured';
  requiresExternalCredentials: boolean;
  requiresRegulatedOnboarding: boolean;
  description: string;
  requiredEnvVars: string[];
}

export interface PaymentProvider {
  readonly mode: 'simulated' | 'configured';
  initiateExternalPayout(params: {
    reference: string;
    amountMinor: number;
    currency: string;
    destinationMasked: string;
  }): Promise<{ accepted: boolean; reason?: string; externalRef?: string }>;
}

export interface BankingProvider {
  readonly mode: 'simulated' | 'configured';
  syncExternalAccountBalances(userId: string): Promise<{ supported: boolean; message: string }>;
}

export interface IdentityVerificationProvider {
  readonly mode: 'simulated' | 'configured';
  getVerificationStatus(): { status: 'SIMULATED_UNVERIFIED'; regulatedKycActive: boolean; note: string };
}

export interface NotificationProvider {
  readonly mode: 'simulated' | 'configured';
  deliverEmail(params: { to: string; subject: string; text: string }): Promise<{ sent: boolean; channel: string; note: string }>;
}

class SimulatedPaymentProvider implements PaymentProvider {
  public readonly mode = 'simulated' as const;

  async initiateExternalPayout(): Promise<{ accepted: boolean; reason: string }> {
    return {
      accepted: false,
      reason:
        'External bank/mobile-money rails (M-Pesa Daraja / ACH / SEPA) are disabled in simulation mode until regulated provider credentials are configured.',
    };
  }
}

class SimulatedBankingProvider implements BankingProvider {
  public readonly mode = 'simulated' as const;

  async syncExternalAccountBalances(): Promise<{ supported: boolean; message: string }> {
    return {
      supported: false,
      message: 'Open Banking synchronization requires regulated aggregator credentials (Plaid/TrueLayer/Mono).',
    };
  }
}

class SimulatedIdentityProvider implements IdentityVerificationProvider {
  public readonly mode = 'simulated' as const;

  getVerificationStatus() {
    return {
      status: 'SIMULATED_UNVERIFIED' as const,
      regulatedKycActive: false,
      note: 'Demonstration profile only. No genuine KYC/AML identity verification has been performed.',
    };
  }
}

class SimulatedNotificationProvider implements NotificationProvider {
  public readonly mode = 'simulated' as const;

  async deliverEmail(): Promise<{ sent: boolean; channel: string; note: string }> {
    return {
      sent: false,
      channel: 'IN_APP_ONLY',
      note: 'SMTP/email delivery provider is not configured; alert recorded in-app only.',
    };
  }
}

export const paymentProvider: PaymentProvider = new SimulatedPaymentProvider();
export const bankingProvider: BankingProvider = new SimulatedBankingProvider();
export const identityProvider: IdentityVerificationProvider = new SimulatedIdentityProvider();
export const notificationProvider: NotificationProvider = new SimulatedNotificationProvider();

export function getIntegrationCapabilities(): ProviderStatus[] {
  const cfg = getServerConfig();
  return [
    {
      name: 'Internal Double-Entry Ledger',
      mode: 'configured',
      requiresExternalCredentials: false,
      requiresRegulatedOnboarding: false,
      description: 'Active locally with atomic ACID transactions, integer minor units, and idempotency keys.',
      requiredEnvVars: [],
    },
    {
      name: 'External Payment Rails (M-Pesa Daraja / ACH / Card Issuing)',
      mode: cfg.paymentProviderMode,
      requiresExternalCredentials: true,
      requiresRegulatedOnboarding: true,
      description: 'Disabled until licensed payment processor / Daraja API credentials are provisioned.',
      requiredEnvVars: ['MPESA_CONSUMER_KEY', 'MPESA_CONSUMER_SECRET', 'MPESA_SHORTCODE', 'MPESA_PASSKEY'],
    },
    {
      name: 'Open Banking Account Sync',
      mode: cfg.bankingProviderMode,
      requiresExternalCredentials: true,
      requiresRegulatedOnboarding: true,
      description: 'Adapter interface ready for regulated bank aggregation APIs.',
      requiredEnvVars: ['OPEN_BANKING_CLIENT_ID', 'OPEN_BANKING_SECRET'],
    },
    {
      name: 'Email Delivery (SMTP / Resend)',
      mode: cfg.emailProviderMode,
      requiresExternalCredentials: true,
      requiresRegulatedOnboarding: false,
      description: 'In-app notifications active; outbound email requires SMTP or transactional email credentials.',
      requiredEnvVars: ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS'],
    },
    {
      name: 'Regulated Identity Verification (KYC)',
      mode: cfg.kycProviderMode,
      requiresExternalCredentials: true,
      requiresRegulatedOnboarding: true,
      description: 'Accounts are clearly marked as simulated demonstration profiles; no real KYC is claimed.',
      requiredEnvVars: ['KYC_PROVIDER_API_KEY'],
    },
  ];
}
