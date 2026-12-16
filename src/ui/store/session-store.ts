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

interface SessionState {
  user: SessionUser | null;
  activeShift: CashShift | null;
  hydrated: boolean;
  setUser: (user: SessionUser | null) => void;
  setActiveShift: (shift: CashShift | null) => void;
  signOut: () => void;
}

export const useSessionStore = create<SessionState>()((set) => ({
  user: null,
  activeShift: null,
  hydrated: false,
  setUser: (user) =>
    set({ user: user ? toSessionUser(user) : null, activeShift: null, hydrated: true }),
  setActiveShift: (activeShift) => set({ activeShift, hydrated: true }),
  signOut: () => set({ user: null, activeShift: null, hydrated: true }),
}));

/** Typed helper for imperative code paths outside React components. */
export function requireSessionUser(): SessionUser {
  const user = useSessionStore.getState().user;
  if (!user) {
    throw new Error('No hay una sesión activa.');
  }
  return user;
}
