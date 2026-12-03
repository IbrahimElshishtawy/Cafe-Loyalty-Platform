import {
  buildQrKeyring,
  resolveAndValidateQrEncryptionKey,
} from './qr.service';
import {
  decryptTokenWithKeyring,
  encryptToken,
  encryptTokenVersioned,
} from '../../common/utilities/crypto.util';
import { validateStartupEnvironment } from '../../config/configuration';
import {
  parseTrustProxySetting,
  resolveSwaggerExposure,
} from '../../main';

describe('AUD-011: resolveAndValidateQrEncryptionKey & Key Rotation', () => {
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

  it('supports versioned QR encryption and zero-downtime key rotation with legacy fallback', () => {
    const oldKey = '1aB2#cD3$eF4%gH5^iJ6&kL7*mN8(oP9)qR0';
    const newKey = '9fK2!xP7@mQ4#vL8$zR1%wN6^bT3&hJ5*yC0';

    const legacyCipher = encryptToken('cu_legacy_token', oldKey);
    const v1Cipher = encryptTokenVersioned('cu_v1_token', 'v1', oldKey);
    const v2Cipher = encryptTokenVersioned('cu_v2_token', 'v2', newKey);

    const { keyring } = buildQrKeyring('v2', newKey, `v1:${oldKey}`);
    expect(decryptTokenWithKeyring(legacyCipher, keyring)).toBe('cu_legacy_token');
    expect(decryptTokenWithKeyring(v1Cipher, keyring)).toBe('cu_v1_token');
    expect(decryptTokenWithKeyring(v2Cipher, keyring)).toBe('cu_v2_token');
  });
});

describe('AUD-012, AUD-014 & Production Startup Validation', () => {
  it('defaults TRUST_PROXY to false when unset or false/0', () => {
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

  it('AUD-014: disables Swagger in production by default and requires explicit flag + Basic Auth creds', () => {
    expect(resolveSwaggerExposure({ NODE_ENV: 'production' }).enabled).toBe(false);
    expect(
      resolveSwaggerExposure({ NODE_ENV: 'production', ENABLE_SWAGGER: 'true' })
        .enabled,
    ).toBe(false);
    const allowed = resolveSwaggerExposure({
      NODE_ENV: 'production',
      ENABLE_SWAGGER: 'true',
      SWAGGER_USER: 'admin',
      SWAGGER_PASSWORD: 'StrongPassword!123',
    });
    expect(allowed.enabled).toBe(true);
    expect(allowed.requireAuth).toBe(true);
  });

  it('eagerly rejects weak or identical JWT secrets in production startup validation', () => {
    const strongA = '9fK2!xP7@mQ4#vL8$zR1%wN6^bT3&hJ5*yC0';
    const strongB = '4xM8@pL2#kQ9$vN5%wR7^tB1&jH3*cZ6!fY0';
    const strongC = '7qW3#eR5$tY8%uI2^oP4&aS6*dF9!gH1@jK0';

    expect(() =>
      validateStartupEnvironment({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@host/db',
        JWT_ACCESS_SECRET: 'change-me-access-secret-min-32-chars',
        JWT_REFRESH_SECRET: strongB,
        QR_ENCRYPTION_KEY: strongC,
      }),
    ).toThrow(/forbidden in production/i);

    expect(() =>
      validateStartupEnvironment({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@host/db',
        JWT_ACCESS_SECRET: strongA,
        JWT_REFRESH_SECRET: strongA,
        QR_ENCRYPTION_KEY: strongC,
      }),
    ).toThrow(/distinct/i);

    expect(() =>
      validateStartupEnvironment({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@host/db',
        JWT_ACCESS_SECRET: strongA,
        JWT_REFRESH_SECRET: strongB,
        QR_ENCRYPTION_KEY: strongC,
      }),
    ).not.toThrow();
  });
});
