import { beforeEach, describe, expect, it } from 'vitest';
import { createDemoState } from '../../../infrastructure/database/demo-seed';
import { InMemoryBackupService } from '../../../infrastructure/backup/in-memory-backup-service';
import { encryptBackupPayload } from '../../../infrastructure/backup/backup-crypto';
import { createBackupSignature } from '../../../infrastructure/backup/backup-signature';
import { InMemoryDatabase } from '../../../infrastructure/repositories/in-memory/in-memory-database';
import { InMemoryEventBus } from '../../events/in-memory-event-bus';
import { CompleteSale } from '../checkout/complete-sale';
import type { AuthorizeSupervisor } from '../security/authorize-supervisor';
import { CreateBackup } from '../backup/create-backup';
import { RestoreBackup } from '../backup/restore-backup';
import { UpdateBusinessSettings } from './update-business-settings';

const FIXED_DATE = new Date('2026-12-15T12:00:00.000Z');
const PASSPHRASE = 'respaldo-seguro-2026';

function sequentialIds() {
  let sequence = 0;
  return {
    newId: () => `id-${String(++sequence).padStart(6, '0')}`,
  };
}

const authorizeStub = {
  execute: async () => {
    throw new Error('No se esperaba autorización en esta prueba.');
  },
} as unknown as AuthorizeSupervisor;

function legacyEnvelope(state: unknown): string {
  return JSON.stringify({
    format: 'cajati-pos-backup',
    version: 1,
    exportedAt: FIXED_DATE.toISOString(),
    state,
  });
}

