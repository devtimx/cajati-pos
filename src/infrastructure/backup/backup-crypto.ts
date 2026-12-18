import { AppError } from '../../core/domain/errors';

/**
 * Shared backup encryption used by every adapter (Tauri, web OPFS and demo).
 *
 * - Key derivation: PBKDF2-HMAC-SHA256 with a random 16-byte salt per backup.
 * - Cipher: AES-256-GCM with a random 12-byte IV and authenticated metadata
 *   (format, context and header fields) as additional data. Tampering with the
 *   envelope header or ciphertext fails authentication just like a wrong
 *   passphrase, so callers never get a partial restore.
 */
export const BACKUP_ENCRYPTION_CIPHER = 'AES-256-GCM';
export const BACKUP_KDF = 'PBKDF2-HMAC-SHA256';
export const BACKUP_KDF_ITERATIONS = 600_000;
export const BACKUP_SALT_BYTES = 16;
export const BACKUP_IV_BYTES = 12;
export const BACKUP_DEK_BYTES = 32;
export const MIN_BACKUP_PASSPHRASE_CHARS = 8;
export const MAX_BACKUP_PASSPHRASE_CHARS = 200;
/** Bounds untrusted base64 input before decoding to bytes. */
export const MAX_ENCRYPTED_CIPHERTEXT_CHARS = 27_000_000;

export interface EncryptedBackupPayload {
  cipher: typeof BACKUP_ENCRYPTION_CIPHER;
  kdf: typeof BACKUP_KDF;
  iterations: typeof BACKUP_KDF_ITERATIONS;
  salt: string;
  iv: string;
  ciphertext: string;
}

/** Wraps the random data-encryption key with one derived key (password or recovery code). */
export interface KeyWrapV3 {
  kdf: typeof BACKUP_KDF;
  iterations: typeof BACKUP_KDF_ITERATIONS;
  salt: string;
  iv: string;
  wrappedKey: string;
}

/**
 * v3 envelope: a random 256-bit DEK encrypts the payload and is wrapped twice,
 * once with a key derived from the passphrase and once with a key derived from
 * the generated recovery code. Either secret restores the backup, while the
 * passphrase is never stored and the recovery code can be kept offline.
 */
export interface EncryptedBackupPayloadV3 {
  cipher: typeof BACKUP_ENCRYPTION_CIPHER;
  kdf: typeof BACKUP_KDF;
  iterations: typeof BACKUP_KDF_ITERATIONS;
  iv: string;
  ciphertext: string;
  passphraseWrap: KeyWrapV3;
  recoveryWrap: KeyWrapV3;
}

export const RECOVERY_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const RECOVERY_CODE_LENGTH = 32;
const RECOVERY_CODE_GROUP = 4;

export interface BackupEncryptionContext {
  format: string;
  /** Separates demo-state and SQLite envelopes even if they share metadata. */
  context: 'sqlite' | 'memory';
  exportedAt: string;
}

const encoder = new TextEncoder();

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const end = Math.min(offset + chunkSize, bytes.length);
    let binary = '';
    for (let index = offset; index < end; index += 1) {
      binary += String.fromCharCode(bytes[index]!);
    }
    chunks.push(binary);
  }
  return btoa(chunks.join(''));
}

export function base64ToBytes(value: string): Uint8Array | null {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(value)
  ) {
    return null;
  }
  try {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  } catch {
    return null;
  }
}

