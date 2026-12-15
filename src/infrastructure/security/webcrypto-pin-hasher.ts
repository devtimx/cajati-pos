import type { PinHasher } from '../../core/ports/security';

const ALGORITHM = 'pbkdf2-sha256';
const ITERATIONS = 120_000;
const KEY_BITS = 256;
const SALT_BYTES = 16;

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function fromHex(value: string): Uint8Array<ArrayBuffer> {
  if (value.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(value)) {
    throw new Error('Hex inválido.');
  }
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

async function derive(
  pin: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<Uint8Array> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(pin),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    keyMaterial,
    KEY_BITS,
  );
  return new Uint8Array(bits);
}

/** Constant-time comparison so PIN verification does not leak timing. */
function timingSafeEqual(left: Uint8Array, right: Uint8Array): boolean {
  let mismatch = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    mismatch |= (left[index] ?? 0) ^ (right[index] ?? 0);
  }
  return mismatch === 0;
}

/**
 * PBKDF2-SHA256 PIN hasher backed by WebCrypto, available in browsers, Node
 * and Tauri's WebView. The stored format is
 * `pbkdf2-sha256$<iterations>$<saltHex>$<hashHex>`.
 */
export class WebCryptoPinHasher implements PinHasher {
  constructor(private readonly iterations = ITERATIONS) {}

  async hash(pin: string): Promise<string> {
    const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
    const hash = await derive(pin, salt, this.iterations);
    return `${ALGORITHM}$${this.iterations}$${toHex(salt)}$${toHex(hash)}`;
  }

  async verify(pin: string, storedHash: string): Promise<boolean> {
    const parts = storedHash.split('$');
    if (parts.length !== 4 || parts[0] !== ALGORITHM) {
      return false;
    }
    const iterations = Number(parts[1]);
    if (!Number.isSafeInteger(iterations) || iterations < 10_000) {
      return false;
    }

    try {
      const salt = fromHex(parts[2]!);
      const expected = fromHex(parts[3]!);
      const actual = await derive(pin, salt, iterations);
      return timingSafeEqual(actual, expected);
    } catch {
      return false;
    }
  }
}
