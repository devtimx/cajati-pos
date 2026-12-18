import {
  ChartColumn,
  CircleUserRound,
  LogOut,
  Package,
  ReceiptText,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Store,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { UserRole } from '../../core/domain/entities';
import type { SessionUser } from '../store/session-store';

export type ModuleId =
  | 'pos'
  | 'inventory'
  | 'shifts'
  | 'customers'
  | 'reports'
  | 'settings'
  | 'users';

interface NavItem {
  id: ModuleId;
  label: string;
  icon: LucideIcon;
  adminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'pos', label: 'Caja', icon: ShoppingCart },
  { id: 'inventory', label: 'Inventario', icon: Package },
  { id: 'shifts', label: 'Turnos', icon: Wallet },
  { id: 'customers', label: 'Clientes', icon: Users },
  { id: 'reports', label: 'Reportes', icon: ChartColumn },
  { id: 'settings', label: 'Ajustes', icon: Settings },
  { id: 'users', label: 'Usuarios', icon: ShieldCheck, adminOnly: true },
];

const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: 'Administrador',
  SUPERVISOR: 'Supervisor',
  CASHIER: 'Cajero',
};

interface SidebarProps {
  activeId: ModuleId;
  user: SessionUser;
  onNavigate: (id: ModuleId) => void;
  onLogout: () => void;
  onOpenAccount: () => void;
}

export function Sidebar({
  activeId,
  user,
  onNavigate,
  onLogout,
  onOpenAccount,
}: SidebarProps) {
  const items = NAV_ITEMS.filter((item) => !item.adminOnly || user.role === 'ADMIN');

  return (
    <aside className="sticky top-0 z-30 flex w-full shrink-0 items-center gap-2 border-b border-line bg-panel/95 px-3 py-2 backdrop-blur lg:h-dvh lg:w-[92px] lg:flex-col lg:border-b-0 lg:border-r lg:px-3 lg:py-5">
      <div className="flex items-center gap-2 lg:flex-col lg:gap-1">
        <div
          className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent text-lg font-black text-canvas shadow-[0_0_30px_-8px_rgba(34,197,94,0.8)]"
          aria-hidden="true"
        >
          C
        </div>
        <div className="lg:text-center">
          <p className="text-sm font-bold leading-none tracking-tight">CajaTi</p>
          <p className="mt-1 text-[9px] font-medium uppercase tracking-[0.18em] text-subtle">
            POS
          </p>
        </div>
      </div>

      <div className="mx-2 hidden h-px w-10 bg-line lg:block" />

      <nav
        aria-label="Módulos principales"
        className="no-scrollbar flex flex-1 gap-1 overflow-x-auto lg:flex-col lg:overflow-visible"
      >
        {items.map((item) => {
          const Icon = item.icon;
          const active = activeId === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              aria-label={item.label}
              title={item.label}
              onClick={() => onNavigate(item.id)}
              className={[
                'group flex min-h-11 min-w-14 flex-col items-center justify-center gap-1 rounded-2xl px-2.5 py-2 text-[10px] font-semibold transition-colors',
                active
                  ? 'bg-accent/12 text-accent'
                  : 'text-muted hover:bg-panel-soft hover:text-ink',
              ].join(' ')}
            >
              <Icon size={20} strokeWidth={active ? 2.4 : 1.9} aria-hidden="true" />
              <span className="whitespace-nowrap">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="hidden lg:flex lg:flex-col lg:items-center lg:gap-3">
        <button
          type="button"
          onClick={onOpenAccount}
          aria-label="Mi cuenta"
          title="Mi cuenta"
          className="flex h-10 w-10 items-center justify-center rounded-full border border-line bg-panel-soft text-muted transition-colors hover:border-accent/40 hover:text-accent"
        >
          <CircleUserRound size={19} aria-hidden="true" />
        </button>
        <div className="text-center">
          <p className="text-[10px] font-semibold text-ink">{user.name}</p>
          <p className="mt-0.5 text-[9px] text-subtle">{ROLE_LABELS[user.role]}</p>
        </div>
        <button
          type="button"
          onClick={onOpenAccount}
          aria-label="Mi cuenta"
          title="Mi cuenta"
          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-panel-soft px-2 py-2 text-[10px] font-semibold text-muted transition-colors hover:text-accent"
        >
          <CircleUserRound size={14} aria-hidden="true" />
          Mi cuenta
        </button>
        <button
          type="button"
          onClick={onLogout}
          aria-label="Cerrar sesión"
          title="Cerrar sesión"
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-panel-soft text-muted transition-colors hover:border-danger/40 hover:text-danger"
        >
          <LogOut size={15} aria-hidden="true" />
        </button>
      </div>

      <div className="flex items-center gap-1.5 lg:hidden">
        <button
          type="button"
          onClick={onOpenAccount}
          aria-label="Mi cuenta"
          className="flex items-center gap-1.5 rounded-full border border-line bg-panel-soft px-2.5 py-1.5 text-[10px] font-semibold text-muted"
        >
          <CircleUserRound size={14} aria-hidden="true" />
          Mi cuenta
        </button>
        <button
          type="button"
          onClick={onLogout}
          aria-label="Cerrar sesión"
          className="flex items-center gap-1.5 rounded-full border border-line bg-panel-soft px-2.5 py-1.5 text-[10px] font-semibold text-muted transition-colors hover:text-danger"
        >
          <Store size={14} className="text-accent" aria-hidden="true" />
          Salir
        </button>
      </div>

      <div className="hidden lg:block" aria-hidden="true">
        <ReceiptText size={16} className="text-line" />
      </div>
    </aside>
  );
}
