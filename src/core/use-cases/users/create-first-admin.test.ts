import { describe, expect, it } from 'vitest';
import { createDemoState } from '../../../infrastructure/database/demo-seed';
import { InMemoryDatabase } from '../../../infrastructure/repositories/in-memory/in-memory-database';
import { WebCryptoPinHasher } from '../../../infrastructure/security/webcrypto-pin-hasher';
import { AuthenticateUser } from './authenticate-user';
import { CreateFirstAdmin } from './create-first-admin';

const FIXED_DATE = new Date('2026-12-15T12:00:00.000Z');

function sequentialIds() {
  let sequence = 0;
  return {
    newId: () => `id-${String(++sequence).padStart(6, '0')}`,
  };
}

function emptyInstallation(): InMemoryDatabase {
  const demo = createDemoState(FIXED_DATE);
  return new InMemoryDatabase({
    ...demo,
    users: [],
    categories: [],
    products: [],
    customers: [],
    customerPayments: [],
    shifts: [],
    sales: [],
    inventoryMovements: [],
    cashMovements: [],
    auditLogs: [],
    nextFolio: 1,
  });
}

describe('createFirstAdmin', () => {
  function setup(database: InMemoryDatabase) {
    const clock = { now: () => FIXED_DATE };
    const idGenerator = sequentialIds();
    const pinHasher = new WebCryptoPinHasher(10_000);
    return {
      createFirstAdmin: new CreateFirstAdmin({
        unitOfWork: database,
        pinHasher,
        clock,
        idGenerator,
      }),
      authenticate: new AuthenticateUser({
        unitOfWork: database,
        pinHasher,
        clock,
        idGenerator,
      }),
    };
  }

  it('crea al administrador inicial, audita el alta y permite iniciar sesión', async () => {
    const database = emptyInstallation();
    const { createFirstAdmin, authenticate } = setup(database);

    const admin = await createFirstAdmin.execute({ name: '  Diego Admin  ', pin: '2468' });

    expect(admin).toMatchObject({ name: 'Diego Admin', role: 'ADMIN', active: true });
    expect(admin.pinHash).not.toBe('2468');
    expect(database.state.users).toHaveLength(1);

    const audit = database.state.auditLogs.at(-1);
    expect(audit).toMatchObject({
      action: 'USER_CREATE',
      entityType: 'USER',
      entityId: admin.id,
      userId: admin.id,
    });
    expect(audit?.detailsJson).toContain('"bootstrap":true');
    expect(audit?.detailsJson ?? '').not.toContain('2468');

    const authenticated = await authenticate.execute({ userId: admin.id, pin: '2468' });
    expect(authenticated.id).toBe(admin.id);
  });

  it('acepta contraseña opcional en el alta inicial y la guarda hasheada', async () => {
    const database = emptyInstallation();
    const { createFirstAdmin } = setup(database);

    const admin = await createFirstAdmin.execute({
      name: 'Diego Admin',
      pin: '2468',
      password: 'AdminClave1',
    });
    expect(admin.passwordHash).not.toBeNull();
    expect(admin.passwordHash).not.toContain('AdminClave1');
    expect(database.state.auditLogs.at(-1)?.detailsJson ?? '').not.toContain('AdminClave1');
  });

  it('rechaza el alta cuando la instalación ya tiene usuarios', async () => {
    const database = emptyInstallation();
    const { createFirstAdmin } = setup(database);
    await createFirstAdmin.execute({ name: 'Primera', pin: '1111' });

    await expect(
      createFirstAdmin.execute({ name: 'Segunda', pin: '2222' }),
    ).rejects.toMatchObject({ code: 'SETUP_ALREADY_COMPLETED' });
    expect(database.state.users).toHaveLength(1);
    expect(database.state.users[0]?.name).toBe('Primera');
  });

  it('valida el formato del PIN sin escribir usuarios', async () => {
    const database = emptyInstallation();
    const { createFirstAdmin } = setup(database);

    await expect(createFirstAdmin.execute({ name: 'Admin', pin: '12' })).rejects.toMatchObject({
      name: 'ZodError',
    });
    await expect(createFirstAdmin.execute({ name: 'Admin', pin: '12ab' })).rejects.toMatchObject({
      name: 'ZodError',
    });
    expect(database.state.users).toHaveLength(0);
    expect(database.state.auditLogs).toHaveLength(0);
  });

  it('serializa dos altas concurrentes y solo una gana', async () => {
    const database = emptyInstallation();
    const { createFirstAdmin } = setup(database);

    const results = await Promise.allSettled([
      createFirstAdmin.execute({ name: 'Primera', pin: '1111' }),
      createFirstAdmin.execute({ name: 'Segunda', pin: '2222' }),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((result) => result.status === 'rejected');
    expect(rejected).toMatchObject({
      status: 'rejected',
      reason: { code: 'SETUP_ALREADY_COMPLETED' },
    });
    expect(database.state.users).toHaveLength(1);
  });
});
