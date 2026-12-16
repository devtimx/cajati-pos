export interface BackupFile {
  fileName: string;
  mimeType: string;
  content: string;
}

export interface BackupRestoreResult {
  restoredAt: Date;
  summary: string;
}

/**
 * Snapshot/restore boundary. The in-memory demo serializes its state; the
 * Tauri adapter copies `cajati.sqlite` after `PRAGMA integrity_check` and the
 * web adapter exports SQLite Wasm/OPFS. `create` requires a passphrase: the
 * adapter encrypts the snapshot (AES-256-GCM, PBKDF2-HMAC-SHA256) before it
 * leaves the device. Legacy unencrypted v1 files remain restorable.
 */
export interface BackupService {
  describe(): string;
  create(passphrase: string): Promise<BackupFile>;
  restore(fileName: string, content: string, passphrase?: string): Promise<BackupRestoreResult>;
}
