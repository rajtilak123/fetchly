import 'server-only';
import crypto from 'node:crypto';

const KEY_LENGTH = 32;

/**
 * Normalizes a verification answer for deterministic salted scrypt hashing:
 * trim, lowercase, replace basic punctuation with spaces, collapse whitespace.
 */
export function normalizeAnswer(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[.,\-_!?'":;()[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function generateVerificationSalt(): string {
  return crypto.randomBytes(16).toString('hex');
}

export function hashAnswer(answer: string, salt: string): string {
  const normalized = normalizeAnswer(answer);
  return crypto.scryptSync(normalized, salt, KEY_LENGTH).toString('hex');
}

export function hashAcceptedAnswers(acceptedAnswers: string[]): {
  salt: string;
  accepted_hashes: string[];
} {
  const salt = generateVerificationSalt();
  const seen = new Set<string>();
  const accepted_hashes: string[] = [];

  for (const variant of acceptedAnswers) {
    const normalized = normalizeAnswer(variant);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    accepted_hashes.push(crypto.scryptSync(normalized, salt, KEY_LENGTH).toString('hex'));
  }

  if (accepted_hashes.length === 0) {
    throw new Error('At least one non-empty accepted answer is required');
  }

  return { salt, accepted_hashes };
}

/**
 * Verifies a claimant answer against stored salted scrypt hashes using constant-time comparison.
 */
export function verifyAnswerHash(
  claimantAnswer: string,
  salt: string,
  acceptedHashes: string[],
): boolean {
  const normalized = normalizeAnswer(claimantAnswer);
  if (!normalized || acceptedHashes.length === 0) return false;

  const candidateBuf = crypto.scryptSync(normalized, salt, KEY_LENGTH);

  for (const storedHex of acceptedHashes) {
    const storedBuf = Buffer.from(storedHex, 'hex');
    if (storedBuf.length === candidateBuf.length && crypto.timingSafeEqual(candidateBuf, storedBuf)) {
      return true;
    }
  }

  return false;
}
