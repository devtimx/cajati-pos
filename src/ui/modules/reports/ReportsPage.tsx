import {
  BadgeDollarSign,
  ChartColumn,
  CircleAlert,
  Download,
  LoaderCircle,
  Package,
  ReceiptText,
  RefreshCw,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { salesReportToCsv, type SalesReport } from '../../../core/domain/reporting';
import type { SessionUser } from '../../store/session-store';
import { isAppError } from '../../../core/domain/errors';
import { formatCents } from '../../../core/domain/money';
import { appContainer } from '../../composition-root';
import { saveTextFile } from '../../lib/download';
import { formatDateTime, formatQuantity, paymentMethodLabel } from '../../lib/format';

interface ReportsPageProps {
  user: SessionUser;
}

type PresetId = 'today' | 'yesterday' | 'week' | 'month';

const PRESETS: Array<{ id: PresetId; label: string }> = [
  { id: 'today', label: 'Hoy' },
  { id: 'yesterday', label: 'Ayer' },
  { id: 'week', label: '7 días' },
  { id: 'month', label: 'Este mes' },
];

function startOfDay(date: Date): Date {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

function endOfDay(date: Date): Date {
  const next = new Date(date);
  next.setHours(23, 59, 59, 999);
  return next;
}

function toDateInput(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function fromDateInput(value: string, edge: 'start' | 'end'): Date | null {
  if (!value) {
    return null;
  }
  const [year, month, day] = value.split('-').map(Number);
  if (!year || !month || !day) {
    return null;
  }
  const date = new Date(year, month - 1, day);
  return edge === 'start' ? startOfDay(date) : endOfDay(date);
}

function presetRange(id: PresetId): { from: Date; to: Date } {
  const now = new Date();
  if (id === 'yesterday') {
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    return { from: startOfDay(yesterday), to: endOfDay(yesterday) };
  }
  if (id === 'week') {
    const weekAgo = new Date(now);
    weekAgo.setDate(now.getDate() - 6);
    return { from: startOfDay(weekAgo), to: endOfDay(now) };
  }
  if (id === 'month') {
    const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
    return { from: startOfDay(firstDay), to: endOfDay(now) };
  }
  return { from: startOfDay(now), to: endOfDay(now) };
}

function errorMessage(caught: unknown, fallback: string): string {
  if (isAppError(caught)) {
    return caught.message;
  }
  return caught instanceof Error ? caught.message : fallback;
}

function MetricCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'default',
}: {
  label: string;
  value: string;
  hint?: string;
  icon: typeof Wallet;
  tone?: 'default' | 'accent' | 'warning';
}) {
  const toneClass =
    tone === 'accent'
      ? 'text-accent'
      : tone === 'warning'
        ? 'text-warning'
        : 'text-ink';
  return (
    <div className="rounded-2xl border border-line bg-panel p-3.5">
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">{label}</p>
        <Icon
          size={15}
          className={tone === 'default' ? 'text-subtle' : toneClass}
          aria-hidden="true"
        />
      </div>
      <p className={`tabular mt-1.5 text-xl font-black tracking-tight ${toneClass}`}>{value}</p>
      {hint && <p className="mt-0.5 text-[10px] text-subtle">{hint}</p>}
    </div>
  );
}

export function ReportsPage({ user }: ReportsPageProps) {
  const canView = user.role === 'ADMIN' || user.role === 'SUPERVISOR';
  const initial = useMemo(() => presetRange('today'), []);
  const [preset, setPreset] = useState<PresetId | 'custom'>('today');
  const [fromInput, setFromInput] = useState(toDateInput(initial.from));
  const [toInput, setToInput] = useState(toDateInput(initial.to));
  const [report, setReport] = useState<SalesReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const load = useCallback(
    async (from: Date, to: Date) => {
      setLoading(true);
      setError(null);
      try {
        const result = await appContainer.getSalesReport.execute({
          actorUserId: user.id,
          from,
          to,
        });
        setReport(result);
      } catch (caught) {
        setReport(null);
        setError(errorMessage(caught, 'No se pudo generar el reporte.'));
      } finally {
        setLoading(false);
      }
    },
    [user.id],
  );

  const applyRange = useCallback(
    (from: Date, to: Date) => {
      setFromInput(toDateInput(from));
      setToInput(toDateInput(to));
      void load(from, to);
    },
    [load],
  );

  useEffect(() => {
    if (!canView) {
      return;
    }
    const range = presetRange('today');
    void load(range.from, range.to);
  }, [canView, load]);

  const selectPreset = (id: PresetId) => {
    setPreset(id);
    const range = presetRange(id);
    applyRange(range.from, range.to);
  };

  const generateCustom = () => {
    const from = fromDateInput(fromInput, 'start');
    const to = fromDateInput(toInput, 'end');
    if (!from || !to) {
      setError('Selecciona un rango de fechas válido.');
      return;
    }
    setPreset('custom');
    void load(from, to);
  };

  const exportCsv = async () => {
    if (!report || exporting) {
      return;
    }
    setExporting(true);
    setExportError(null);
    setExportNotice(null);
    try {
      const stamp = toDateInput(report.to);
      const fileName = `reporte-ventas-${stamp}.csv`;
      const saved = await saveTextFile(fileName, salesReportToCsv(report), 'text/csv');
      if (saved.status === 'cancelled') {
        setExportError('Guardado cancelado. El archivo CSV no se escribió.');
        return;
      }
      setExportNotice(`Reporte exportado: ${fileName}`);
    } catch (caught) {
      setExportError(errorMessage(caught, 'No se pudo exportar el reporte a CSV.'));
    } finally {
      setExporting(false);
    }
  };

  if (!canView) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-panel-soft text-subtle">
          <ChartColumn size={24} aria-hidden="true" />
        </span>
        <p className="text-sm font-semibold text-ink">Acceso restringido</p>
        <p className="max-w-sm text-xs text-muted">
          Los reportes de ventas están disponibles para administradores y supervisores.
        </p>
      </main>
    );
  }

  const maxPayment = report
    ? Math.max(1, ...report.payments.map((payment) => payment.amountCents))
    : 1;

  return (
    <main className="flex min-w-0 flex-1 flex-col gap-4 p-3 sm:p-5 lg:min-h-0 lg:overflow-hidden">
      <header className="flex shrink-0 flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-bold tracking-tight text-ink sm:text-xl">Reportes</h1>
            {report && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel-soft px-2 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                <ReceiptText size={12} aria-hidden="true" />
                {report.salesCount} ventas
              </span>
            )}
          </div>
          <p className="mt-1 text-[11px] text-muted">
            {report
              ? `Del ${formatDateTime(report.from)} al ${formatDateTime(report.to)}`
              : 'Resumen de ventas, impuestos, utilidad y stock bajo.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {PRESETS.map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => selectPreset(option.id)}
              className={[
                'h-9 rounded-xl border px-3 text-[11px] font-semibold transition-colors',
                preset === option.id
                  ? 'border-accent/60 bg-accent/10 text-accent'
                  : 'border-line bg-panel text-muted hover:text-ink',
              ].join(' ')}
            >
              {option.label}
            </button>
          ))}
          <div className="flex items-center gap-1.5 rounded-xl border border-line bg-panel px-2 py-1">
            <input
              type="date"
              value={fromInput}
              onChange={(event) => setFromInput(event.target.value)}
              aria-label="Fecha inicial"
              className="h-7 bg-transparent text-[11px] text-ink outline-none"
            />
            <span className="text-[10px] text-subtle">a</span>
            <input
              type="date"
              value={toInput}
              onChange={(event) => setToInput(event.target.value)}
              aria-label="Fecha final"
              className="h-7 bg-transparent text-[11px] text-ink outline-none"
            />
            <button
              type="button"
              onClick={generateCustom}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-muted hover:bg-panel-soft hover:text-ink"
              aria-label="Aplicar rango"
              title="Aplicar rango"
            >
              <RefreshCw size={13} aria-hidden="true" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => void exportCsv()}
            disabled={!report || loading || exporting}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 text-[11px] font-semibold text-ink transition-colors hover:bg-panel-soft disabled:cursor-not-allowed disabled:opacity-40"
          >
            {exporting ? (
              <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
            ) : (
              <Download size={14} aria-hidden="true" />
            )}
            Exportar CSV
          </button>
        </div>
      </header>

      {error && (
        <div className="rounded-2xl border border-danger/30 bg-danger/5 px-4 py-3 text-xs text-danger">
          {error}
        </div>
      )}
      {exportError && (
        <div
          role="alert"
          className="rounded-2xl border border-danger/30 bg-danger/5 px-4 py-2.5 text-xs text-danger"
        >
          {exportError}
        </div>
      )}
      {exportNotice && (
        <div
          role="status"
          className="rounded-2xl border border-accent/30 bg-accent/5 px-4 py-2.5 text-xs text-accent"
        >
          {exportNotice}
        </div>
      )}

      {loading ? (
        <div className="flex flex-1 items-center justify-center gap-2 py-16 text-sm text-muted">
          <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
          Calculando reporte…
        </div>
      ) : report ? (
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-0.5">
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              label="Ventas netas"
              value={formatCents(report.netSalesCents)}
              hint={
                report.returnsCents > 0
                  ? `Bruto ${formatCents(report.grossSalesCents)} · Dev. ${formatCents(report.returnsCents)}`
                  : `Bruto ${formatCents(report.grossSalesCents)}`
              }
              icon={Wallet}
              tone="accent"
            />
            <MetricCard
              label="Ticket promedio"
              value={formatCents(report.averageTicketCents)}
              hint={`${report.salesCount} tickets`}
              icon={ReceiptText}
            />
            <MetricCard
              label="Utilidad estimada"
              value={formatCents(report.profitCents)}
              hint={`Costo ${formatCents(report.costCents)}`}
              icon={TrendingUp}
              tone={report.profitCents >= 0 ? 'accent' : 'warning'}
            />
            <MetricCard
              label="Impuestos"
              value={formatCents(report.taxIvaCents + report.taxIepsCents)}
              hint={`IVA ${formatCents(report.taxIvaCents)} · IEPS ${formatCents(report.taxIepsCents)}`}
              icon={BadgeDollarSign}
            />
          </section>

          <section className="grid gap-4 xl:grid-cols-2">
            <div className="rounded-[24px] border border-line bg-panel p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-ink">Formas de pago</h2>
                <span className="text-[10px] text-subtle">
                  Descuentos {formatCents(report.discountCents)}
                  {report.returnsCents > 0
                    ? ` · Devoluciones ${formatCents(report.returnsCents)}`
                    : ''}
                </span>
              </div>
              <ul className="mt-3 space-y-2.5">
                {report.payments.map((payment) => (
                  <li key={payment.method}>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-ink">
                        {paymentMethodLabel(payment.method)}
                        <span className="ml-1 text-subtle">({payment.count})</span>
                      </span>
                      <span className="tabular font-bold text-muted">
                        {formatCents(payment.amountCents)}
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-panel-soft">
                      <div
                        className="h-full rounded-full bg-accent/80"
                        style={{
                          width: `${Math.round((payment.amountCents / maxPayment) * 100)}%`,
                        }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-[24px] border border-line bg-panel p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-ink">Productos más vendidos</h2>
                <span className="text-[10px] text-subtle">Top 10 por ingreso</span>
              </div>
              {report.topProducts.length === 0 ? (
                <p className="py-8 text-center text-xs text-muted">
                  Sin ventas en el periodo seleccionado.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-line-soft">
                  {report.topProducts.map((product, index) => (
                    <li
                      key={product.productId}
                      className="flex items-center gap-3 py-2 text-[11px]"
                    >
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-panel-soft text-[10px] font-bold text-muted">
                        {index + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-ink">{product.name}</p>
                        <p className="text-[10px] text-subtle">
                          {formatQuantity(product.quantity)} vendidos
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="tabular font-bold text-ink">
                          {formatCents(product.revenueCents)}
                        </p>
                        <p
                          className={[
                            'tabular text-[10px]',
                            product.profitCents >= 0 ? 'text-accent' : 'text-danger',
                          ].join(' ')}
                        >
                          {formatCents(product.profitCents)} util.
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <section className="rounded-[24px] border border-line bg-panel p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-ink">Stock bajo</h2>
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-warning">
                <CircleAlert size={12} aria-hidden="true" />
                {report.lowStockProducts.length} productos
              </span>
            </div>
            {report.lowStockProducts.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted">
                Todo el inventario está por encima del mínimo.
              </p>
            ) : (
              <ul className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {report.lowStockProducts.map((product) => (
                  <li
                    key={product.id}
                    className="flex items-center gap-2 rounded-xl border border-warning/20 bg-warning/5 px-3 py-2"
                  >
                    <Package size={14} className="text-warning" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11px] font-semibold text-ink">{product.name}</p>
                      <p className="text-[10px] text-subtle">
                        Mínimo {formatQuantity(product.minStock)}
                      </p>
                    </div>
                    <span className="tabular text-xs font-bold text-warning">
                      {formatQuantity(product.stock)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <p className="pb-1 text-center text-[10px] text-subtle">
            Generado el {formatDateTime(report.generatedAt)}
          </p>
        </div>
      ) : null}
    </main>
  );
}
