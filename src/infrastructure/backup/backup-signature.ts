import { AppError } from '../../core/domain/errors';
import {
  assertBackupPassphrase,
  BACKUP_KDF,
  BACKUP_KDF_ITERATIONS,
  BACKUP_SALT_BYTES,
  base64ToBytes,
  bytesToBase64,
} from './backup-crypto';

/**
 * Detached backup signature.
 *
 * The signature is a separate `.sig` JSON file created alongside the encrypted
 * backup. It is an HMAC-SHA256 over the exact backup content using a key
 * derived from the backup passphrase with PBKDF2-HMAC-SHA256, a fresh random
 * salt and a signature-only domain separator. Keeping the key derivation
 * independent from the encryption key means a signature can never be replayed
 * as ciphertext metadata; tampering with either file or using another
 * passphrase fails verification before any restore work starts.
 */
export const BACKUP_SIGNATURE_FORMAT = 'cajati-pos-backup-signature';
export const BACKUP_SIGNATURE_VERSION = 1;
export const BACKUP_SIGNATURE_ALGORITHM = 'HMAC-SHA256';
export const BACKUP_SIGNATURE_CONTEXT = 'cajati-pos-backup-signature-v1';
export const BACKUP_SIGNATURE_V2_VERSION = 2;
export const BACKUP_SIGNATURE_V2_ALGORITHM = 'Ed25519';
export const BACKUP_SIGNATURE_V2_CONTEXT = 'cajati-pos-backup-signature-v2';
export const MAX_BACKUP_SIGNATURE_CHARS = 8_192;

export interface BackupSignaturePayload {
  format: typeof BACKUP_SIGNATURE_FORMAT;
  version: typeof BACKUP_SIGNATURE_VERSION;
  algorithm: typeof BACKUP_SIGNATURE_ALGORITHM;
  kdf: typeof BACKUP_KDF;
  iterations: typeof BACKUP_KDF_ITERATIONS;
  salt: string;
  contentSha256: string;
  signature: string;
  signedAt: string;
}

/**
 * v2 signature is asymmetric: the backup is signed with an ephemeral Ed25519
 * key and the `.sig` file embeds its public key and SHA-256 fingerprint.
 * Verification needs no passphrase, so integrity can be checked without
 * exposing the backup secret.
 */
export interface BackupSignaturePayloadV2 {
  format: typeof BACKUP_SIGNATURE_FORMAT;
  version: typeof BACKUP_SIGNATURE_V2_VERSION;
  algorithm: typeof BACKUP_SIGNATURE_V2_ALGORITHM;
  publicKey: string;
  fingerprint: string;
  contentSha256: string;
  signature: string;
  signedAt: string;
}

const encoder = new TextEncoder();

function subtleCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new AppError(
      'BACKUP_NOT_AVAILABLE',
      'La criptografía web no está disponible en este entorno.',
    );
  }
  return subtle;
}

