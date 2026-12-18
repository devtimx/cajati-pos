import { useCallback, useEffect, useState } from 'react';
import { NoticeToast } from './components/NoticeToast';
import { Sidebar, type ModuleId } from './components/Sidebar';
import { appContainer, type BootstrapInfo } from './composition-root';
import { refreshActiveShift } from './lib/active-shift';
import { AccountModal } from './modules/auth/AccountModal';
import { LoginScreen } from './modules/auth/LoginScreen';
import { SetupScreen } from './modules/auth/SetupScreen';
import { CustomersPage } from './modules/customers/CustomersPage';
import { InventoryPage } from './modules/inventory/InventoryPage';
import { PosPage } from './modules/pos/PosPage';
import { ReportsPage } from './modules/reports/ReportsPage';
import { SettingsPage } from './modules/settings/SettingsPage';
import { ShiftPage } from './modules/shifts/ShiftPage';
import { UsersPage } from './modules/users/UsersPage';
import { usePosStore } from './store/pos-store';
import {
  toSessionUser,
  useSessionStore,
  type SessionUser,
} from './store/session-store';
import { useSettingsStore } from './store/settings-store';

interface AppProps {
  bootstrap: BootstrapInfo;
}

const ACTIVITY_EVENTS: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'touchstart'];

export function App({ bootstrap }: AppProps) {
  const user = useSessionStore((state) => state.user);
  const [moduleId, setModuleId] = useState<ModuleId>('pos');
  const [setupRequired, setSetupRequired] = useState(bootstrap.setupRequired);
  const [accountOpen, setAccountOpen] = useState(false);
  const [loginNotice, setLoginNotice] = useState<string | null>(null);

  const clearUiSession = useCallback((notice: string | null) => {
    useSessionStore.getState().signOut();
    usePosStore.getState().clearCart();
    usePosStore.getState().resetShiftSummary();
    setAccountOpen(false);
    setModuleId('pos');
    setLoginNotice(notice);
  }, []);

  useEffect(() => {
    void useSettingsStore.getState().load();
  }, []);

  useEffect(() => {
    if (!user) {
      return;
    }
    let active = true;
    void refreshActiveShift(user.id, () => active);
    return () => {
      active = false;
    };
  }, [user]);

  useEffect(() => {
    const userId = user?.id;
    if (!userId) {
      return;
    }

    const markActivity = () => {
      useSessionStore.getState().touchActivity();
    };
    for (const eventName of ACTIVITY_EVENTS) {
      window.addEventListener(eventName, markActivity, { passive: true });
    }

    const lockIfInactive = () => {
      if (useSessionStore.getState().isInactive()) {
        clearUiSession('Sesión cerrada automáticamente tras 15 minutos de inactividad.');
      }
    };

    const revalidateUser = async () => {
      try {
        const current = await appContainer.users.findById(userId);
        if (!useSessionStore.getState().user) {
          return;
        }
        if (!current || !current.active) {
          clearUiSession('Tu cuenta fue desactivada. Vuelve a iniciar sesión con un usuario activo.');
          return;
        }
        const fresh = toSessionUser(current);
        const session = useSessionStore.getState().user;
        if (
          session &&
          (session.name !== fresh.name ||
            session.role !== fresh.role ||
            session.active !== fresh.active)
        ) {
          useSessionStore.getState().refreshUser(fresh);
          if (fresh.role !== 'ADMIN') {
            setModuleId((currentModule) => (currentModule === 'users' ? 'pos' : currentModule));
          }
        }
      } catch {
        // A transient query failure must not kick an active cashier mid-sale.
      }
    };

    const onFocus = () => {
      void revalidateUser();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void revalidateUser();
      }
    };

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);
    const inactivityTimer = window.setInterval(lockIfInactive, 15_000);
    const revalidationTimer = window.setInterval(() => void revalidateUser(), 60_000);
    void revalidateUser();

    return () => {
      for (const eventName of ACTIVITY_EVENTS) {
        window.removeEventListener(eventName, markActivity);
      }
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.clearInterval(inactivityTimer);
      window.clearInterval(revalidationTimer);
    };
  }, [user?.id, clearUiSession]);

  const handleLogin = (authenticated: SessionUser) => {
    setLoginNotice(null);
    useSessionStore.getState().setUser(authenticated);
    setSetupRequired(false);
    setModuleId('pos');
  };

  const handleLogout = () => {
    clearUiSession(null);
  };

  if (!user && setupRequired) {
    return <SetupScreen onComplete={handleLogin} />;
  }

  if (!user) {
    return (
      <LoginScreen
        demo={bootstrap.demo}
        volatile={bootstrap.volatile}
        notice={loginNotice ?? bootstrap.notice}
        onLogin={handleLogin}
      />
    );
  }

  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh lg:flex-row lg:overflow-hidden">
      <Sidebar
        activeId={moduleId}
        user={user}
        onNavigate={setModuleId}
        onLogout={handleLogout}
        onOpenAccount={() => setAccountOpen(true)}
      />

      {moduleId === 'pos' ? (
        <PosPage />
      ) : moduleId === 'shifts' ? (
        <ShiftPage onGoToPos={() => setModuleId('pos')} />
      ) : moduleId === 'inventory' ? (
        <InventoryPage user={user} />
      ) : moduleId === 'customers' ? (
        <CustomersPage user={user} />
      ) : moduleId === 'reports' ? (
        <ReportsPage user={user} />
      ) : moduleId === 'settings' ? (
        <SettingsPage user={user} />
      ) : (
        <UsersPage user={user} />
      )}

      {accountOpen && (
        <AccountModal user={user} onClose={() => setAccountOpen(false)} />
      )}
      <NoticeToast />
    </div>
  );
}
