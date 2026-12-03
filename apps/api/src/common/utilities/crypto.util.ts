import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'crypto';

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function generateSecureToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

function deriveAesKey(secret: string): Buffer {
  return createHash('sha256').update(secret).digest();
}

export function encryptToken(plaintext: string, secret: string): string {
  const key = deriveAesKey(secret);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${authTag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptToken(ciphertext: string, secret: string): string {
  const parts = ciphertext.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted token format');
  }
  const [ivB64, tagB64, dataB64] = parts;
  const key = deriveAesKey(secret);
  const decipher = createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(ivB64, 'base64url'),
  );
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64url')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

/**
 * Versioned encryption format supporting zero-downtime key rotation:
 *   v:<keyId>:<iv>.<authTag>.<ciphertext>
 */
export function encryptTokenVersioned(
  plaintext: string,
  keyId: string,
  secret: string,
): string {
  const safeKeyId = keyId.trim() || 'v1';
  return `v:${safeKeyId}:${encryptToken(plaintext, secret)}`;
}

/**
 * Decrypts both versioned (`v:<keyId>:<iv>.<tag>.<data>`) and legacy unversioned
 * (`<iv>.<tag>.<data>`) ciphertexts using the configured keyring (active + previous keys).
 */
export function decryptTokenWithKeyring(
  ciphertext: string,
  keyring: Map<string, string>,
): string {
  if (ciphertext.startsWith('v:')) {
    const firstSep = ciphertext.indexOf(':', 2);
    if (firstSep === -1) {
      throw new Error('Invalid versioned encrypted token format');
    }
    const keyId = ciphertext.slice(2, firstSep);
    const payload = ciphertext.slice(firstSep + 1);
    const secret = keyring.get(keyId);
    if (secret) {
      return decryptToken(payload, secret);
    }
    // Fallback: try all available keys in case keyId alias changed
    for (const candidate of keyring.values()) {
      try {
        return decryptToken(payload, candidate);
      } catch {
        // continue trying remaining keys
      }
    }
    throw new Error(`Unable to decrypt token for key version "${keyId}"`);
  }

  // Legacy unversioned ciphertext: try active key first, then previous keys
  for (const candidate of keyring.values()) {
    try {
      return decryptToken(ciphertext, candidate);
    } catch {
      // continue trying remaining keys
    }
  }
  throw new Error('Unable to decrypt token with configured keyring');
}
