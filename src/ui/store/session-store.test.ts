import { beforeEach, describe, expect, it } from 'vitest';
import type { User } from '../../core/domain/entities';
import {
  requireSessionUser,
  toSessionUser,
  useSessionStore,
  type SessionUser,
} from './session-store';

function fullUser(): User {
  return {
    id: 'user-admin',
    name: 'Diego Admin',
    role: 'ADMIN',
    active: true,
    pinHash: 'pbkdf2$secret-hash',
    passwordHash: null,
    failedPinAttempts: 0,
    lockedUntil: null,
  };
}

describe('session store sanitization', () => {
  beforeEach(() => {
    useSessionStore.getState().signOut();
  });

  it('strips credential fields when mapping the core User to SessionUser', () => {
    const mapped = toSessionUser(fullUser());

    expect(mapped).toEqual({
      id: 'user-admin',
      name: 'Diego Admin',
      role: 'ADMIN',
      active: true,
    });
    expect(Object.keys(mapped).sort()).toEqual(['active', 'id', 'name', 'role']);
    expect('pinHash' in mapped).toBe(false);
  });

  it('stores only sanitized identity even if an extra field reaches setUser', () => {
    const store = useSessionStore.getState();
    store.setUser(fullUser() as unknown as SessionUser);

    const sessionUser = useSessionStore.getState().user;
    expect(sessionUser).toEqual({
      id: 'user-admin',
      name: 'Diego Admin',
      role: 'ADMIN',
      active: true,
    });
    expect(Object.keys(sessionUser ?? {})).not.toContain('pinHash');
    expect(requireSessionUser()).not.toHaveProperty('pinHash');
    expect(requireSessionUser().name).toBe('Diego Admin');
  });

  it('clears the active shift on login and sign out', () => {
    const store = useSessionStore.getState();
    store.setActiveShift({
      id: 'shift-1',
      userId: 'user-admin',
      openedAt: new Date(),
      closedAt: null,
      openingCashCents: 0,
      expectedCashCents: null,
      declaredCashCents: null,
      differenceCents: null,
      notes: null,
      status: 'OPEN',
    });
    expect(useSessionStore.getState().activeShift?.id).toBe('shift-1');

    store.setUser(toSessionUser(fullUser()));
    expect(useSessionStore.getState().activeShift).toBeNull();

    store.setActiveShift({
      id: 'shift-2',
      userId: 'user-admin',
      openedAt: new Date(),
      closedAt: null,
      openingCashCents: 0,
      expectedCashCents: null,
      declaredCashCents: null,
      differenceCents: null,
      notes: null,
      status: 'OPEN',
    });
    store.signOut();
    expect(useSessionStore.getState().user).toBeNull();
    expect(useSessionStore.getState().activeShift).toBeNull();
    expect(() => requireSessionUser()).toThrow();
  });

  it('tracks inactivity and resets the timer on activity', () => {
    const store = useSessionStore.getState();
    store.setUser(toSessionUser(fullUser()));
    const startedAt = useSessionStore.getState().lastActivityAt;
    expect(startedAt).not.toBeNull();

    store.touchActivity(1_000);
    expect(useSessionStore.getState().lastActivityAt).toBe(1_000);
    expect(useSessionStore.getState().isInactive(1_000 + 14 * 60 * 1000)).toBe(false);
    expect(useSessionStore.getState().isInactive(1_000 + 15 * 60 * 1000)).toBe(true);

    store.signOut();
    expect(useSessionStore.getState().lastActivityAt).toBeNull();
    expect(useSessionStore.getState().isInactive(999_999_999)).toBe(false);
  });

  it('revalidates identity without dropping the active shift', () => {
    const store = useSessionStore.getState();
    store.setUser(toSessionUser(fullUser()));
    store.setActiveShift({
      id: 'shift-keep',
      userId: 'user-admin',
      openedAt: new Date(),
      closedAt: null,
      openingCashCents: 0,
      expectedCashCents: null,
      declaredCashCents: null,
      differenceCents: null,
      notes: null,
      status: 'OPEN',
    });

    store.refreshUser({ ...toSessionUser(fullUser()), name: 'Diego Actualizado' });
    expect(useSessionStore.getState().user?.name).toBe('Diego Actualizado');
    expect(useSessionStore.getState().activeShift?.id).toBe('shift-keep');
    expect(Object.keys(useSessionStore.getState().user ?? {}).sort()).toEqual([
      'active',
      'id',
      'name',
      'role',
    ]);
  });
});
