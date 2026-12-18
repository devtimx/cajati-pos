import { beforeEach, describe, expect, it } from 'vitest';
import { createDemoState } from '../../../infrastructure/database/demo-seed';
import { InMemoryDatabase } from '../../../infrastructure/repositories/in-memory/in-memory-database';
import { WebCryptoPinHasher } from '../../../infrastructure/security/webcrypto-pin-hasher';
import { AuthorizeSupervisor } from '../security/authorize-supervisor';
import { AuthenticateUser } from './authenticate-user';
import { AuthenticateUserWithPassword } from './authenticate-user-with-password';
import { ChangeOwnPassword } from './change-own-password';
import { ChangeOwnPin } from './change-own-pin';
import { CreateUser } from './create-user';
import { ListLoginUsers } from './list-login-users';
import { ResetUserPassword } from './reset-user-password';
import { ResetUserPin } from './reset-user-pin';
import { UpdateUser } from './update-user';

const FIXED_DATE = new Date('2026-12-15T12:00:00.000Z');

function sequentialIds() {
  let sequence = 0;
  return {
    newId: () => `id-${String(++sequence).padStart(6, '0')}`,
  };
}

describe('users, PIN access and supervisor authorization', () => {
  let database: InMemoryDatabase;
  let now: Date;
  let authenticate: AuthenticateUser;
  let authenticateWithPassword: AuthenticateUserWithPassword;
  let createUser: CreateUser;
  let updateUser: UpdateUser;
  let resetPin: ResetUserPin;
  let resetPassword: ResetUserPassword;
  let changeOwnPin: ChangeOwnPin;
  let changeOwnPassword: ChangeOwnPassword;
  let authorizeSupervisor: AuthorizeSupervisor;
  let listLoginUsers: ListLoginUsers;

  beforeEach(() => {
    database = new InMemoryDatabase(createDemoState(FIXED_DATE));
    now = FIXED_DATE;
    const clock = { now: () => now };
    const idGenerator = sequentialIds();
    const pinHasher = new WebCryptoPinHasher(10_000);
    const fastHasher = new WebCryptoPinHasher(10_000);
    authenticate = new AuthenticateUser({
      unitOfWork: database,
      pinHasher: fastHasher,
      clock,
      idGenerator,
    });
    authenticateWithPassword = new AuthenticateUserWithPassword({
      unitOfWork: database,
      pinHasher: fastHasher,
      clock,
      idGenerator,
    });
    createUser = new CreateUser({ unitOfWork: database, pinHasher, clock, idGenerator });
    updateUser = new UpdateUser({ unitOfWork: database, clock, idGenerator });
    resetPin = new ResetUserPin({ unitOfWork: database, pinHasher, clock, idGenerator });
    resetPassword = new ResetUserPassword({ unitOfWork: database, pinHasher, clock, idGenerator });
    changeOwnPin = new ChangeOwnPin({ unitOfWork: database, pinHasher, clock, idGenerator });
    changeOwnPassword = new ChangeOwnPassword({
      unitOfWork: database,
      pinHasher,
      clock,
      idGenerator,
    });
    authorizeSupervisor = new AuthorizeSupervisor({
      unitOfWork: database,
      pinHasher,
      clock,
      idGenerator,
    });
    listLoginUsers = new ListLoginUsers(database.repositories);
  });

  describe('login', () => {
    it('autentica con el PIN correcto y audita el acceso sin exponer el PIN', async () => {
      const user = await authenticate.execute({ userId: 'user-ana', pin: '1234' });

      expect(user.id).toBe('user-ana');
      expect(user.role).toBe('CASHIER');
      expect(database.state.users[0]?.failedPinAttempts).toBe(0);

      const lastAudit = database.state.auditLogs.at(-1);
      expect(lastAudit).toMatchObject({ action: 'USER_LOGIN', entityId: 'user-ana' });
      expect(lastAudit?.detailsJson ?? '').not.toContain('1234');
    });

    it('incrementa intentos fallidos y bloquea tras 5 fallos', async () => {
      for (let attempt = 1; attempt <= 4; attempt += 1) {
        await expect(
          authenticate.execute({ userId: 'user-ana', pin: '0000' }),
        ).rejects.toMatchObject({ code: 'INVALID_PIN' });
        expect(database.state.users[0]?.failedPinAttempts).toBe(attempt);
      }

      await expect(
        authenticate.execute({ userId: 'user-ana', pin: '0000' }),
      ).rejects.toMatchObject({ code: 'USER_LOCKED' });

      const locked = database.state.users.find((user) => user.id === 'user-ana');
      expect(locked?.lockedUntil).not.toBeNull();
      expect(database.state.auditLogs.filter((entry) => entry.action === 'USER_LOGIN_FAILED')).toHaveLength(5);

      // Even the correct PIN is rejected while the account is locked.
      await expect(
        authenticate.execute({ userId: 'user-ana', pin: '1234' }),
      ).rejects.toMatchObject({ code: 'USER_LOCKED' });

      now = new Date(FIXED_DATE.getTime() + 6 * 60_000);
      const unlocked = await authenticate.execute({ userId: 'user-ana', pin: '1234' });
      expect(unlocked.id).toBe('user-ana');
      const stored = database.state.users.find((user) => user.id === 'user-ana');
      expect(stored?.failedPinAttempts).toBe(0);
      expect(stored?.lockedUntil).toBeNull();
    });

    it('rechaza usuarios inactivos o inexistentes', async () => {
      database.state.users[0]!.active = false;

      await expect(
        authenticate.execute({ userId: 'user-ana', pin: '1234' }),
      ).rejects.toMatchObject({ code: 'USER_INACTIVE' });
      await expect(
        authenticate.execute({ userId: 'user-fantasma', pin: '1234' }),
      ).rejects.toMatchObject({ code: 'USER_NOT_FOUND' });
    });

    it('rechaza formatos de PIN inválidos antes de consultar la base', async () => {
      await expect(authenticate.execute({ userId: 'user-ana', pin: '12' })).rejects.toThrow();
      await expect(
        authenticate.execute({ userId: 'user-ana', pin: 'abcd' as never }),
      ).rejects.toThrow();
      expect(database.state.auditLogs).toHaveLength(0);
    });

    it('permite iniciar sesión con contraseña opcional y audita sin exponerla', async () => {
      const created = await createUser.execute({
        actorUserId: 'user-admin',
        name: 'Luis Password',
        role: 'CASHIER',
        pin: '4321',
        password: 'ClaveSegura1',
      });
      expect(created.passwordHash).not.toBeNull();
      expect(created.passwordHash).not.toContain('ClaveSegura1');
      const directory = await listLoginUsers.execute();
      expect(directory.find((entry) => entry.id === created.id)?.hasPassword).toBe(true);
      expect(directory.find((entry) => entry.id === 'user-ana')?.hasPassword).toBe(false);

      const user = await authenticateWithPassword.execute({
        userId: created.id,
        password: 'ClaveSegura1',
      });
      expect(user.id).toBe(created.id);
      const audit = database.state.auditLogs.at(-1);
      expect(audit).toMatchObject({ action: 'USER_LOGIN', entityId: created.id });
      expect(audit?.detailsJson ?? '').not.toContain('ClaveSegura1');
    });

    it('rechaza contraseña incorrecta o ausente y comparte el bloqueo con el PIN', async () => {
      const created = await createUser.execute({
        actorUserId: 'user-admin',
        name: 'Luis Password',
        role: 'CASHIER',
        pin: '4321',
        password: 'ClaveSegura1',
      });
      await expect(
        authenticateWithPassword.execute({ userId: 'user-ana', password: 'ClaveSegura1' }),
      ).rejects.toMatchObject({ code: 'INVALID_PASSWORD' });

      for (let attempt = 1; attempt <= 4; attempt += 1) {
        await expect(
          authenticateWithPassword.execute({ userId: created.id, password: 'Incorrecta1' }),
        ).rejects.toMatchObject({ code: 'INVALID_PASSWORD' });
      }
      await expect(
        authenticateWithPassword.execute({ userId: created.id, password: 'Incorrecta1' }),
      ).rejects.toMatchObject({ code: 'USER_LOCKED' });
      await expect(
        authenticate.execute({ userId: created.id, pin: '4321' }),
      ).rejects.toMatchObject({ code: 'USER_LOCKED' });

      now = new Date(FIXED_DATE.getTime() + 6 * 60_000);
      const recovered = await authenticate.execute({ userId: created.id, pin: '4321' });
      expect(recovered.id).toBe(created.id);
      expect((await database.repositories.users.findById(created.id))?.lockedUntil).toBeNull();
    });

    it('valida el formato de contraseña al iniciar sesión', async () => {
      await expect(
        authenticateWithPassword.execute({ userId: 'user-ana', password: 'corta' }),
      ).rejects.toMatchObject({ name: 'ZodError' });
      await expect(
        authenticateWithPassword.execute({ userId: 'user-ana', password: 'sololetras' }),
      ).rejects.toMatchObject({ name: 'ZodError' });
      expect(database.state.auditLogs).toHaveLength(0);
    });

    it('lista solo usuarios activos y sin hashes de PIN', async () => {
      database.state.users[1]!.active = false;
      const directory = await listLoginUsers.execute();

      expect(directory.map((entry) => entry.id)).toEqual(['user-ana', 'user-sofia']);
      expect(directory.every((entry) => !('pinHash' in entry))).toBe(true);
      expect(directory.every((entry) => entry.hasPassword === false)).toBe(true);
    });
  });

  describe('user management', () => {
    it('solo un administrador puede crear usuarios y el PIN se guarda hasheado', async () => {
      await expect(
        createUser.execute({ actorUserId: 'user-ana', name: 'Luis', role: 'CASHIER', pin: '4321' }),
      ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });

      const created = await createUser.execute({
        actorUserId: 'user-admin',
        name: 'Luis Pérez',
        role: 'CASHIER',
        pin: '4321',
      });

      expect(created.active).toBe(true);
      expect(created.pinHash).not.toContain('4321');
      expect(created.pinHash.startsWith('pbkdf2-sha256$')).toBe(true);
      expect(created.failedPinAttempts).toBe(0);

      const loggedIn = await authenticate.execute({ userId: created.id, pin: '4321' });
      expect(loggedIn.name).toBe('Luis Pérez');
    });

    it('rechaza nombres duplicados y PIN con formato inválido', async () => {
      await expect(
        createUser.execute({
          actorUserId: 'user-admin',
          name: '  ana lópez ',
          role: 'CASHIER',
          pin: '1234',
        }),
      ).rejects.toMatchObject({ code: 'USER_ALREADY_EXISTS' });

      await expect(
        createUser.execute({
          actorUserId: 'user-admin',
          name: 'Nuevo',
          role: 'CASHIER',
          pin: '12',
        }),
      ).rejects.toThrow();
    });

    it('protege contra autodesactivación y contra dejar el sistema sin administradores', async () => {
      await expect(
        updateUser.execute({
          actorUserId: 'user-admin',
          userId: 'user-admin',
          name: 'Diego Ramírez',
          role: 'ADMIN',
          active: false,
        }),
      ).rejects.toMatchObject({ code: 'SELF_DEACTIVATION' });

      await expect(
        updateUser.execute({
          actorUserId: 'user-admin',
          userId: 'user-admin',
          name: 'Diego Ramírez',
          role: 'SUPERVISOR',
          active: true,
        }),
      ).rejects.toMatchObject({ code: 'LAST_ADMIN_REQUIRED' });

      const secondAdmin = await createUser.execute({
        actorUserId: 'user-admin',
        name: 'Segundo Admin',
        role: 'ADMIN',
        pin: '5555',
      });
      const demoted = await updateUser.execute({
        actorUserId: 'user-admin',
        userId: 'user-admin',
        name: 'Diego Ramírez',
        role: 'SUPERVISOR',
        active: true,
      });
      expect(demoted.role).toBe('SUPERVISOR');
      expect(secondAdmin.role).toBe('ADMIN');
    });

    it('desactivar a un usuario revoca su acceso y limpia el bloqueo', async () => {
      await expect(
        authenticate.execute({ userId: 'user-ana', pin: '0000' }),
      ).rejects.toMatchObject({ code: 'INVALID_PIN' });
      expect(database.state.users[0]?.failedPinAttempts).toBe(1);

      const deactivated = await updateUser.execute({
        actorUserId: 'user-admin',
        userId: 'user-ana',
        name: 'Ana López',
        role: 'CASHIER',
        active: false,
      });
      expect(deactivated.active).toBe(false);
      expect(deactivated.failedPinAttempts).toBe(0);
      expect(deactivated.lockedUntil).toBeNull();

      await expect(
        authenticate.execute({ userId: 'user-ana', pin: '1234' }),
      ).rejects.toMatchObject({ code: 'USER_INACTIVE' });
    });

    it('rechaza cambios de nombre duplicados al editar', async () => {
      await expect(
        updateUser.execute({
          actorUserId: 'user-admin',
          userId: 'user-ana',
          name: 'Sofía Torres',
          role: 'CASHIER',
          active: true,
        }),
      ).rejects.toMatchObject({ code: 'USER_ALREADY_EXISTS' });
      await expect(
        updateUser.execute({
          actorUserId: 'user-admin',
          userId: 'user-inexistente',
          name: 'Nadie',
          role: 'CASHIER',
          active: true,
        }),
      ).rejects.toMatchObject({ code: 'USER_NOT_FOUND' });
    });

    it('restablecer PIN exige administrador, invalida el PIN anterior y limpia bloqueos', async () => {
      await expect(
        resetPin.execute({ actorUserId: 'user-sofia', userId: 'user-ana', pin: '7777' }),
      ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });

      for (let attempt = 0; attempt < 5; attempt += 1) {
        await authenticate.execute({ userId: 'user-ana', pin: '0000' }).catch(() => undefined);
      }
      expect(database.state.users[0]?.lockedUntil).not.toBeNull();

      await resetPin.execute({ actorUserId: 'user-admin', userId: 'user-ana', pin: '7777' });

      const stored = database.state.users.find((user) => user.id === 'user-ana');
      expect(stored?.lockedUntil).toBeNull();
      expect(stored?.failedPinAttempts).toBe(0);
      expect(stored?.pinHash).not.toContain('7777');

      await expect(
        authenticate.execute({ userId: 'user-ana', pin: '1234' }),
      ).rejects.toMatchObject({ code: 'INVALID_PIN' });
      const loggedIn = await authenticate.execute({ userId: 'user-ana', pin: '7777' });
      expect(loggedIn.id).toBe('user-ana');

      expect(database.state.auditLogs.some((entry) => entry.action === 'USER_PIN_RESET')).toBe(
        true,
      );
    });

    it('un administrador puede restablecer la contraseña sin conocer la anterior', async () => {
      await expect(
        resetPassword.execute({
          actorUserId: 'user-sofia',
          userId: 'user-ana',
          password: 'NuevaClave1',
        }),
      ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });

      await resetPassword.execute({
        actorUserId: 'user-admin',
        userId: 'user-ana',
        password: 'NuevaClave1',
      });
      const stored = await database.repositories.users.findById('user-ana');
      expect(stored?.passwordHash).not.toBeNull();
      expect(stored?.passwordHash).not.toContain('NuevaClave1');
      const loggedIn = await authenticateWithPassword.execute({
        userId: 'user-ana',
        password: 'NuevaClave1',
      });
      expect(loggedIn.id).toBe('user-ana');
      expect(
        database.state.auditLogs.some((entry) => entry.action === 'USER_PASSWORD_RESET'),
      ).toBe(true);
    });

    it('el usuario cambia su propio PIN verificando el actual y el anterior deja de servir', async () => {
      await expect(
        changeOwnPin.execute({ userId: 'user-ana', currentPin: '0000', newPin: '5678' }),
      ).rejects.toMatchObject({ code: 'INVALID_PIN' });
      expect((await database.repositories.users.findById('user-ana'))?.failedPinAttempts).toBe(1);

      await changeOwnPin.execute({ userId: 'user-ana', currentPin: '1234', newPin: '5678' });
      expect((await database.repositories.users.findById('user-ana'))?.failedPinAttempts).toBe(0);
      await expect(
        authenticate.execute({ userId: 'user-ana', pin: '1234' }),
      ).rejects.toMatchObject({ code: 'INVALID_PIN' });
      await expect(
        authenticate.execute({ userId: 'user-ana', pin: '5678' }),
      ).resolves.toMatchObject({ id: 'user-ana' });
      expect(database.state.auditLogs.some((entry) => entry.action === 'USER_PIN_CHANGED')).toBe(
        true,
      );
    });

    it('el usuario establece o cambia su contraseña con el PIN actual y valida formato', async () => {
      await expect(
        changeOwnPassword.execute({
          userId: 'user-ana',
          currentPin: '1234',
          newPassword: 'sin-numero',
        }),
      ).rejects.toMatchObject({ name: 'ZodError' });

      await expect(
        changeOwnPassword.execute({
          userId: 'user-ana',
          currentPin: '0000',
          newPassword: 'ClaveNueva1',
        }),
      ).rejects.toMatchObject({ code: 'INVALID_PIN' });

      const changed = await changeOwnPassword.execute({
        userId: 'user-ana',
        currentPin: '1234',
        newPassword: 'ClaveNueva1',
      });
      expect(changed.passwordHash).not.toBeNull();
      await expect(
        authenticateWithPassword.execute({ userId: 'user-ana', password: 'ClaveNueva1' }),
      ).resolves.toMatchObject({ id: 'user-ana' });
      expect(
        database.state.auditLogs.some((entry) => entry.action === 'USER_PASSWORD_CHANGED'),
      ).toBe(true);
      expect(database.state.auditLogs.at(-1)?.detailsJson ?? '').not.toContain('ClaveNueva1');
    });
  });

  describe('supervisor authorization', () => {
    it('acepta el PIN correcto de un supervisor o administrador', async () => {
      const sofia = await authorizeSupervisor.execute({
        authorizerUserId: 'user-sofia',
        pin: '9999',
      });
      expect(sofia.user.role).toBe('SUPERVISOR');
      expect(database.state.auditLogs.at(-1)).toMatchObject({
        action: 'AUTHORIZATION_GRANTED',
        authorizerUserId: 'user-sofia',
      });

      const admin = await authorizeSupervisor.execute({
        authorizerUserId: 'user-admin',
        pin: '2468',
      });
      expect(admin.user.role).toBe('ADMIN');
    });

    it('rechaza a un cajero aunque su PIN sea correcto', async () => {
      await expect(
        authorizeSupervisor.execute({ authorizerUserId: 'user-ana', pin: '1234' }),
      ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
    });

    it('persiste intentos fallidos y bloquea al autorizador tras 5 fallos', async () => {
      for (let attempt = 1; attempt <= 4; attempt += 1) {
        await expect(
          authorizeSupervisor.execute({ authorizerUserId: 'user-sofia', pin: '0000' }),
        ).rejects.toMatchObject({ code: 'INVALID_PIN' });
        expect(
          database.state.users.find((user) => user.id === 'user-sofia')?.failedPinAttempts,
        ).toBe(attempt);
      }

      await expect(
        authorizeSupervisor.execute({ authorizerUserId: 'user-sofia', pin: '0000' }),
      ).rejects.toMatchObject({ code: 'USER_LOCKED' });

      const locked = database.state.users.find((user) => user.id === 'user-sofia');
      expect(locked?.lockedUntil).not.toBeNull();
      expect(locked?.failedPinAttempts).toBe(0);

      await expect(
        authorizeSupervisor.execute({ authorizerUserId: 'user-sofia', pin: '9999' }),
      ).rejects.toMatchObject({ code: 'USER_LOCKED' });

      expect(
        database.state.auditLogs.filter((entry) => entry.action === 'AUTHORIZATION_FAILED'),
      ).toHaveLength(5);
    });

    it('no autoriza a un supervisor inactivo', async () => {
      database.state.users[2]!.active = false;
      await expect(
        authorizeSupervisor.execute({ authorizerUserId: 'user-sofia', pin: '9999' }),
      ).rejects.toMatchObject({ code: 'USER_INACTIVE' });
    });
  });
});
