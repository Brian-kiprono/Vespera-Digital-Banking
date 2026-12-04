import crypto from 'node:crypto';
import dotenv from 'dotenv';

dotenv.config({ quiet: true });

let ephemeralSessionSecret: string | null = null;

export interface ServerConfig {
  port: number;
  nodeEnv: string;
  isProduction: boolean;
  appUrl: string;
  databaseUrl: string | null;
  sessionSecret: string;
  adminBootstrapPasscode: string | null;
  storageLocalDir: string;
  paymentProviderMode: 'simulated';
  bankingProviderMode: 'simulated';
  emailProviderMode: 'simulated';
  kycProviderMode: 'simulated';
}

export function getServerConfig(): ServerConfig {
  const isProduction =
    process.env.NODE_ENV === 'production' || process.argv.includes('--prod');

  let sessionSecret = (process.env.SESSION_SECRET || '').trim();
  if (!sessionSecret) {
    if (!ephemeralSessionSecret) {
      ephemeralSessionSecret = crypto.randomBytes(32).toString('hex');
    }
    sessionSecret = ephemeralSessionSecret;
  }

  const port = Number(process.env.PORT || 3000);
  if (!Number.isFinite(port) || port <= 0) {
    throw new Error('Invalid PORT configuration.');
  }

  const databaseUrl = (process.env.DATABASE_URL || '').trim() || null;
  const adminBootstrapPasscode =
    (process.env.ADMIN_BOOTSTRAP_PASSCODE || '').trim() || null;

  return {
    port,
    nodeEnv: isProduction ? 'production' : 'development',
    isProduction,
    appUrl: (process.env.APP_URL || `http://localhost:${port}`).trim(),
    databaseUrl,
    sessionSecret,
    adminBootstrapPasscode,
    storageLocalDir: (process.env.STORAGE_LOCAL_DIR || 'data/uploads').trim(),
    paymentProviderMode: 'simulated',
    bankingProviderMode: 'simulated',
    emailProviderMode: 'simulated',
    kycProviderMode: 'simulated',
  };
}