describe('business settings and backups', () => {
  let database: InMemoryDatabase;
  let backupService: InMemoryBackupService;
  let updateSettings: UpdateBusinessSettings;
  let createBackup: CreateBackup;
  let restoreBackup: RestoreBackup;
  let checkout: CompleteSale;

  beforeEach(() => {
    database = new InMemoryDatabase(createDemoState(FIXED_DATE));
    const clock = { now: () => FIXED_DATE };
    const idGenerator = sequentialIds();
    backupService = new InMemoryBackupService(database, () => FIXED_DATE);
    updateSettings = new UpdateBusinessSettings({ unitOfWork: database, clock, idGenerator });
    createBackup = new CreateBackup({
      unitOfWork: database,
      backupService,
      clock,
      idGenerator,
    });
    restoreBackup = new RestoreBackup({
      unitOfWork: database,
      backupService,
      clock,
      idGenerator,
    });
    checkout = new CompleteSale({
      unitOfWork: database,
      clock,
      idGenerator,
      eventBus: new InMemoryEventBus(),
      authorizeSupervisor: authorizeStub,
    });
  });

  describe('business settings', () => {
    it('solo un administrador puede actualizar la configuración y se audita', async () => {
      await expect(
        updateSettings.execute({ actorUserId: 'user-sofia', businessName: 'Otro negocio' }),
      ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });

      const updated = await updateSettings.execute({
        actorUserId: 'user-admin',
        businessName: '  Abarrotes La Esquina  ',
        rfc: 'abcs010101xyz',
        address: 'Av. Reforma 123',
        phone: '555 111 2222',
        ticketFooter: '¡Vuelva pronto!',
      });

      expect(updated).toEqual({
        businessName: 'Abarrotes La Esquina',
        rfc: 'ABCS010101XYZ',
        address: 'Av. Reforma 123',
        phone: '555 111 2222',
        ticketFooter: '¡Vuelva pronto!',
      });
      expect(await database.repositories.settings.get()).toEqual(updated);
      expect(database.state.auditLogs.at(-1)?.action).toBe('SETTINGS_UPDATE');
    });

    it('conserva el pie de ticket previo cuando se envía vacío', async () => {
      const updated = await updateSettings.execute({
        actorUserId: 'user-admin',
        businessName: 'Nuevo Nombre',
        ticketFooter: '',
      });

      expect(updated.businessName).toBe('Nuevo Nombre');
      expect(updated.ticketFooter).toBe('¡Gracias por su compra!');
      expect(updated.rfc).toBe('');
    });

    it('valida el RFC y el nombre del negocio', async () => {
      await expect(
        updateSettings.execute({
          actorUserId: 'user-admin',
          businessName: 'Negocio',
          rfc: 'INVALIDO',
        }),
      ).rejects.toThrow();
      await expect(
        updateSettings.execute({ actorUserId: 'user-admin', businessName: '   ' }),
      ).rejects.toThrow();

      expect((await database.repositories.settings.get()).businessName).toBe(
        'Abarrotes La Esquina',
      );
    });
  });

  describe('backups', () => {
    it('solo un administrador puede crear un respaldo cifrado y se audita sin la contraseña', async () => {
      await expect(
        createBackup.execute({ actorUserId: 'user-sofia', passphrase: PASSPHRASE }),
      ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });

      const file = await createBackup.execute({
        actorUserId: 'user-admin',
        passphrase: PASSPHRASE,
      });

      expect(file.fileName).toBe('cajati-pos-2026-12-15-12-00-00.json');
      expect(file.mimeType).toBe('application/json');
      expect(file.content).not.toContain(PASSPHRASE);
      expect(file.content).not.toContain(file.recoveryCode);
      expect(file.recoveryCode).toMatch(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){7}$/);
      expect(file.content).not.toContain('Abarrotes La Esquina');
      expect(file.content).not.toContain('prod-refresco-cola-600');
      const parsed = JSON.parse(file.content) as {
        format: string;
        version: number;
        encrypted: {
          cipher: string;
          kdf: string;
          iterations: number;
          iv: string;
          ciphertext: string;
          passphraseWrap: { salt: string; iv: string; wrappedKey: string };
          recoveryWrap: { salt: string; iv: string; wrappedKey: string };
        };
      };
      expect(parsed.format).toBe('cajati-pos-backup');
      expect(parsed.version).toBe(3);
      expect(parsed.encrypted).toMatchObject({
        cipher: 'AES-256-GCM',
        kdf: 'PBKDF2-HMAC-SHA256',
        iterations: 600_000,
      });
      expect(parsed.encrypted.passphraseWrap.wrappedKey).not.toBe(
        parsed.encrypted.recoveryWrap.wrappedKey,
      );
      expect(parsed.encrypted.passphraseWrap.salt).not.toBe(parsed.encrypted.recoveryWrap.salt);
      expect(file.signature.fileName).toBe('cajati-pos-2026-12-15-12-00-00.json.sig');
      expect(file.signature.mimeType).toBe('application/json');
      expect(file.signature.content).not.toContain(PASSPHRASE);
      expect(file.signature.content).not.toContain(file.recoveryCode);
      const signature = JSON.parse(file.signature.content) as {
        version: number;
        algorithm: string;
        publicKey: string;
        fingerprint: string;
        kdf?: string;
      };
      expect(signature).toMatchObject({
        format: 'cajati-pos-backup-signature',
        version: 2,
        algorithm: 'Ed25519',
      });
      expect(signature.publicKey).not.toHaveLength(0);
      expect(signature.fingerprint).not.toHaveLength(0);
      expect(signature.kdf).toBeUndefined();

      const audit = database.state.auditLogs.at(-1);
      expect(audit?.action).toBe('BACKUP_CREATE');
      expect(audit?.detailsJson).toContain('cajati-pos-2026-12-15-12-00-00.json');
      expect(audit?.detailsJson).toContain('.json.sig');
      expect(audit?.detailsJson).not.toContain(PASSPHRASE);
      expect(audit?.detailsJson).not.toContain(file.recoveryCode);
    });

    it('rechaza contraseñas ausentes o demasiado cortas al crear', async () => {
      await expect(
        createBackup.execute({ actorUserId: 'user-admin' } as never),
      ).rejects.toThrow();
      await expect(
        createBackup.execute({ actorUserId: 'user-admin', passphrase: 'corta' }),
      ).rejects.toThrow();
      expect(database.state.auditLogs.some((entry) => entry.action === 'BACKUP_CREATE')).toBe(
        false,
      );
    });

    it('restaura el estado cifrado reviviendo fechas y registrando auditoría', async () => {
      await checkout.execute({
        idempotencyKey: 'backup-sale-0001',
        shiftId: 'shift-ana-001',
        userId: 'user-ana',
        lines: [{ productId: 'prod-refresco-cola-600', quantity: 1, discountCents: 0 }],
        payments: [{ method: 'CASH', amountCents: 1_900 }],
        cashTenderedCents: 2_000,
      });
      const file = await backupService.create(PASSPHRASE);
      const backupSalesCount = database.state.sales.length;

      // Mutate after the backup: new product, settings and sales count differ.
      database.state.products.push({
        ...database.state.products[0]!,
        id: 'prod-despues-del-respaldo',
        sku: 'POST-001',
        name: 'Producto posterior',
      });
      database.state.settings.businessName = 'Nombre posterior';
      database.state.sales.push({ ...database.state.sales[0]!, id: 'sale-posterior' });

      const result = await restoreBackup.execute({
        actorUserId: 'user-admin',
        fileName: file.fileName,
        content: file.content,
        passphrase: PASSPHRASE,
      });

      expect(result.restoredAt).toEqual(FIXED_DATE);
      expect(result.summary).toContain('12 productos');
      expect(database.state.products.some((p) => p.id === 'prod-despues-del-respaldo')).toBe(false);
      expect(database.state.sales).toHaveLength(backupSalesCount);
      expect(database.state.settings.businessName).toBe('Abarrotes La Esquina');
      expect(database.state.products[0]?.updatedAt).toBeInstanceOf(Date);
      expect(database.state.sales[0]?.createdAt).toBeInstanceOf(Date);
      const audit = database.state.auditLogs.at(-1);
      expect(audit?.action).toBe('BACKUP_RESTORE');
      expect(audit?.detailsJson).not.toContain(PASSPHRASE);
    });

    it('verifica la firma separada antes de restaurar y rechaza firma o respaldo alterados', async () => {
      const file = await backupService.create(PASSPHRASE);
      const before = structuredClone(database.state);

      const restored = await restoreBackup.execute({
        actorUserId: 'user-admin',
        fileName: file.fileName,
        content: file.content,
        passphrase: PASSPHRASE,
        signatureContent: file.signature.content,
      });
      expect(restored.summary).toContain('12 productos');
      expect(database.state.auditLogs.at(-1)?.detailsJson).toContain('"signatureVerified":true');

      const signature = JSON.parse(file.signature.content) as Record<string, unknown>;
      const tamperedSignature = JSON.stringify({
        ...signature,
        signedAt: '2026-12-15T12:00:01.000Z',
      });
      const tamperedBackup = file.content.replace('"version": 3', '"version":  3');
      const otherFile = await backupService.create('otra-clave-segura-2026');
      const fingerprintTampered = JSON.stringify({
        ...signature,
        fingerprint: `${
          (signature.fingerprint as string)[0] === 'A' ? 'B' : 'A'
        }${(signature.fingerprint as string).slice(1)}`,
      });

      const cases: Array<{ content: string; signature: string; passphrase?: string; code: string }> =
        [
          {
            content: file.content,
            signature: tamperedSignature,
            passphrase: PASSPHRASE,
            code: 'INVALID_BACKUP_SIGNATURE',
          },
          {
            content: file.content,
            signature: fingerprintTampered,
            passphrase: PASSPHRASE,
            code: 'INVALID_BACKUP_SIGNATURE',
          },
          {
            content: tamperedBackup,
            signature: file.signature.content,
            passphrase: PASSPHRASE,
            code: 'INVALID_BACKUP_SIGNATURE',
          },
          {
            content: file.content,
            signature: otherFile.signature.content,
            passphrase: PASSPHRASE,
            code: 'INVALID_BACKUP_SIGNATURE',
          },
          {
            content: file.content,
            signature: file.signature.content,
            passphrase: undefined,
            code: 'BACKUP_PASSPHRASE_REQUIRED',
          },
          {
            content: file.content,
            signature: file.signature.content,
            passphrase: 'clave-equivocada-2026',
            code: 'INVALID_BACKUP_PASSPHRASE',
          },
        ];

      for (const testCase of cases) {
        await expect(
          restoreBackup.execute({
            actorUserId: 'user-admin',
            fileName: file.fileName,
            content: testCase.content,
            signatureContent: testCase.signature,
            ...(testCase.passphrase ? { passphrase: testCase.passphrase } : {}),
          }),
        ).rejects.toMatchObject({ code: testCase.code });
      }
      expect(database.state.products).toEqual(before.products);
      expect(database.state.sales).toEqual(before.sales);
    });

    it('rechaza contraseña incorrecta, ausente o respaldo alterado sin cambiar el estado', async () => {
      const file = await backupService.create(PASSPHRASE);
      const before = structuredClone(database.state);
      const envelope = JSON.parse(file.content) as {
        exportedAt: string;
        encrypted: { ciphertext: string };
      };
      const ciphertext = envelope.encrypted.ciphertext;
      const middle = Math.floor(ciphertext.length / 2);
      const replacement = ciphertext[middle] === 'A' ? 'B' : 'A';
      const tamperedCiphertext = `${ciphertext.slice(0, middle)}${replacement}${ciphertext.slice(middle + 1)}`;

      const cases: Array<{ content: string; passphrase?: string; code: string }> = [
        { content: file.content, passphrase: undefined, code: 'BACKUP_PASSPHRASE_REQUIRED' },
        { content: file.content, passphrase: 'otra-clave-2026', code: 'INVALID_BACKUP_PASSPHRASE' },
        {
          content: JSON.stringify({
            ...envelope,
            encrypted: { ...envelope.encrypted, ciphertext: tamperedCiphertext },
          }),
          passphrase: PASSPHRASE,
          code: 'INVALID_BACKUP_PASSPHRASE',
        },
        {
          content: JSON.stringify({ ...envelope, exportedAt: '2026-12-15T12:00:01.000Z' }),
          passphrase: PASSPHRASE,
          code: 'INVALID_BACKUP_PASSPHRASE',
        },
      ];

      for (const testCase of cases) {
        await expect(
          restoreBackup.execute({
            actorUserId: 'user-admin',
            fileName: file.fileName,
            content: testCase.content,
            ...(testCase.passphrase ? { passphrase: testCase.passphrase } : {}),
          }),
        ).rejects.toMatchObject({ code: testCase.code });
      }

      expect(database.state.products).toEqual(before.products);
      expect(database.state.sales).toEqual(before.sales);
      expect(database.state.settings).toEqual(before.settings);
    });

    it('acepta respaldos antiguos v1 sin cifrar para no romper restauraciones previas', async () => {
      const legacyState = structuredClone(database.state);
      legacyState.products.push({
        ...legacyState.products[0]!,
        id: 'prod-legacy-restaurado',
        sku: 'LEGACY-001',
        name: 'Producto legacy',
      });
      database.state.settings.businessName = 'Nombre modificado';

      const result = await restoreBackup.execute({
        actorUserId: 'user-admin',
        fileName: 'respaldo-v1.json',
        content: legacyEnvelope(legacyState),
      });

      expect(result.summary).toContain('13 productos');
      expect(database.state.products.some((p) => p.id === 'prod-legacy-restaurado')).toBe(true);
      expect(database.state.settings.businessName).toBe('Abarrotes La Esquina');
      expect(database.state.products[0]?.updatedAt).toBeInstanceOf(Date);
    });

    it('restaura con el código de recuperación sin contraseña y rechaza códigos inválidos', async () => {
      await checkout.execute({
        idempotencyKey: 'backup-recovery-0001',
        shiftId: 'shift-ana-001',
        userId: 'user-ana',
        lines: [{ productId: 'prod-refresco-cola-600', quantity: 1, discountCents: 0 }],
        payments: [{ method: 'CASH', amountCents: 1_900 }],
        cashTenderedCents: 2_000,
      });
      const file = await backupService.create(PASSPHRASE);
      const backupSalesCount = database.state.sales.length;
      database.state.sales = [];
      database.state.settings.businessName = 'Nombre posterior';

      const result = await restoreBackup.execute({
        actorUserId: 'user-admin',
        fileName: file.fileName,
        content: file.content,
        signatureContent: file.signature.content,
        recoveryCode: `  ${file.recoveryCode.toLowerCase().replace(/-/g, '')}  `,
      });

      expect(result.summary).toContain('1 ventas');
      expect(database.state.sales).toHaveLength(backupSalesCount);
      expect(database.state.settings.businessName).toBe('Abarrotes La Esquina');
      const audit = database.state.auditLogs.at(-1);
      expect(audit?.action).toBe('BACKUP_RESTORE');
      expect(audit?.detailsJson).toContain('"usedRecoveryCode":true');
      expect(audit?.detailsJson).not.toContain(file.recoveryCode);
      expect(audit?.detailsJson).not.toContain(file.recoveryCode.replace(/-/g, ''));

      const snapshot = structuredClone(database.state);
      await expect(
        restoreBackup.execute({
          actorUserId: 'user-admin',
          fileName: file.fileName,
          content: file.content,
          recoveryCode: 'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA',
        }),
      ).rejects.toMatchObject({ code: 'INVALID_BACKUP_RECOVERY_CODE' });
      await expect(
        restoreBackup.execute({
          actorUserId: 'user-admin',
          fileName: file.fileName,
          content: file.content,
          recoveryCode: 'no-es-codigo',
        }),
      ).rejects.toMatchObject({ code: 'INVALID_BACKUP_RECOVERY_CODE' });
      expect(database.state.products).toEqual(snapshot.products);
      expect(database.state.sales).toEqual(snapshot.sales);
    });

    it('sigue restaurando respaldos v2 con contraseña y firma HMAC v1', async () => {
      const state = structuredClone(database.state);
      state.products[0]!.name = 'Producto desde respaldo v2';
      const exportedAt = FIXED_DATE.toISOString();
      const plaintext = new TextEncoder().encode(JSON.stringify(state));
      const encrypted = await encryptBackupPayload(plaintext, PASSPHRASE, {
        format: 'cajati-pos-backup',
        context: 'memory',
        exportedAt,
      });
      const content = JSON.stringify({
        format: 'cajati-pos-backup',
        version: 2,
        exportedAt,
        encrypted,
      });
      const signatureContent = await createBackupSignature(content, PASSPHRASE, FIXED_DATE);

      const result = await restoreBackup.execute({
        actorUserId: 'user-admin',
        fileName: 'respaldo-v2.json',
        content,
        passphrase: PASSPHRASE,
        signatureContent,
      });

      expect(result.summary).toContain('12 productos');
      expect(database.state.products[0]?.name).toBe('Producto desde respaldo v2');
      expect(database.state.products[0]?.updatedAt).toBeInstanceOf(Date);
    });

    it('restaura respaldos v1 con ventas previas sin metadatos de cancelación', async () => {
      await checkout.execute({
        idempotencyKey: 'legacy-cancel-metadata-0001',
        shiftId: 'shift-ana-001',
        userId: 'user-ana',
        lines: [{ productId: 'prod-refresco-cola-600', quantity: 1, discountCents: 0 }],
        payments: [{ method: 'CASH', amountCents: 1_900 }],
        cashTenderedCents: 2_000,
      });
      const legacyState = structuredClone(database.state);
      const legacySale = legacyState.sales[0] as unknown as Record<string, unknown>;
      delete legacySale.cancelledAt;
      delete legacySale.cancelledByUserId;
      delete legacySale.cancellationReason;
      database.state.sales = [];

      const result = await restoreBackup.execute({
        actorUserId: 'user-admin',
        fileName: 'respaldo-v1-ventas.json',
        content: legacyEnvelope(legacyState),
      });

      expect(result.summary).toContain('1 ventas');
      expect(database.state.sales[0]).toMatchObject({
        status: 'COMPLETED',
        cancelledAt: null,
        cancelledByUserId: null,
        cancellationReason: null,
      });
      expect(database.state.sales[0]?.createdAt).toBeInstanceOf(Date);
    });

    it('rechaza respaldos inválidos sin modificar el estado actual', async () => {
      const before = structuredClone(database.state);

      await expect(
        restoreBackup.execute({
          actorUserId: 'user-admin',
          fileName: 'roto.json',
          content: '{no es json',
        }),
      ).rejects.toMatchObject({ code: 'INVALID_BACKUP' });

      await expect(
        restoreBackup.execute({
          actorUserId: 'user-admin',
          fileName: 'otro.json',
          content: JSON.stringify({ format: 'otro', version: 1, state: {} }),
        }),
      ).rejects.toMatchObject({ code: 'INVALID_BACKUP' });

      await expect(
        restoreBackup.execute({
          actorUserId: 'user-admin',
          fileName: 'incompleto.json',
          content: legacyEnvelope({ users: [], products: [] }),
        }),
      ).rejects.toMatchObject({ code: 'INVALID_BACKUP' });

      const sinAdministrador = structuredClone(database.state);
      sinAdministrador.users = sinAdministrador.users.map((user) => ({
        ...user,
        active: false,
      }));
      await expect(
        restoreBackup.execute({
          actorUserId: 'user-admin',
          fileName: 'sin-admin.json',
          content: legacyEnvelope(sinAdministrador),
        }),
      ).rejects.toMatchObject({ code: 'INVALID_BACKUP' });

      expect(database.state.products).toEqual(before.products);
      expect(database.state.settings).toEqual(before.settings);
    });

    it('rechaza respaldos con entidades, fechas o importes invalidos sin cambiar el estado', async () => {
      const before = structuredClone(database.state);
      const baseState = structuredClone(database.state) as unknown as Record<string, unknown>;

      const invalidPayloads: unknown[] = [
        (() => {
          const state = structuredClone(baseState) as unknown as typeof database.state;
          state.products[0]!.costCents = -1;
          return state;
        })(),
        (() => {
          const state = structuredClone(baseState) as unknown as typeof database.state;
          state.customers[0]!.creditLimitCents = 10.5;
          return state;
        })(),
        (() => {
          const state = structuredClone(baseState) as unknown as typeof database.state;
          state.users[0]!.role = 'AUDITOR' as never;
          return state;
        })(),
        (() => {
          const state = structuredClone(baseState) as unknown as typeof database.state;
          (state.shifts[0] as { openedAt: unknown }).openedAt = 'no-es-fecha';
          return state;
        })(),
        (() => {
          const state = structuredClone(baseState) as unknown as typeof database.state;
          state.products[0] = { ...state.products[0]!, id: '' };
          return state;
        })(),
        (() => {
          const state = structuredClone(baseState) as unknown as typeof database.state;
          state.products = 'no-es-arreglo' as never;
          return state;
        })(),
      ];

      for (const state of invalidPayloads) {
        await expect(
          restoreBackup.execute({
            actorUserId: 'user-admin',
            fileName: 'invalido.json',
            content: legacyEnvelope(state),
          }),
        ).rejects.toMatchObject({ code: 'INVALID_BACKUP' });
      }

      expect(database.state.products).toEqual(before.products);
      expect(database.state.customers).toEqual(before.customers);
      expect(database.state.users).toEqual(before.users);
      expect(database.state.sales).toEqual(before.sales);
      expect(database.state.settings).toEqual(before.settings);
    });

    it('valida permisos y tamaño del respaldo antes de reemplazar datos', async () => {
      const file = await backupService.create(PASSPHRASE);

      await expect(
        restoreBackup.execute({
          actorUserId: 'user-ana',
          fileName: file.fileName,
          content: file.content,
          passphrase: PASSPHRASE,
        }),
      ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });

      await expect(
        restoreBackup.execute({
          actorUserId: 'user-admin',
          fileName: 'vacio.json',
          content: ' ',
        }),
      ).rejects.toThrow();

      expect(database.state.products).toHaveLength(12);
    });
  });
});
