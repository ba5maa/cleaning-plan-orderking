import { describe, expect, it } from 'vitest';

// config.ts validates the environment at import; give it syntactically valid dummies for this unit test.
process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_ANON_KEY ??= 'x'.repeat(30);
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'y'.repeat(30);
const { isRecoveryToken } = await import('../src/routes/auth.js');

const jwt = (amr: unknown): string => `h.${Buffer.from(JSON.stringify({ amr })).toString('base64url')}.s`;
const NOW = 1_800_000_000;

describe('isRecoveryToken', () => {
  it('accepts a fresh email-link (otp/recovery) session', () => {
    expect(isRecoveryToken(jwt([{ method: 'otp', timestamp: NOW - 60 }]), NOW)).toBe(true);
    expect(isRecoveryToken(jwt([{ method: 'recovery', timestamp: NOW - 60 }]), NOW)).toBe(true);
  });
  it('refuses a normal password login', () => {
    expect(isRecoveryToken(jwt([{ method: 'password', timestamp: NOW }]), NOW)).toBe(false);
    expect(isRecoveryToken(jwt([{ method: 'otp', timestamp: NOW }, { method: 'password', timestamp: NOW }]), NOW)).toBe(false);
  });
  it('refuses stale, empty or malformed tokens', () => {
    expect(isRecoveryToken(jwt([{ method: 'otp', timestamp: NOW - 7200 }]), NOW)).toBe(false);
    expect(isRecoveryToken(jwt([]), NOW)).toBe(false);
    expect(isRecoveryToken('garbage', NOW)).toBe(false);
  });
});
