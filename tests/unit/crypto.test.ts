import { beforeEach, describe, expect, it } from 'vitest';
import { decryptPrivateNotes, encryptPrivateNotes } from '@/lib/crypto/encryption';
import {
  hashAcceptedAnswers,
  normalizeAnswer,
  verifyAnswerHash,
} from '@/lib/crypto/verification-hash';

describe('Crypto helpers', () => {
  beforeEach(() => {
    process.env.DATA_ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  });

  it('encrypts and decrypts private notes with unique random IVs', () => {
    const plaintext = 'Corgi sticker inside lid, blue tips, 7X9 etched on bottom.';
    const c1 = encryptPrivateNotes(plaintext);
    const c2 = encryptPrivateNotes(plaintext);

    expect(c1).not.toBe(c2);
    expect(c1).not.toContain(plaintext);
    expect(decryptPrivateNotes(c1)).toBe(plaintext);
    expect(decryptPrivateNotes(c2)).toBe(plaintext);
  });

  it('throws on tampered ciphertext or invalid DATA_ENCRYPTION_KEY', () => {
    const encrypted = encryptPrivateNotes('Secret wallet contents');
    const parts = encrypted.split(':');
    const tampered = `${parts[0]}:${parts[1]}:AAAA${parts[2].slice(4)}`;
    expect(() => decryptPrivateNotes(tampered)).toThrow();

    process.env.DATA_ENCRYPTION_KEY = 'too-short';
    expect(() => encryptPrivateNotes('Should fail')).toThrow(/DATA_ENCRYPTION_KEY/);
  });

  it('normalizes answers and validates salted scrypt hashes in constant time', () => {
    expect(normalizeAnswer('  Corgi!  ')).toBe('corgi');
    expect(normalizeAnswer('Blue-Ear  Tips?')).toBe('blue ear tips');

    const { salt, accepted_hashes } = hashAcceptedAnswers(['Corgi', 'Corgi dog']);
    expect(accepted_hashes.every((h) => !h.includes('corgi'))).toBe(true);

    expect(verifyAnswerHash('  CORGI! ', salt, accepted_hashes)).toBe(true);
    expect(verifyAnswerHash('corgi-dog', salt, accepted_hashes)).toBe(true);
    expect(verifyAnswerHash('tabby cat', salt, accepted_hashes)).toBe(false);
  });
});
