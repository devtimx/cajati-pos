import {
  ChartColumn,
  CircleUserRound,
  Package,
  ReceiptText,
  Settings,
  ShoppingCart,
  Store,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { usePosStore } from '../store/pos-store';

interface NavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  active?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'pos', label: 'Caja', icon: ShoppingCart, active: true },
  { id: 'inventory', label: 'Inventario', icon: Package },
  { id: 'shifts', label: 'Turnos', icon: Wallet },
  { id: 'customers', label: 'Clientes', icon: Users },
  { id: 'reports', label: 'Reportes', icon: ChartColumn },
  { id: 'settings', label: 'Ajustes', icon: Settings },
];

export function Sidebar() {
  const showNotice = usePosStore((state) => state.showNotice);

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

      <nav aria-label="Módulos principales" className="no-scrollbar flex flex-1 gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={item.active ? 'page' : undefined}
              aria-label={item.label}
              title={item.label}
              onClick={() => {
                if (!item.active) {
                  showNotice(`${item.label} estará disponible en una siguiente entrega.`, 'info');
                }
              }}
              className={[
                'group flex min-h-11 min-w-14 flex-col items-center justify-center gap-1 rounded-2xl px-2.5 py-2 text-[10px] font-semibold transition-colors',
                item.active
                  ? 'bg-accent/12 text-accent'
                  : 'text-muted hover:bg-panel-soft hover:text-ink',
              ].join(' ')}
            >
              <Icon size={20} strokeWidth={item.active ? 2.4 : 1.9} aria-hidden="true" />
              <span className="whitespace-nowrap">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="hidden lg:flex lg:flex-col lg:items-center lg:gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-full border border-line bg-panel-soft text-muted">
          <CircleUserRound size={19} aria-hidden="true" />
        </div>
        <div className="text-center">
          <p className="text-[10px] font-semibold text-ink">Ana L.</p>
          <p className="mt-0.5 text-[9px] text-subtle">Cajera</p>
        </div>
        <div className="flex items-center gap-1 rounded-full bg-accent/10 px-2 py-1 text-[9px] font-semibold text-accent">
          <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />
          Local
        </div>
      </div>

      <div className="flex items-center gap-1.5 rounded-full border border-line bg-panel-soft px-2.5 py-1.5 lg:hidden">
        <Store size={14} className="text-accent" aria-hidden="true" />
        <span className="text-[10px] font-semibold text-muted">Local</span>
      </div>

      <div className="hidden lg:block" aria-hidden="true">
        <ReceiptText size={16} className="text-line" />
      </div>
    </aside>
  );
}
