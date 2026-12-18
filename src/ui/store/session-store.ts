import { create } from 'zustand';
import type { CashShift, User } from '../../core/domain/entities';

/**
 * UI session identity intentionally excludes `pinHash`, lockout state and any
 * future credential fields. The core `User` contract is unchanged; the UI
 * boundary strips it via `toSessionUser` before storing anything in memory.
 */
export type SessionUser = Pick<User, 'id' | 'name' | 'role' | 'active'>;

export function toSessionUser(user: SessionUser): SessionUser {
  return {
    id: user.id,
    name: user.name,
    role: user.role,
    active: user.active,
  };
}

/** POS registers may stay idle between customers; lock after 15 minutes. */
export const SESSION_INACTIVITY_LIMIT_MS = 15 * 60 * 1000;

interface SessionState {
  user: SessionUser | null;
  activeShift: CashShift | null;
  hydrated: boolean;
  /** Epoch milliseconds of the last user interaction, null while signed out. */
  lastActivityAt: number | null;
  setUser: (user: SessionUser | null) => void;
  /** Updates identity without clearing the active shift (revalidation). */
  refreshUser: (user: SessionUser) => void;
  setActiveShift: (shift: CashShift | null) => void;
  touchActivity: (now?: number) => void;
  isInactive: (now?: number) => boolean;
  signOut: () => void;
}

export const useSessionStore = create<SessionState>()((set, get) => ({
  user: null,
  activeShift: null,
  hydrated: false,
  lastActivityAt: null,
  setUser: (user) =>
    set({
      user: user ? toSessionUser(user) : null,
      activeShift: null,
      hydrated: true,
      lastActivityAt: user ? Date.now() : null,
    }),
  refreshUser: (user) =>
    set((state) => ({
      user: state.user ? toSessionUser(user) : null,
      hydrated: true,
    })),
  setActiveShift: (activeShift) => set({ activeShift, hydrated: true }),
  touchActivity: (now = Date.now()) =>
    set((state) => (state.user ? { lastActivityAt: now } : {})),
  isInactive: (now = Date.now()) => {
    const { user, lastActivityAt } = get();
    return (
      user !== null &&
      lastActivityAt !== null &&
      now - lastActivityAt >= SESSION_INACTIVITY_LIMIT_MS
    );
  },
  signOut: () =>
    set({ user: null, activeShift: null, hydrated: true, lastActivityAt: null }),
}));

/** Typed helper for imperative code paths outside React components. */
export function requireSessionUser(): SessionUser {
  const user = useSessionStore.getState().user;
  if (!user) {
    throw new Error('No hay una sesión activa.');
  }
  return user;
}