function arrayBufferOf(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function deriveAesKey(
  secret: string,
  salt: Uint8Array,
  iterations: number,
  usage: 'encrypt' | 'decrypt',
): Promise<CryptoKey> {
  const subtle = subtleCrypto();
  const baseKey = await subtle.importKey(
    'raw',
    arrayBufferOf(encoder.encode(secret)),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return subtle.deriveKey(
    { name: 'PBKDF2', salt: arrayBufferOf(salt), iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: BACKUP_DEK_BYTES * 8 },
    false,
    [usage],
  );
}

async function importDek(raw: Uint8Array, usage: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
  return subtleCrypto().importKey('raw', arrayBufferOf(raw), { name: 'AES-GCM' }, false, [usage]);
}

function v3PayloadAdditionalData(
  metadata: Pick<EncryptedBackupPayloadV3, 'cipher' | 'kdf' | 'iterations' | 'iv'>,
  context: BackupEncryptionContext,
): Uint8Array {
  return encoder.encode(
    [
      'cajati-pos-backup-v3',
      context.format,
      context.context,
      context.exportedAt,
      metadata.cipher,
      metadata.kdf,
      String(metadata.iterations),
      metadata.iv,
    ].join('|'),
  );
}

function v3WrapAdditionalData(
  kind: 'passphrase' | 'recovery',
  wrap: KeyWrapV3,
  context: BackupEncryptionContext,
): Uint8Array {
  return encoder.encode(
    [
      'cajati-pos-backup-v3-wrap',
      kind,
      context.format,
      context.context,
      context.exportedAt,
      wrap.kdf,
      String(wrap.iterations),
      wrap.salt,
      wrap.iv,
    ].join('|'),
  );
}

function generateRecoveryCode(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(RECOVERY_CODE_LENGTH * 2));
  let code = '';
  for (const byte of bytes) {
    // Rejection sampling keeps the symbol distribution uniform (256 is not a multiple of 32? it is, 8*32)
    if (byte >= 224) {
      continue;
    }
    code += RECOVERY_CODE_ALPHABET[byte % RECOVERY_CODE_ALPHABET.length];
    if (code.length === RECOVERY_CODE_LENGTH) {
      break;
    }
  }
  if (code.length !== RECOVERY_CODE_LENGTH) {
    return generateRecoveryCode();
  }
  return code;
}

export function formatRecoveryCode(code: string): string {
  const groups: string[] = [];
  for (let offset = 0; offset < code.length; offset += RECOVERY_CODE_GROUP) {
    groups.push(code.slice(offset, offset + RECOVERY_CODE_GROUP));
  }
  return groups.join('-');
}

export function normalizeRecoveryCode(value: string): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const normalized = value.toUpperCase().replace(/[\s-]/g, '');
  if (
    normalized.length !== RECOVERY_CODE_LENGTH ||
    ![...normalized].every((char) => RECOVERY_CODE_ALPHABET.includes(char))
  ) {
    return null;
  }
  return normalized;
}

async function wrapDek(
  dek: Uint8Array,
  secret: string,
  kind: 'passphrase' | 'recovery',
  context: BackupEncryptionContext,
): Promise<KeyWrapV3> {
  const subtle = subtleCrypto();
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(BACKUP_SALT_BYTES));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(BACKUP_IV_BYTES));
  const metadata: KeyWrapV3 = {
    kdf: BACKUP_KDF,
    iterations: BACKUP_KDF_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    wrappedKey: '',
  };
  const kek = await deriveAesKey(secret, salt, metadata.iterations, 'encrypt');
  const wrapped = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: arrayBufferOf(iv),
      additionalData: arrayBufferOf(v3WrapAdditionalData(kind, metadata, context)),
    },
    kek,
    arrayBufferOf(dek),
  );
  metadata.wrappedKey = bytesToBase64(new Uint8Array(wrapped));
  return metadata;
}

async function unwrapDek(
  wrapped: KeyWrapV3,
  secret: string,
  kind: 'passphrase' | 'recovery',
  context: BackupEncryptionContext,
): Promise<Uint8Array> {
  const salt = base64ToBytes(wrapped.salt);
  const iv = base64ToBytes(wrapped.iv);
  const wrappedKey = base64ToBytes(wrapped.wrappedKey);
  if (
    !salt ||
    salt.byteLength !== BACKUP_SALT_BYTES ||
    !iv ||
    iv.byteLength !== BACKUP_IV_BYTES ||
    !wrappedKey
  ) {
    throw new AppError('INVALID_BACKUP', 'El archivo no es un respaldo válido de CajaTi POS.');
  }
  const subtle = subtleCrypto();
  const kek = await deriveAesKey(secret, salt, wrapped.iterations, 'decrypt');
  const raw = await subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: arrayBufferOf(iv),
      additionalData: arrayBufferOf(v3WrapAdditionalData(kind, wrapped, context)),
    },
    kek,
    arrayBufferOf(wrappedKey),
  );
  const dek = new Uint8Array(raw);
  if (dek.byteLength !== BACKUP_DEK_BYTES) {
    throw new AppError('INVALID_BACKUP', 'El archivo no es un respaldo válido de CajaTi POS.');
  }
  return dek;
}