function arrayBufferOf(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function invalidSignature(): AppError {
  return new AppError(
    'INVALID_BACKUP_SIGNATURE',
    'La firma del respaldo no es válida o no corresponde al archivo.',
  );
}

function signatureV2Input(signedAt: string, content: string): Uint8Array {
  return encoder.encode(`${BACKUP_SIGNATURE_V2_CONTEXT}|${signedAt}|${content}`);
}

function parseSignatureV2(content: string): BackupSignaturePayloadV2 {
  if (
    typeof content !== 'string' ||
    content.length === 0 ||
    content.length > MAX_BACKUP_SIGNATURE_CHARS
  ) {
    throw invalidSignature();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw invalidSignature();
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw invalidSignature();
  }
  const candidate = parsed as Record<string, unknown>;
  if (
    candidate.format !== BACKUP_SIGNATURE_FORMAT ||
    candidate.version !== BACKUP_SIGNATURE_V2_VERSION ||
    candidate.algorithm !== BACKUP_SIGNATURE_V2_ALGORITHM ||
    typeof candidate.publicKey !== 'string' ||
    typeof candidate.fingerprint !== 'string' ||
    typeof candidate.contentSha256 !== 'string' ||
    typeof candidate.signature !== 'string' ||
    typeof candidate.signedAt !== 'string' ||
    candidate.signedAt.length > 64 ||
    Number.isNaN(new Date(candidate.signedAt).getTime())
  ) {
    throw invalidSignature();
  }
  const publicKey = base64ToBytes(candidate.publicKey);
  const fingerprint = base64ToBytes(candidate.fingerprint);
  const contentHash = base64ToBytes(candidate.contentSha256);
  const signature = base64ToBytes(candidate.signature);
  if (
    !publicKey ||
    publicKey.byteLength !== 32 ||
    !fingerprint ||
    fingerprint.byteLength !== 32 ||
    !contentHash ||
    contentHash.byteLength !== 32 ||
    !signature ||
    signature.byteLength !== 64
  ) {
    throw invalidSignature();
  }
  return candidate as unknown as BackupSignaturePayloadV2;
}

/** Creates a detached Ed25519 signature (v2 format). No secret is embedded. */
export async function createBackupSignatureV2(
  content: string,
  signedAt: Date,
): Promise<string> {
  if (typeof content !== 'string' || content.length === 0) {
    throw new AppError('INVALID_BACKUP', 'El respaldo está vacío.');
  }
  const subtle = subtleCrypto();
  const keyPair = await subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const publicKeyRaw = new Uint8Array(await subtle.exportKey('raw', keyPair.publicKey));
  if (publicKeyRaw.byteLength !== 32) {
    throw new AppError('BACKUP_CREATE_FAILED', 'No fue posible generar la firma del respaldo.');
  }
  const signedAtIso = signedAt.toISOString();
  const signatureRaw = await subtle.sign(
    'Ed25519',
    keyPair.privateKey,
    arrayBufferOf(signatureV2Input(signedAtIso, content)),
  );
  const fingerprintRaw = new Uint8Array(
    await subtle.digest('SHA-256', arrayBufferOf(publicKeyRaw)),
  );
  const payload: BackupSignaturePayloadV2 = {
    format: BACKUP_SIGNATURE_FORMAT,
    version: BACKUP_SIGNATURE_V2_VERSION,
    algorithm: BACKUP_SIGNATURE_V2_ALGORITHM,
    publicKey: bytesToBase64(publicKeyRaw),
    fingerprint: bytesToBase64(fingerprintRaw),
    contentSha256: await sha256Base64(content),
    signature: bytesToBase64(new Uint8Array(signatureRaw)),
    signedAt: signedAtIso,
  };
  return JSON.stringify(payload, null, 2);
}

/** Verifies a detached Ed25519 signature (v2). Requires no secret. */
export async function verifyBackupSignatureV2(
  backupContent: string,
  signatureContent: string,
): Promise<void> {
  const payload = parseSignatureV2(signatureContent);
  const subtle = subtleCrypto();
  const publicKeyRaw = base64ToBytes(payload.publicKey)!;
  const expectedFingerprint = new Uint8Array(
    await subtle.digest('SHA-256', arrayBufferOf(publicKeyRaw)),
  );
  if (bytesToBase64(expectedFingerprint) !== payload.fingerprint) {
    throw invalidSignature();
  }
  if ((await sha256Base64(backupContent)) !== payload.contentSha256) {
    throw invalidSignature();
  }
  try {
    const publicKey = await subtle.importKey(
      'raw',
      arrayBufferOf(publicKeyRaw),
      { name: 'Ed25519' },
      false,
      ['verify'],
    );
    const valid = await subtle.verify(
      'Ed25519',
      publicKey,
      arrayBufferOf(base64ToBytes(payload.signature)!),
      arrayBufferOf(signatureV2Input(payload.signedAt, backupContent)),
    );
    if (!valid) {
      throw invalidSignature();
    }
  } catch (caught) {
    if (caught instanceof AppError) {
      throw caught;
    }
    throw invalidSignature();
  }
}

async function deriveSigningKey(
  passphrase: string,
  salt: Uint8Array,
  usage: 'sign' | 'verify',
): Promise<CryptoKey> {
  const subtle = subtleCrypto();
  const baseKey = await subtle.importKey(
    'raw',
    arrayBufferOf(encoder.encode(passphrase)),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: arrayBufferOf(salt),
      iterations: BACKUP_KDF_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'HMAC', hash: 'SHA-256', length: 256 },
    false,
    [usage],
  );
}

function signatureInput(signedAt: string, content: string): Uint8Array {
  // Bind the envelope timestamp so editing any `.sig` metadata field fails
  // verification just like editing the backup itself.
  return encoder.encode(`${BACKUP_SIGNATURE_CONTEXT}|${signedAt}|${content}`);
}

async function sha256Base64(content: string): Promise<string> {
  const digest = await subtleCrypto().digest('SHA-256', arrayBufferOf(encoder.encode(content)));
  return bytesToBase64(new Uint8Array(digest));
}

export function backupSignatureFileNameFor(backupFileName: string): string {
  return `${backupFileName}.sig`;
}

