import { AppError } from '../../core/domain/errors';
import type { BackupFile, BackupRestoreResult, BackupService } from '../../core/ports/backup';
import type { InMemoryDatabase, InMemoryState } from '../repositories/in-memory/in-memory-database';

const FORMAT = 'cajati-pos-backup';
const VERSION = 1;

const DATE_KEYS = new Set([
  'createdAt',
  'updatedAt',
  'openedAt',
  'closedAt',
  'lockedUntil',
]);

interface BackupEnvelope {
  format: string;
  version: number;
  exportedAt: string;
  state: InMemoryState;
}

function revive(_key: string, value: unknown): unknown {
  if (typeof value === 'string' && DATE_KEYS.has(_key)) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date;
  }
  return value;
}

function assertState(value: unknown): asserts value is InMemoryState {
  const state = value as Partial<InMemoryState> | null;
  const arrays: Array<keyof InMemoryState> = [
    'users',
    'categories',
    'products',
    'customers',
    'customerPayments',
    'shifts',
    'sales',
    'inventoryMovements',
    'cashMovements',
    'auditLogs',
  ];
  if (!state || typeof state !== 'object') {
    throw new AppError('INVALID_BACKUP', 'El respaldo no contiene un estado válido.');
  }
  for (const key of arrays) {
    if (!Array.isArray(state[key])) {
      throw new AppError('INVALID_BACKUP', `El respaldo no contiene la colección "${key}".`);
    }
  }
  if (!state.settings || typeof state.settings.businessName !== 'string') {
    throw new AppError('INVALID_BACKUP', 'El respaldo no contiene la configuración del negocio.');
  }
  if (typeof state.nextFolio !== 'number' || state.nextFolio < 1) {
    throw new AppError('INVALID_BACKUP', 'El respaldo contiene un folio inválido.');
  }
}

/**
 * Demo backup: serializes the whole in-memory snapshot as JSON so the browser
 * build can export and restore without Tauri. A native adapter will copy
 * `cajati.sqlite` after `PRAGMA integrity_check` instead.
 */
export class InMemoryBackupService implements BackupService {
  constructor(
    private readonly database: InMemoryDatabase,
    private readonly now: () => Date = () => new Date(),
  ) {}

  describe(): string {
    return 'Respaldo JSON del estado en memoria (demostración web).';
  }

  async create(): Promise<BackupFile> {
    const exportedAt = this.now();
    const envelope: BackupEnvelope = {
      format: FORMAT,
      version: VERSION,
      exportedAt: exportedAt.toISOString(),
      state: this.database.state,
    };
    return {
      fileName: `cajati-pos-${exportedAt.toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`,
      mimeType: 'application/json',
      content: JSON.stringify(envelope, null, 2),
    };
  }

  async restore(fileName: string, content: string): Promise<BackupRestoreResult> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(content, revive);
    } catch {
      throw new AppError('INVALID_BACKUP', 'El archivo no es un JSON válido.', { fileName });
    }

    const envelope = parsed as Partial<BackupEnvelope> | null;
    if (!envelope || envelope.format !== FORMAT || envelope.version !== VERSION) {
      throw new AppError('INVALID_BACKUP', 'El archivo no es un respaldo de CajaTi POS.', {
        fileName,
      });
    }
    assertState(envelope.state);

    try {
      this.database.replaceState(envelope.state);
    } catch {
      throw new AppError('BACKUP_RESTORE_FAILED', 'No fue posible restaurar el respaldo.', {
        fileName,
      });
    }

    const restoredAt = this.now();
    const state = this.database.state;
    return {
      restoredAt,
      summary: `${state.products.length} productos, ${state.customers.length} clientes, ${state.sales.length} ventas.`,
    };
  }
}
