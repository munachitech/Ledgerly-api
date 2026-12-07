import { describe, it, expect } from 'vitest';
import { encryptSecret, decryptSecret } from '../../src/utils/secretBox';

const KEY = 'a'.repeat(64);

describe('secretBox', () => {
  it('round-trips a secret', () => {
    expect(decryptSecret(encryptSecret('sk_test_123', KEY), KEY)).toBe('sk_test_123');
  });
  it('never stores the plaintext and differs on every encryption', () => {
    const a = encryptSecret('sk_test_123', KEY);
    const b = encryptSecret('sk_test_123', KEY);
    expect(a).not.toContain('sk_test_123');
    expect(a).not.toBe(b);
  });
  it('fails if the ciphertext is tampered with or the key is wrong', () => {
    const enc = encryptSecret('sk_test_123', KEY);
    const parts = enc.split('.');
    parts[2] = Buffer.from('tampered').toString('base64');
    expect(() => decryptSecret(parts.join('.'), KEY)).toThrow();
    expect(() => decryptSecret(enc, 'b'.repeat(64))).toThrow();
  });
  it('rejects a key of the wrong length', () => {
    expect(() => encryptSecret('x', 'abcd')).toThrow(/32 bytes/);
  });
});