export async function createBackupSignature(
  content: string,
  passphrase: string,
  signedAt: Date,
): Promise<string> {
  assertBackupPassphrase(passphrase);
  if (typeof content !== 'string' || content.length === 0) {
    throw new AppError('INVALID_BACKUP', 'El respaldo está vacío.');
  }
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(BACKUP_SALT_BYTES));
  const key = await deriveSigningKey(passphrase, salt, 'sign');
  const signedAtIso = signedAt.toISOString();
  const signature = await subtleCrypto().sign(
    'HMAC',
    key,
    arrayBufferOf(signatureInput(signedAtIso, content)),
  );
  const payload: BackupSignaturePayload = {
    format: BACKUP_SIGNATURE_FORMAT,
    version: BACKUP_SIGNATURE_VERSION,
    algorithm: BACKUP_SIGNATURE_ALGORITHM,
    kdf: BACKUP_KDF,
    iterations: BACKUP_KDF_ITERATIONS,
    salt: bytesToBase64(salt),
    contentSha256: await sha256Base64(content),
    signature: bytesToBase64(new Uint8Array(signature)),
    signedAt: signedAtIso,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseBackupSignatureContent(content: string): BackupSignaturePayload {
  if (
    typeof content !== 'string' ||
    content.length === 0 ||
    content.length > MAX_BACKUP_SIGNATURE_CHARS
  ) {
    throw invalidSignature();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw invalidSignature();
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw invalidSignature();
  }
  const candidate = parsed as Record<string, unknown>;
  if (
    candidate.format !== BACKUP_SIGNATURE_FORMAT ||
    candidate.version !== BACKUP_SIGNATURE_VERSION ||
    candidate.algorithm !== BACKUP_SIGNATURE_ALGORITHM ||
    candidate.kdf !== BACKUP_KDF ||
    candidate.iterations !== BACKUP_KDF_ITERATIONS ||
    typeof candidate.salt !== 'string' ||
    typeof candidate.contentSha256 !== 'string' ||
    typeof candidate.signature !== 'string' ||
    typeof candidate.signedAt !== 'string' ||
    candidate.signedAt.length > 64 ||
    Number.isNaN(new Date(candidate.signedAt).getTime())
  ) {
    throw invalidSignature();
  }
  const salt = base64ToBytes(candidate.salt);
  const contentHash = base64ToBytes(candidate.contentSha256);
  const signature = base64ToBytes(candidate.signature);
  if (
    !salt ||
    salt.byteLength !== BACKUP_SALT_BYTES ||
    !contentHash ||
    contentHash.byteLength !== 32 ||
    !signature ||
    signature.byteLength !== 32
  ) {
    throw invalidSignature();
  }
  return candidate as unknown as BackupSignaturePayload;
}

/**
 * Verifies a detached signature against the exact backup content. v2 Ed25519
 * signatures are self-contained and require no passphrase; legacy v1
 * HMAC-SHA256 signatures still require the passphrase. Missing passphrase and
 * invalid signature are reported with distinct stable codes so the UI can
 * explain what happened without leaking cryptographic details.
 */
export async function verifyBackupSignature(
  backupContent: string,
  signatureContent: string,
  passphrase: string | undefined,
): Promise<void> {
  let detectedVersion: unknown;
  try {
    detectedVersion = (JSON.parse(signatureContent) as Record<string, unknown> | null)?.version;
  } catch {
    detectedVersion = null;
  }
  if (detectedVersion === BACKUP_SIGNATURE_V2_VERSION) {
    await verifyBackupSignatureV2(backupContent, signatureContent);
    return;
  }
  if (typeof passphrase !== 'string' || passphrase.length === 0) {
    throw new AppError(
      'BACKUP_PASSPHRASE_REQUIRED',
      'La firma del respaldo requiere la contraseña. Ingresa la contraseña para restaurarlo.',
    );
  }
  const payload = parseBackupSignatureContent(signatureContent);
  if (passphrase.length > 200) {
    throw invalidSignature();
  }

  const expectedHash = await sha256Base64(backupContent);
  if (expectedHash !== payload.contentSha256) {
    // Keep the constant-shape decode even on hash mismatch so the error path
    // never depends on attacker-controlled timing of the HMAC check.
    throw invalidSignature();
  }

  try {
    const salt = base64ToBytes(payload.salt)!;
    const signature = base64ToBytes(payload.signature)!;
    const key = await deriveSigningKey(passphrase, salt, 'verify');
    const valid = await subtleCrypto().verify(
      'HMAC',
      key,
      arrayBufferOf(signature),
      arrayBufferOf(signatureInput(payload.signedAt, backupContent)),
    );
    if (!valid) {
      throw invalidSignature();
    }
  } catch (caught) {
    if (caught instanceof AppError) {
      throw caught;
    }
    throw invalidSignature();
  }
}
