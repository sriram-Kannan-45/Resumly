import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret } from '../src/core/crypto/vault';

describe('crypto vault', () => {
  it('encrypts and decrypts API keys with AES-256-GCM + PBKDF2', async () => {
    const key = 'sk-super-secret-test-key-12345';
    const encrypted = await encryptSecret(key, 'my-strong-passphrase');
    expect(encrypted.ciphertextB64).not.toContain('sk-super-secret');
    expect(encrypted.algorithm).toBe('AES-GCM');

    const decrypted = await decryptSecret(encrypted, 'my-strong-passphrase');
    expect(decrypted).toBe(key);

    await expect(decryptSecret(encrypted, 'wrong-passphrase')).rejects.toThrow();
  });
});