function parseKeyWrap(raw: unknown): KeyWrapV3 | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const candidate = raw as Record<string, unknown>;
  if (
    candidate.kdf !== BACKUP_KDF ||
    candidate.iterations !== BACKUP_KDF_ITERATIONS ||
    typeof candidate.salt !== 'string' ||
    typeof candidate.iv !== 'string' ||
    typeof candidate.wrappedKey !== 'string' ||
    candidate.wrappedKey.length === 0
  ) {
    return null;
  }
  const salt = base64ToBytes(candidate.salt);
  const iv = base64ToBytes(candidate.iv);
  const wrappedKey = base64ToBytes(candidate.wrappedKey);
  if (
    !salt ||
    salt.byteLength !== BACKUP_SALT_BYTES ||
    !iv ||
    iv.byteLength !== BACKUP_IV_BYTES ||
    !wrappedKey ||
    wrappedKey.byteLength !== BACKUP_DEK_BYTES + 16
  ) {
    return null;
  }
  return {
    kdf: BACKUP_KDF,
    iterations: BACKUP_KDF_ITERATIONS,
    salt: candidate.salt,
    iv: candidate.iv,
    wrappedKey: candidate.wrappedKey,
  };
}

export async function encryptBackupPayloadV3(
  payload: Uint8Array,
  passphrase: string,
  context: BackupEncryptionContext,
): Promise<{ encrypted: EncryptedBackupPayloadV3; recoveryCode: string }> {
  assertBackupPassphrase(passphrase);
  if (payload.byteLength === 0) {
    throw new AppError('INVALID_BACKUP', 'El respaldo está vacío.');
  }
  const subtle = subtleCrypto();
  const dek = globalThis.crypto.getRandomValues(new Uint8Array(BACKUP_DEK_BYTES));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(BACKUP_IV_BYTES));
  const recoveryCode = generateRecoveryCode();
  const metadata = {
    cipher: BACKUP_ENCRYPTION_CIPHER,
    kdf: BACKUP_KDF,
    iterations: BACKUP_KDF_ITERATIONS,
    iv: bytesToBase64(iv),
  } as const;
  const dekKey = await importDek(dek, 'encrypt');
  const ciphertext = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: arrayBufferOf(iv),
      additionalData: arrayBufferOf(v3PayloadAdditionalData(metadata, context)),
    },
    dekKey,
    arrayBufferOf(payload),
  );
  const passphraseWrap = await wrapDek(dek, passphrase, 'passphrase', context);
  const recoveryWrap = await wrapDek(dek, recoveryCode, 'recovery', context);
  return {
    encrypted: {
      ...metadata,
      ciphertext: bytesToBase64(new Uint8Array(ciphertext)),
      passphraseWrap,
      recoveryWrap,
    },
    recoveryCode: formatRecoveryCode(recoveryCode),
  };
}

export function parseEncryptedBackupPayloadV3(raw: unknown): EncryptedBackupPayloadV3 | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const candidate = raw as Record<string, unknown>;
  if (
    candidate.cipher !== BACKUP_ENCRYPTION_CIPHER ||
    candidate.kdf !== BACKUP_KDF ||
    candidate.iterations !== BACKUP_KDF_ITERATIONS ||
    typeof candidate.iv !== 'string' ||
    typeof candidate.ciphertext !== 'string' ||
    candidate.ciphertext.length === 0 ||
    candidate.ciphertext.length > MAX_ENCRYPTED_CIPHERTEXT_CHARS
  ) {
    return null;
  }
  const iv = base64ToBytes(candidate.iv);
  const ciphertext = base64ToBytes(candidate.ciphertext);
  const passphraseWrap = parseKeyWrap(candidate.passphraseWrap);
  const recoveryWrap = parseKeyWrap(candidate.recoveryWrap);
  if (
    !iv ||
    iv.byteLength !== BACKUP_IV_BYTES ||
    !ciphertext ||
    ciphertext.byteLength <= 16 ||
    !passphraseWrap ||
    !recoveryWrap
  ) {
    return null;
  }
  return {
    cipher: BACKUP_ENCRYPTION_CIPHER,
    kdf: BACKUP_KDF,
    iterations: BACKUP_KDF_ITERATIONS,
    iv: candidate.iv,
    ciphertext: candidate.ciphertext,
    passphraseWrap,
    recoveryWrap,
  };
}

