import {
  decryptToken,
  encryptToken,
  generateSecureToken,
  sha256,
} from './crypto.util';

describe('crypto.util', () => {
  const secret = 'test-secret-key-for-aes-256-gcm-encryption';

  it('produces deterministic SHA-256 hex digests', () => {
    const a = sha256('br_sample_token');
    const b = sha256('br_sample_token');
    const c = sha256('br_other_token');
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toHaveLength(64);
  });

  it('generates high-entropy unique opaque tokens', () => {
    const t1 = generateSecureToken(24);
    const t2 = generateSecureToken(24);
    expect(t1).not.toBe(t2);
    expect(t1.length).toBeGreaterThanOrEqual(32);
  });

  it('encrypts and decrypts tokens with AES-256-GCM and rejects tampering', () => {
    const raw = `cu_${generateSecureToken(24)}`;
    const encrypted = encryptToken(raw, secret);
    expect(encrypted).not.toContain(raw);
    expect(decryptToken(encrypted, secret)).toBe(raw);

    // Tampering with ciphertext must throw
    const tampered = `${encrypted.slice(0, -2)}AA`;
    expect(() => decryptToken(tampered, secret)).toThrow();
  });
});
