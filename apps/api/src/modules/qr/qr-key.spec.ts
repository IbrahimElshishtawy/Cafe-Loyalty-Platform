import { resolveAndValidateQrEncryptionKey } from './qr.service';
import { parseTrustProxySetting } from '../../main';

describe('AUD-011: resolveAndValidateQrEncryptionKey', () => {
  it('throws when QR_ENCRYPTION_KEY is missing or empty', () => {
    expect(() => resolveAndValidateQrEncryptionKey(undefined, 'production')).toThrow(
      /required/i,
    );
    expect(() => resolveAndValidateQrEncryptionKey('   ', 'development')).toThrow(
      /required/i,
    );
  });

  it('throws when key is shorter than 32 characters', () => {
    expect(() =>
      resolveAndValidateQrEncryptionKey('short-key-12345', 'production'),
    ).toThrow(/at least 32 characters/i);
  });

  it('rejects weak placeholder or low-entropy keys in production without leaking the key', () => {
    const placeholder = 'change-me-qr-encryption-key-min-32-chars-prod';
    expect(() =>
      resolveAndValidateQrEncryptionKey(placeholder, 'production'),
    ).toThrow(/forbidden in production/i);
    try {
      resolveAndValidateQrEncryptionKey(placeholder, 'production');
    } catch (err: any) {
      expect(err.message).not.toContain(placeholder);
    }

    const lowEntropy = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    expect(() =>
      resolveAndValidateQrEncryptionKey(lowEntropy, 'production'),
    ).toThrow(/entropy/i);
  });

  it('accepts a strong high-entropy key in production', () => {
    const strongKey = '9fK2!xP7@mQ4#vL8$zR1%wN6^bT3&hJ5*yC0';
    expect(resolveAndValidateQrEncryptionKey(strongKey, 'production')).toBe(
      strongKey,
    );
  });
});

describe('AUD-012: parseTrustProxySetting', () => {
  it('defaults to false when unset or false/0', () => {
    expect(parseTrustProxySetting(undefined)).toBe(false);
    expect(parseTrustProxySetting('false')).toBe(false);
    expect(parseTrustProxySetting('0')).toBe(false);
  });

  it('parses numeric hop counts, true -> 1, and named subnets', () => {
    expect(parseTrustProxySetting('true')).toBe(1);
    expect(parseTrustProxySetting('1')).toBe(1);
    expect(parseTrustProxySetting('2')).toBe(2);
    expect(parseTrustProxySetting('loopback')).toBe('loopback');
  });
});
