import { beforeEach, describe, expect, it } from 'vitest';
import { createDemoState } from '../../../infrastructure/database/demo-seed';
import { InMemoryBackupService } from '../../../infrastructure/backup/in-memory-backup-service';
import { InMemoryDatabase } from '../../../infrastructure/repositories/in-memory/in-memory-database';
import { InMemoryEventBus } from '../../events/in-memory-event-bus';
import { CompleteSale } from '../checkout/complete-sale';
import type { AuthorizeSupervisor } from '../security/authorize-supervisor';
import { CreateBackup } from '../backup/create-backup';
import { RestoreBackup } from '../backup/restore-backup';
import { UpdateBusinessSettings } from './update-business-settings';

const FIXED_DATE = new Date('2026-12-15T12:00:00.000Z');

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
    it('solo un administrador puede crear un respaldo y se registra en auditoría', async () => {
      await expect(
        createBackup.execute({ actorUserId: 'user-sofia' }),
      ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });

      const file = await createBackup.execute({ actorUserId: 'user-admin' });

      expect(file.fileName).toBe('cajati-pos-2026-12-15-12-00-00.json');
      expect(file.mimeType).toBe('application/json');
      const parsed = JSON.parse(file.content) as { format: string; version: number };
      expect(parsed.format).toBe('cajati-pos-backup');
      expect(parsed.version).toBe(1);

      const audit = database.state.auditLogs.at(-1);
      expect(audit?.action).toBe('BACKUP_CREATE');
      expect(audit?.detailsJson).toContain('cajati-pos-2026-12-15-12-00-00.json');
    });

    it('restaura el estado completo reviviendo fechas y registrando auditoría', async () => {
      await checkout.execute({
        idempotencyKey: 'backup-sale-0001',
        shiftId: 'shift-ana-001',
        userId: 'user-ana',
        lines: [{ productId: 'prod-refresco-cola-600', quantity: 1, discountCents: 0 }],
        payments: [{ method: 'CASH', amountCents: 1_900 }],
        cashTenderedCents: 2_000,
      });
      const file = await backupService.create();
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
      });

      expect(result.restoredAt).toEqual(FIXED_DATE);
      expect(result.summary).toContain('12 productos');
      expect(database.state.products.some((p) => p.id === 'prod-despues-del-respaldo')).toBe(false);
      expect(database.state.sales).toHaveLength(backupSalesCount);
      expect(database.state.settings.businessName).toBe('Abarrotes La Esquina');
      expect(database.state.products[0]?.updatedAt).toBeInstanceOf(Date);
      expect(database.state.sales[0]?.createdAt).toBeInstanceOf(Date);
      expect(database.state.auditLogs.at(-1)?.action).toBe('BACKUP_RESTORE');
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
          content: JSON.stringify({
            format: 'cajati-pos-backup',
            version: 1,
            state: { users: [], products: [] },
          }),
        }),
      ).rejects.toMatchObject({ code: 'INVALID_BACKUP' });

      expect(database.state.products).toEqual(before.products);
      expect(database.state.settings).toEqual(before.settings);
    });

    it('valida permisos y tamaño del respaldo antes de reemplazar datos', async () => {
      const file = await backupService.create();

      await expect(
        restoreBackup.execute({
          actorUserId: 'user-ana',
          fileName: file.fileName,
          content: file.content,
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
