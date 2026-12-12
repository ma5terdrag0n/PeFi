import crypto from 'node:crypto';
import { BrokerApiError } from './types.js';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/**
 * Extracts a Base32 TOTP secret from either a raw secret string or an `otpauth://` URI,
 * normalizing whitespace, hyphens, casing, and padding.
 */
export function normalizeTotpSecret(rawSecret: string): string {
  let candidate = rawSecret.trim();
  if (!candidate) {
    throw new BrokerApiError('upstox', 'Upstox TOTP secret cannot be empty.');
  }

  if (candidate.toLowerCase().startsWith('otpauth://')) {
    try {
      const parsed = new URL(candidate);
      const uriSecret = parsed.searchParams.get('secret')?.trim();
      if (!uriSecret) {
        throw new BrokerApiError('upstox', 'otpauth:// URI does not contain a secret parameter.');
      }
      candidate = uriSecret;
    } catch (err) {
      if (err instanceof BrokerApiError) throw err;
      throw new BrokerApiError('upstox', 'Invalid otpauth:// URI for TOTP secret.');
    }
  }

  const normalized = candidate.replace(/[\s-]+/g, '').replace(/=+$/g, '').toUpperCase();
  if (!normalized || !/^[A-Z2-7]+$/.test(normalized)) {
    throw new BrokerApiError(
      'upstox',
      'Invalid TOTP secret. Please provide a valid Base32 secret (A-Z, 2-7).'
    );
  }

  // Ensure the Base32 string decodes to at least 1 byte.
  decodeBase32(normalized);
  return normalized;
}

export function decodeBase32(input: string): Buffer {
  const clean = input.replace(/[\s-]+/g, '').replace(/=+$/g, '').toUpperCase();
  if (!clean) {
    throw new BrokerApiError('upstox', 'TOTP secret cannot be empty.');
  }

  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) {
      throw new BrokerApiError(
        'upstox',
        'Invalid TOTP secret. Please provide a valid Base32 secret (A-Z, 2-7).'
      );
    }
    value = (value << 5) | idx;
    bits += 5;

    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  if (bytes.length === 0) {
    throw new BrokerApiError('upstox', 'TOTP secret is too short.');
  }

  return Buffer.from(bytes);
}

/**
 * Generates a 6-digit RFC 6238 TOTP code (HMAC-SHA1, 30-second step).
 */
export function generateTotp(secret: string, timestampMs = Date.now(), stepSeconds = 30): string {
  const key = decodeBase32(secret);
  const counter = Math.floor(timestampMs / 1000 / stepSeconds);

  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter));

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  return String(binary % 1_000_000).padStart(6, '0');
}