export async function decryptBackupPayloadV3(
  encrypted: EncryptedBackupPayloadV3,
  passphrase: string | undefined,
  recoveryCode: string | undefined,
  context: BackupEncryptionContext,
): Promise<Uint8Array> {
  const useRecovery = typeof recoveryCode === 'string' && recoveryCode.length > 0;
  const usePassphrase = typeof passphrase === 'string' && passphrase.length > 0;
  if (!useRecovery && !usePassphrase) {
    throw new AppError(
      'BACKUP_PASSPHRASE_REQUIRED',
      'Este respaldo está protegido: ingresa la contraseña o el código de recuperación.',
    );
  }

  let secret: string;
  let kind: 'passphrase' | 'recovery';
  if (useRecovery) {
    const normalized = normalizeRecoveryCode(recoveryCode);
    if (!normalized) {
      throw new AppError(
        'INVALID_BACKUP_RECOVERY_CODE',
        'El código de recuperación no tiene un formato válido.',
      );
    }
    secret = normalized;
    kind = 'recovery';
  } else {
    if (passphrase!.length > MAX_BACKUP_PASSPHRASE_CHARS) {
      throw new AppError(
        'INVALID_BACKUP_PASSPHRASE',
        'La contraseña no es correcta o el respaldo fue alterado.',
      );
    }
    secret = passphrase!;
    kind = 'passphrase';
  }

  const iv = base64ToBytes(encrypted.iv);
  const ciphertext = base64ToBytes(encrypted.ciphertext);
  if (!iv || iv.byteLength !== BACKUP_IV_BYTES || !ciphertext) {
    throw new AppError('INVALID_BACKUP', 'El archivo no es un respaldo válido de CajaTi POS.');
  }

  try {
    const subtle = subtleCrypto();
    const wrapped = kind === 'recovery' ? encrypted.recoveryWrap : encrypted.passphraseWrap;
    const dek = await unwrapDek(wrapped, secret, kind, context);
    const dekKey = await importDek(dek, 'decrypt');
    const plain = await subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: arrayBufferOf(iv),
        additionalData: arrayBufferOf(
          v3PayloadAdditionalData(
            {
              cipher: encrypted.cipher,
              kdf: encrypted.kdf,
              iterations: encrypted.iterations,
              iv: encrypted.iv,
            },
            context,
          ),
        ),
      },
      dekKey,
      arrayBufferOf(ciphertext),
    );
    return new Uint8Array(plain);
  } catch (caught) {
    if (caught instanceof AppError) {
      throw caught;
    }
    if (kind === 'recovery') {
      throw new AppError(
        'INVALID_BACKUP_RECOVERY_CODE',
        'El código de recuperación no es correcto o el respaldo fue alterado.',
      );
    }
    throw new AppError(
      'INVALID_BACKUP_PASSPHRASE',
      'La contraseña no es correcta o el respaldo fue alterado.',
    );
  }
}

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

export function assertBackupPassphrase(passphrase: string): void {
  if (
    typeof passphrase !== 'string' ||
    passphrase.length < MIN_BACKUP_PASSPHRASE_CHARS ||
    passphrase.length > MAX_BACKUP_PASSPHRASE_CHARS
  ) {
    throw new AppError(
      'INVALID_BACKUP_PASSPHRASE',
      `La contraseña del respaldo debe tener entre ${MIN_BACKUP_PASSPHRASE_CHARS} y ${MAX_BACKUP_PASSPHRASE_CHARS} caracteres.`,
    );
  }
}

function buildAdditionalData(
  metadata: Omit<EncryptedBackupPayload, 'ciphertext'>,
  context: BackupEncryptionContext,
): Uint8Array {
  return encoder.encode(
    [
      'cajati-pos-backup-v2',
      context.format,
      context.context,
      context.exportedAt,
      metadata.cipher,
      metadata.kdf,
      String(metadata.iterations),
      metadata.salt,
      metadata.iv,
    ].join('|'),
  );
}

async function deriveKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
  usage: 'encrypt' | 'decrypt',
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
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  );
}

