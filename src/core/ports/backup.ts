export interface BackupSignatureFile {
  fileName: string;
  mimeType: string;
  content: string;
}

export interface BackupFile {
  fileName: string;
  mimeType: string;
  content: string;
  /** Detached `.sig` file authenticating the backup content. */
  signature: BackupSignatureFile;
  /**
   * One-time recovery code shown to the administrator after creating a v3
   * backup. It restores the backup if the passphrase is lost; never log it.
   */
  recoveryCode: string;
}

export interface BackupRestoreResult {
  restoredAt: Date;
  summary: string;
}

/**
 * Snapshot/restore boundary. The in-memory demo serializes its state; the
 * Tauri adapter copies `cajati.sqlite` after `PRAGMA integrity_check` and the
 * web adapter exports SQLite Wasm/OPFS. `create` requires a passphrase and
 * produces a v3 envelope: a random DEK encrypts the snapshot (AES-256-GCM)
 * and is wrapped for both the passphrase and a generated recovery code
 * (PBKDF2-HMAC-SHA256). The detached `.sig` artifact uses Ed25519 (v2) and is
 * verifiable with the embedded public key without any secret. Legacy
 * unencrypted v1 and passphrase-only v2 files plus `.sig` v1 remain restorable.
 * When `signatureContent` is supplied to `restore`, it is verified before
 * decrypting or replacing any data.
 */
export interface BackupService {
  describe(): string;
  create(passphrase: string): Promise<BackupFile>;
  restore(
    fileName: string,
    content: string,
    passphrase?: string,
    signatureContent?: string,
    recoveryCode?: string,
  ): Promise<BackupRestoreResult>;
}
