import { AppError } from '../../core/domain/errors';
import {
  assertBackupPassphrase,
  base64ToBytes,
  bytesToBase64,
  decryptBackupPayload,
  encryptBackupPayload,
  parseEncryptedBackupPayload,
  type BackupEncryptionContext,
  type EncryptedBackupPayload,
} from './backup-crypto';

/** Cross-platform SQLite backup envelope shared with the native Tauri bridge. */
export const SQLITE_BACKUP_FORMAT = 'cajati-pos-sqlite-backup';
/** Current encrypted envelope. */
export const SQLITE_BACKUP_VERSION = 2;
/** Legacy unencrypted envelope; still accepted on restore. */
export const LEGACY_SQLITE_BACKUP_VERSION = 1;
/** Matches the Zod/worker cap used by the native restore command. */
export const MAX_SQLITE_BACKUP_CONTENT_CHARS = 20_000_000;
/** Bounds decoded bytes so a small payload cannot expand into a huge file. */
export const MAX_SQLITE_BACKUP_BYTES = 64 * 1024 * 1024;

export interface SqliteBackupLegacyEnvelope {
  format: typeof SQLITE_BACKUP_FORMAT;
  version: typeof LEGACY_SQLITE_BACKUP_VERSION;
  exportedAt: string;
  encoding: 'base64';
  database: string;
}

export interface SqliteBackupEncryptedEnvelope {
  format: typeof SQLITE_BACKUP_FORMAT;
  version: typeof SQLITE_BACKUP_VERSION;
  exportedAt: string;
  encrypted: EncryptedBackupPayload;
}

export type ParsedSqliteBackup =
  | {
      version: typeof LEGACY_SQLITE_BACKUP_VERSION;
      exportedAt: Date | null;
      bytes: Uint8Array;
    }
  | {
      version: typeof SQLITE_BACKUP_VERSION;
      exportedAt: string;
      encrypted: EncryptedBackupPayload;
    };

function invalidBackup(fileName: string): AppError {
  return new AppError(
    'INVALID_BACKUP',
    'El archivo no es un respaldo SQLite válido de CajaTi POS.',
    { fileName },
  );
}

function parseExportedAt(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > 64) {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : value;
}

export function backupFileNameFor(exportedAt: Date): string {
  return `cajati-pos-${exportedAt.toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
}

/** Legacy v1 envelope (unencrypted). Also used when handing bytes to Rust. */
export function serializeSqliteBackup(bytes: Uint8Array, exportedAt: Date): SqliteBackupLegacyEnvelope {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_SQLITE_BACKUP_BYTES) {
    throw new Error('INVALID_BACKUP_SIZE');
  }
  return {
    format: SQLITE_BACKUP_FORMAT,
    version: LEGACY_SQLITE_BACKUP_VERSION,
    exportedAt: exportedAt.toISOString(),
    encoding: 'base64',
    database: bytesToBase64(bytes),
  };
}

export function sqliteBackupEncryptionContext(exportedAt: string): BackupEncryptionContext {
  return {
    format: SQLITE_BACKUP_FORMAT,
    context: 'sqlite',
    exportedAt,
  };
}

export async function serializeEncryptedSqliteBackup(
  bytes: Uint8Array,
  exportedAt: Date,
  passphrase: string,
): Promise<string> {
  assertBackupPassphrase(passphrase);
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_SQLITE_BACKUP_BYTES) {
    throw new AppError('INVALID_BACKUP', 'El tamaño del respaldo no es válido.');
  }

  const exportedAtIso = exportedAt.toISOString();
  const encrypted = await encryptBackupPayload(
    bytes,
    passphrase,
    sqliteBackupEncryptionContext(exportedAtIso),
  );
  const envelope: SqliteBackupEncryptedEnvelope = {
    format: SQLITE_BACKUP_FORMAT,
    version: SQLITE_BACKUP_VERSION,
    exportedAt: exportedAtIso,
    encrypted,
  };
  const content = JSON.stringify(envelope, null, 2);
  if (content.length > MAX_SQLITE_BACKUP_CONTENT_CHARS) {
    throw new AppError('INVALID_BACKUP', 'El respaldo cifrado excede el tamaño permitido.');
  }
  return content;
}

/**
 * Parses an untrusted envelope (encrypted v2 or legacy v1) without decrypting.
 * Structural integrity, schema and admin checks still happen after decryption.
 */
export function parseSqliteBackupContent(fileName: string, content: string): ParsedSqliteBackup {
  if (content.length > MAX_SQLITE_BACKUP_CONTENT_CHARS) {
    throw new AppError('INVALID_BACKUP', 'El respaldo excede el tamaño permitido.', { fileName });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw invalidBackup(fileName);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw invalidBackup(fileName);
  }
  const envelope = parsed as Record<string, unknown>;
  if (envelope.format !== SQLITE_BACKUP_FORMAT) {
    throw invalidBackup(fileName);
  }

  if (envelope.version === LEGACY_SQLITE_BACKUP_VERSION) {
    if (
      envelope.encoding !== 'base64' ||
      typeof envelope.database !== 'string' ||
      envelope.database.length === 0 ||
      envelope.database.length % 4 !== 0 ||
      !/^[A-Za-z0-9+/]*={0,2}$/.test(envelope.database)
    ) {
      throw invalidBackup(fileName);
    }
    const bytes = base64ToBytes(envelope.database);
    if (!bytes || bytes.byteLength === 0 || bytes.byteLength > MAX_SQLITE_BACKUP_BYTES) {
      throw new AppError('INVALID_BACKUP', 'El respaldo excede el tamaño permitido.', {
        fileName,
      });
    }
    const exportedAtText = parseExportedAt(envelope.exportedAt);
    return {
      version: LEGACY_SQLITE_BACKUP_VERSION,
      exportedAt: exportedAtText ? new Date(exportedAtText) : null,
      bytes,
    };
  }

  if (envelope.version === SQLITE_BACKUP_VERSION) {
    const exportedAt = parseExportedAt(envelope.exportedAt);
    const encrypted = parseEncryptedBackupPayload(envelope.encrypted);
    if (!exportedAt || !encrypted) {
      throw invalidBackup(fileName);
    }
    return {
      version: SQLITE_BACKUP_VERSION,
      exportedAt,
      encrypted,
    };
  }

  throw invalidBackup(fileName);
}

/**
 * Resolves an untrusted backup to plain SQLite bytes, decrypting v2 payloads.
 * Decryption/authentication failures surface as INVALID_BACKUP_PASSPHRASE.
 */
export async function restoreSqliteBackupContent(
  fileName: string,
  content: string,
  passphrase?: string,
): Promise<{ bytes: Uint8Array; exportedAt: Date | null; version: 1 | 2 }> {
  const parsed = parseSqliteBackupContent(fileName, content);
  if (parsed.version === LEGACY_SQLITE_BACKUP_VERSION) {
    return { bytes: parsed.bytes, exportedAt: parsed.exportedAt, version: 1 };
  }

  const bytes = await decryptBackupPayload(
    parsed.encrypted,
    passphrase,
    sqliteBackupEncryptionContext(parsed.exportedAt),
  );
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_SQLITE_BACKUP_BYTES) {
    throw new AppError('INVALID_BACKUP', 'El tamaño del respaldo no es válido.', { fileName });
  }
  return { bytes, exportedAt: new Date(parsed.exportedAt), version: 2 };
}