export async function encryptBackupPayload(
  payload: Uint8Array,
  passphrase: string,
  context: BackupEncryptionContext,
): Promise<EncryptedBackupPayload> {
  assertBackupPassphrase(passphrase);
  if (payload.byteLength === 0) {
    throw new AppError('INVALID_BACKUP', 'El respaldo está vacío.');
  }

  const subtle = subtleCrypto();
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(BACKUP_SALT_BYTES));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(BACKUP_IV_BYTES));

  const metadata: Omit<EncryptedBackupPayload, 'ciphertext'> = {
    cipher: BACKUP_ENCRYPTION_CIPHER,
    kdf: BACKUP_KDF,
    iterations: BACKUP_KDF_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
  };
  const key = await deriveKey(passphrase, salt, metadata.iterations, 'encrypt');
  const encrypted = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: arrayBufferOf(iv),
      additionalData: arrayBufferOf(buildAdditionalData(metadata, context)),
    },
    key,
    arrayBufferOf(payload),
  );

  return {
    ...metadata,
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
  };
}

/**
 * Structural validation of untrusted encrypted metadata. Unsupported
 * algorithms or iteration counts are rejected instead of honored, avoiding
 * attacker-controlled KDF work or downgrades.
 */
export function parseEncryptedBackupPayload(raw: unknown): EncryptedBackupPayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const candidate = raw as Record<string, unknown>;
  if (
    candidate.cipher !== BACKUP_ENCRYPTION_CIPHER ||
    candidate.kdf !== BACKUP_KDF ||
    candidate.iterations !== BACKUP_KDF_ITERATIONS ||
    typeof candidate.salt !== 'string' ||
    typeof candidate.iv !== 'string' ||
    typeof candidate.ciphertext !== 'string' ||
    candidate.ciphertext.length === 0 ||
    candidate.ciphertext.length > MAX_ENCRYPTED_CIPHERTEXT_CHARS
  ) {
    return null;
  }

  const salt = base64ToBytes(candidate.salt);
  const iv = base64ToBytes(candidate.iv);
  const ciphertext = base64ToBytes(candidate.ciphertext);
  if (
    !salt ||
    salt.byteLength !== BACKUP_SALT_BYTES ||
    !iv ||
    iv.byteLength !== BACKUP_IV_BYTES ||
    !ciphertext ||
    ciphertext.byteLength <= 16
  ) {
    return null;
  }

  return {
    cipher: BACKUP_ENCRYPTION_CIPHER,
    kdf: BACKUP_KDF,
    iterations: BACKUP_KDF_ITERATIONS,
    salt: candidate.salt,
    iv: candidate.iv,
    ciphertext: candidate.ciphertext,
  };
}

export async function decryptBackupPayload(
  encrypted: EncryptedBackupPayload,
  passphrase: string | undefined,
  context: BackupEncryptionContext,
): Promise<Uint8Array> {
  if (typeof passphrase !== 'string' || passphrase.length === 0) {
    throw new AppError(
      'BACKUP_PASSPHRASE_REQUIRED',
      'Este respaldo está protegido con contraseña. Ingresa la contraseña para restaurarlo.',
    );
  }
  if (passphrase.length > MAX_BACKUP_PASSPHRASE_CHARS) {
    throw new AppError(
      'INVALID_BACKUP_PASSPHRASE',
      'La contraseña no es correcta o el respaldo fue alterado.',
    );
  }

  const salt = base64ToBytes(encrypted.salt);
  const iv = base64ToBytes(encrypted.iv);
  const ciphertext = base64ToBytes(encrypted.ciphertext);
  if (
    !salt ||
    salt.byteLength !== BACKUP_SALT_BYTES ||
    !iv ||
    iv.byteLength !== BACKUP_IV_BYTES ||
    !ciphertext
  ) {
    throw new AppError('INVALID_BACKUP', 'El archivo no es un respaldo válido de CajaTi POS.');
  }

  try {
    const subtle = subtleCrypto();
    const key = await deriveKey(passphrase, salt, encrypted.iterations, 'decrypt');
    const plain = await subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: arrayBufferOf(iv),
        additionalData: arrayBufferOf(
          buildAdditionalData(
            {
              cipher: encrypted.cipher,
              kdf: encrypted.kdf,
              iterations: encrypted.iterations,
              salt: encrypted.salt,
              iv: encrypted.iv,
            },
            context,
          ),
        ),
      },
      key,
      arrayBufferOf(ciphertext),
    );
    return new Uint8Array(plain);
  } catch (caught) {
    if (caught instanceof AppError) {
      throw caught;
    }
    throw new AppError(
      'INVALID_BACKUP_PASSPHRASE',
      'La contraseña no es correcta o el respaldo fue alterado.',
    );
  }
}
