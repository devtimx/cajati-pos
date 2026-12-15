import { create } from 'zustand';
import type { BusinessSettings } from '../../core/domain/entities';
import { appContainer } from '../composition-root';

interface SettingsState {
  settings: BusinessSettings | null;
  loading: boolean;
  load: () => Promise<void>;
  setSettings: (settings: BusinessSettings) => void;
}

export const useSettingsStore = create<SettingsState>()((set, get) => ({
  settings: null,
  loading: false,
  load: async () => {
    if (get().loading) {
      return;
    }
    set({ loading: true });
    try {
      const settings = await appContainer.settings.get();
      set({ settings });
    } finally {
      set({ loading: false });
    }
  },
  setSettings: (settings) => set({ settings }),
}));

export function businessNameOf(settings: BusinessSettings | null): string {
  return settings?.businessName ?? 'CajaTi POS';
}
