import { create } from 'zustand';
import type { CashShift, User } from '../../core/domain/entities';

interface SessionState {
  user: User | null;
  activeShift: CashShift | null;
  hydrated: boolean;
  setUser: (user: User | null) => void;
  setActiveShift: (shift: CashShift | null) => void;
  signOut: () => void;
}

export const useSessionStore = create<SessionState>()((set) => ({
  user: null,
  activeShift: null,
  hydrated: false,
  setUser: (user) => set({ user, activeShift: null, hydrated: true }),
  setActiveShift: (activeShift) => set({ activeShift, hydrated: true }),
  signOut: () => set({ user: null, activeShift: null, hydrated: true }),
}));

/** Typed helper for imperative code paths outside React components. */
export function requireSessionUser(): User {
  const user = useSessionStore.getState().user;
  if (!user) {
    throw new Error('No hay una sesión activa.');
  }
  return user;
}
