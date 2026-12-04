import { describe, expect, it } from 'vitest';
import { formatMinorUnits, parseMajorToMinor } from '../../src/shared/currency.ts';
import { passwordSchema, registerSchema, internalTransferSchema } from '../../src/shared/validation.ts';
import { generateBase32Secret, generateTotpCode, verifyTotpCode } from '../../src/server/auth/authService.ts';

describe('Currency minor-unit precision & formatting', () => {
  it('converts decimal strings to exact integer minor units without IEEE-754 drift', () => {
    expect(parseMajorToMinor('19.99', 'USD')).toBe(1999);
    expect(parseMajorToMinor('0.01', 'USD')).toBe(1);
    expect(parseMajorToMinor('1000', 'EUR')).toBe(100000);
    expect(parseMajorToMinor('250.5', 'GBP')).toBe(25050);
  });

  it('rejects zero, negative, or malformed currency amounts', () => {
    expect(() => parseMajorToMinor('0', 'USD')).toThrow();
    expect(() => parseMajorToMinor('-10.00', 'USD')).toThrow();
    expect(() => parseMajorToMinor('12.345', 'USD')).toThrow();
    expect(() => parseMajorToMinor('abc', 'USD')).toThrow();
  });

  it('formats minor units consistently and supports balance masking', () => {
    expect(formatMinorUnits(125050, 'USD')).toBe('$1,250.50');
    expect(formatMinorUnits(-5005, 'EUR', { showSign: true })).toBe('-€50.05');
    expect(formatMinorUnits(50000, 'KES')).toBe('KES 500.00');
    expect(formatMinorUnits(125050, 'USD', { masked: true })).toBe('$ ••••••');
  });
});

describe('Validation contracts', () => {
  it('enforces strong password rules', () => {
    expect(passwordSchema.safeParse('weak').success).toBe(false);
    expect(passwordSchema.safeParse('StrongPass#2026').success).toBe(true);
  });

  it('requires password confirmation and terms acceptance on registration', () => {
    const invalid = registerSchema.safeParse({
      fullName: 'Test User',
      email: 'test@example.com',
      password: 'StrongPass#2026',
      confirmPassword: 'Mismatch#2026',
      acceptTerms: true,
    });
    expect(invalid.success).toBe(false);
  });

  it('prevents same-account internal transfers at schema level', () => {
    const res = internalTransferSchema.safeParse({
      sourceAccountId: 'acc-1',
      destinationAccountId: 'acc-1',
      amountMinor: 5000,
      idempotencyKey: 'idem-key-1234',
    });
    expect(res.success).toBe(false);
  });
});

describe('TOTP MFA verification', () => {
  it('generates and verifies valid 6-digit RFC 6238 TOTP codes', () => {
    const secret = generateBase32Secret();
    const code = generateTotpCode(secret);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotpCode(secret, code)).toBe(true);
    expect(verifyTotpCode(secret, '000000')).toBe(code === '000000');
  });
});
