import { useEffect, useState } from 'react';
import type { User } from '../core/domain/entities';
import { NoticeToast } from './components/NoticeToast';
import { Sidebar, type ModuleId } from './components/Sidebar';
import { appContainer, type BootstrapInfo } from './composition-root';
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
import { useSessionStore } from './store/session-store';
import { useSettingsStore } from './store/settings-store';

interface AppProps {
  bootstrap: BootstrapInfo;
}

export function App({ bootstrap }: AppProps) {
  const user = useSessionStore((state) => state.user);
  const [moduleId, setModuleId] = useState<ModuleId>('pos');
  const [setupRequired, setSetupRequired] = useState(bootstrap.setupRequired);

  useEffect(() => {
    void useSettingsStore.getState().load();
  }, []);

  useEffect(() => {
    if (!user) {
      return;
    }
    let active = true;
    appContainer.shifts
      .findOpenByUserId(user.id)
      .then((shift) => {
        if (active) {
          useSessionStore.getState().setActiveShift(shift);
        }
      })
      .catch(() => {
        if (active) {
          useSessionStore.getState().setActiveShift(null);
        }
      });
    return () => {
      active = false;
    };
  }, [user]);

  const handleLogin = (authenticated: User) => {
    useSessionStore.getState().setUser(authenticated);
    setSetupRequired(false);
    setModuleId('pos');
  };

  const handleLogout = () => {
    useSessionStore.getState().signOut();
    usePosStore.getState().clearCart();
    usePosStore.getState().resetShiftSummary();
    setModuleId('pos');
  };

  if (!user && setupRequired) {
    return <SetupScreen onComplete={handleLogin} />;
  }

  if (!user) {
    return (
      <LoginScreen
        demo={bootstrap.demo}
        volatile={bootstrap.volatile}
        notice={bootstrap.notice}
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

      <NoticeToast />
    </div>
  );
}
