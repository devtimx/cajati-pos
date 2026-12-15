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
 * Snapshot/restore boundary. The in-memory demo serializes its state; a future
 * Tauri adapter will copy `cajati.sqlite` after `PRAGMA integrity_check`.
 */
export interface BackupService {
  describe(): string;
  create(): Promise<BackupFile>;
  restore(fileName: string, content: string): Promise<BackupRestoreResult>;
}
