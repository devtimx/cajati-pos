import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Boxes,
  CircleAlert,
  Download,
  FileSpreadsheet,
  History,
  LoaderCircle,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  InventoryMovement,
  Product,
  ProductUnit,
} from '../../../core/domain/entities';
import { isAppError } from '../../../core/domain/errors';
import { formatCents } from '../../../core/domain/money';
import { appContainer } from '../../composition-root';
import { ModalShell } from '../../components/ModalShell';
import { saveTextFile } from '../../lib/download';
import { formatDateTime, formatQuantity, unitLabel } from '../../lib/format';
import { centsToInput, parseMoneyInput } from '../../lib/money-input';
import type { SessionUser } from '../../store/session-store';

interface InventoryPageProps {
  user: SessionUser;
}

const UNIT_OPTIONS: Array<{ value: ProductUnit; label: string }> = [
  { value: 'PIECE', label: 'Pieza' },
  { value: 'KG', label: 'Kilogramo' },
  { value: 'LITER', label: 'Litro' },
  { value: 'PACKAGE', label: 'Paquete' },
];

interface ProductFormState {
  id: string | null;
  name: string;
  sku: string;
  barcode: string;
  categoryName: string;
  unit: ProductUnit;
  cost: string;
  price: string;
  wholesale: string;
  wholesaleMin: string;
  iva: string;
  ieps: string;
  iepsFixed: string;
  minStock: string;
  trackInventory: boolean;
  satProductKey: string;
  satUnitKey: string;
}

const EMPTY_FORM: ProductFormState = {
  id: null,
  name: '',
  sku: '',
  barcode: '',
  categoryName: '',
  unit: 'PIECE',
  cost: '0.00',
  price: '',
  wholesale: '',
  wholesaleMin: '',
  iva: '16',
  ieps: '0',
  iepsFixed: '0.00',
  minStock: '0',
  trackInventory: true,
  satProductKey: '01010101',
  satUnitKey: 'H87',
};

function formFromProduct(product: Product): ProductFormState {
  return {
    id: product.id,
    name: product.name,
    sku: product.sku ?? '',
    barcode: product.barcode ?? '',
    categoryName: product.categoryName ?? '',
    unit: product.unit,
    cost: centsToInput(product.costCents),
    price: centsToInput(product.priceCents),
    wholesale:
      product.wholesalePriceCents === null ? '' : centsToInput(product.wholesalePriceCents),
    wholesaleMin: product.wholesaleMinQty === null ? '' : String(product.wholesaleMinQty),
    iva: product.taxIvaBasisPoints === -1 ? 'exento' : String(product.taxIvaBasisPoints / 100),
    ieps: String(product.taxIepsBasisPoints / 100),
    iepsFixed: centsToInput(product.taxIepsFixedCentsPerUnit),
    minStock: String(product.minStock),
    trackInventory: product.trackInventory,
    satProductKey: product.satProductKey,
    satUnitKey: product.satUnitKey,
  };
}

function errorMessage(caught: unknown, fallback: string): string {
  if (isAppError(caught)) {
    return caught.message;
  }
  return caught instanceof Error ? caught.message : fallback;
}

function ivaToBasisPoints(value: string): -1 | 0 | 1600 {
  const normalized = value.trim().toLowerCase();
  if (normalized === 'exento' || normalized === 'exempt') {
    return -1;
  }
  return Number(normalized) === 0 ? 0 : 1600;
}

export function InventoryPage({ user }: InventoryPageProps) {
  const canManage = user.role === 'ADMIN';
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [form, setForm] = useState<ProductFormState | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [adjustTarget, setAdjustTarget] = useState<Product | null>(null);
  const [adjustType, setAdjustType] = useState<'IN_PURCHASE' | 'ADJUSTMENT' | 'RETURN'>(
    'IN_PURCHASE',
  );
  const [adjustQty, setAdjustQty] = useState('');
  const [adjustCost, setAdjustCost] = useState('');
  const [adjustNotes, setAdjustNotes] = useState('');
  const [adjustError, setAdjustError] = useState<string | null>(null);
  const [adjusting, setAdjusting] = useState(false);
  const [kardexTarget, setKardexTarget] = useState<Product | null>(null);
  const [kardex, setKardex] = useState<InventoryMovement[]>([]);
  const [kardexLoading, setKardexLoading] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const items = await appContainer.products.listAll();
      setProducts(items);
    } catch (caught) {
      setLoadError(errorMessage(caught, 'No se pudo cargar el inventario.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const visible = useMemo(() => {
    const text = search.trim().toLocaleLowerCase('es-MX');
    if (!text) {
      return products;
    }
    return products.filter((product) =>
      [product.name, product.sku, product.barcode]
        .filter(Boolean)
        .some((value) => value!.toLocaleLowerCase('es-MX').includes(text)),
    );
  }, [products, search]);

  const lowStockCount = products.filter(
    (product) => product.active && product.trackInventory && product.stock <= product.minStock,
  ).length;

  const openCreate = () => {
    setForm({ ...EMPTY_FORM });
    setFormError(null);
  };

  const openEdit = (product: Product) => {
    setForm(formFromProduct(product));
    setFormError(null);
  };

  const saveProduct = async () => {
    if (!form || saving) {
      return;
    }
    const priceCents = parseMoneyInput(form.price);
    const costCents = parseMoneyInput(form.cost || '0');
    const iepsFixed = parseMoneyInput(form.iepsFixed || '0');
    if (!form.name.trim()) {
      setFormError('El nombre es obligatorio.');
      return;
    }
    if (priceCents === null || priceCents <= 0) {
      setFormError('El precio debe ser mayor a cero.');
      return;
    }
    if (costCents === null || iepsFixed === null) {
      setFormError('Revisa los importes de costo e IEPS.');
      return;
    }

    const wholesaleCents = form.wholesale.trim() ? parseMoneyInput(form.wholesale) : null;
    if (form.wholesale.trim() && wholesaleCents === null) {
      setFormError('El precio de mayoreo no es válido.');
      return;
    }
    const wholesaleMin = form.wholesaleMin.trim() ? Number(form.wholesaleMin) : null;
    const minStock = form.minStock.trim() ? Number(form.minStock) : 0;
    if (
      (wholesaleMin !== null && (!Number.isFinite(wholesaleMin) || wholesaleMin <= 0)) ||
      !Number.isFinite(minStock) ||
      minStock < 0
    ) {
      setFormError('Revisa las cantidades de mayoreo y stock mínimo.');
      return;
    }

    const payload = {
      actorUserId: user.id,
      name: form.name.trim(),
      sku: form.sku.trim() || undefined,
      barcode: form.barcode.trim() || undefined,
      categoryName: form.categoryName.trim() || undefined,
      unit: form.unit,
      costCents,
      priceCents,
      wholesalePriceCents: wholesaleCents,
      wholesaleMinQty: wholesaleMin,
      taxIvaBasisPoints: ivaToBasisPoints(form.iva),
      taxIepsBasisPoints: Math.round(Number(form.ieps || '0') * 100),
      taxIepsFixedCentsPerUnit: iepsFixed,
      trackInventory: form.trackInventory,
      satProductKey: form.satProductKey.trim() || '01010101',
      satUnitKey: form.satUnitKey.trim() || 'H87',
      minStock,
    };

    setSaving(true);
    setFormError(null);
    try {
      if (form.id) {
        await appContainer.updateProduct.execute({ ...payload, productId: form.id });
      } else {
        await appContainer.createProduct.execute(payload);
      }
      setForm(null);
      await reload();
    } catch (caught) {
      setFormError(errorMessage(caught, 'No se pudo guardar el producto.'));
    } finally {
      setSaving(false);
    }
  };

  const deactivate = async (product: Product) => {
    if (!window.confirm(`¿Dar de baja "${product.name}"? Dejará de aparecer en Caja.`)) {
      return;
    }
    try {
      await appContainer.deactivateProduct.execute({ actorUserId: user.id, productId: product.id });
      await reload();
    } catch (caught) {
      window.alert(errorMessage(caught, 'No se pudo dar de baja el producto.'));
    }
  };

  const reactivate = async (product: Product) => {
    if (!window.confirm(`¿Reactivar "${product.name}"? Volverá a aparecer en Caja.`)) {
      return;
    }
    try {
      await appContainer.reactivateProduct.execute({ actorUserId: user.id, productId: product.id });
      await reload();
    } catch (caught) {
      window.alert(errorMessage(caught, 'No se pudo reactivar el producto.'));
    }
  };

  const openAdjust = (product: Product) => {
    setAdjustTarget(product);
    setAdjustType('IN_PURCHASE');
    setAdjustQty('');
    setAdjustCost(centsToInput(product.costCents));
    setAdjustNotes('');
    setAdjustError(null);
  };

  const submitAdjust = async () => {
    if (!adjustTarget || adjusting) {
      return;
    }
    const quantity = Number(adjustQty.replace(',', '.'));
    if (!Number.isFinite(quantity) || quantity === 0) {
      setAdjustError('Ingresa una cantidad distinta de cero.');
      return;
    }
    if (adjustType !== 'ADJUSTMENT' && quantity < 0) {
      setAdjustError('Las entradas y devoluciones deben ser positivas.');
      return;
    }
    const unitCostCents = parseMoneyInput(adjustCost || '0');
    if (unitCostCents === null) {
      setAdjustError('El costo no es válido.');
      return;
    }
    setAdjusting(true);
    setAdjustError(null);
    try {
      await appContainer.adjustStock.execute({
        actorUserId: user.id,
        productId: adjustTarget.id,
        type: adjustType,
        quantity,
        unitCostCents: adjustType === 'IN_PURCHASE' ? unitCostCents : undefined,
        notes: adjustNotes.trim() || undefined,
      });
      setAdjustTarget(null);
      await reload();
    } catch (caught) {
      setAdjustError(errorMessage(caught, 'No se pudo ajustar el inventario.'));
    } finally {
      setAdjusting(false);
    }
  };

  const openKardex = async (product: Product) => {
    setKardexTarget(product);
    setKardexLoading(true);
    setKardex([]);
    try {
      const movements = await appContainer.inventory.listMovements(product.id);
      setKardex(movements);
    } catch {
      setKardex([]);
    } finally {
      setKardexLoading(false);
    }
  };

  const exportCsv = async () => {
    if (exporting) {
      return;
    }
    setExporting(true);
    setExportNotice(null);
    setExportError(null);
    try {
      const result = await appContainer.exportProducts.execute({ actorUserId: user.id });
      const saved = await saveTextFile(result.fileName, result.content, 'text/csv');
      if (saved.status === 'cancelled') {
        setExportError('Guardado cancelado. El archivo CSV no se escribió.');
        return;
      }
      setExportNotice(`Catálogo exportado: ${result.fileName}`);
    } catch (caught) {
      setExportError(errorMessage(caught, 'No se pudo exportar el catálogo.'));
    } finally {
      setExporting(false);
    }
  };

  const submitImport = async () => {
    if (importing || !importText.trim()) {
      return;
    }
    setImporting(true);
    setImportError(null);
    setImportResult(null);
    try {
      const result = await appContainer.importProducts.execute({
        actorUserId: user.id,
        csv: importText,
      });
      setImportResult(
        `Importación completa: ${result.created} nuevos, ${result.updated} actualizados.`,
      );
      setImportText('');
      await reload();
    } catch (caught) {
      setImportError(errorMessage(caught, 'No se pudo importar el CSV.'));
    } finally {
      setImporting(false);
    }
  };

  return (
    <main className="flex min-w-0 flex-1 flex-col gap-4 p-3 sm:p-5 lg:min-h-0 lg:overflow-hidden">
      <header className="flex shrink-0 flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-bold tracking-tight text-ink sm:text-xl">Inventario</h1>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel-soft px-2 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
              <Package size={12} aria-hidden="true" />
              {products.length} productos
            </span>
            {lowStockCount > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-warning/30 bg-warning/10 px-2 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-warning">
                <CircleAlert size={12} aria-hidden="true" />
                {lowStockCount} con stock bajo
              </span>
            )}
          </div>
          <p className="mt-1 text-[11px] text-muted">
            El stock solo cambia mediante movimientos de Kardex auditados.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search
              size={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle"
              aria-hidden="true"
            />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar nombre, SKU o código"
              className="h-10 w-64 max-w-full rounded-xl border border-line bg-panel pl-9 pr-3 text-xs text-ink outline-none placeholder:text-subtle focus:border-accent/70"
            />
          </div>
          <button
            type="button"
            onClick={() => void reload()}
            aria-label="Actualizar"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-panel text-muted transition-colors hover:text-ink"
          >
            <RefreshCw size={15} aria-hidden="true" />
          </button>
          {canManage && (
            <>
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 text-xs font-semibold text-ink transition-colors hover:bg-panel-soft"
              >
                <Upload size={14} aria-hidden="true" />
                Importar
              </button>
              <button
                type="button"
                onClick={() => void exportCsv()}
                disabled={exporting}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 text-xs font-semibold text-ink transition-colors hover:bg-panel-soft disabled:opacity-50"
              >
                {exporting ? (
                  <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Download size={14} aria-hidden="true" />
                )}
                Exportar
              </button>
              <button
                type="button"
                onClick={openCreate}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-bold text-canvas transition-colors hover:bg-[#34d36f]"
              >
                <Plus size={15} aria-hidden="true" />
                Nuevo producto
              </button>
            </>
          )}
        </div>
      </header>

      {loadError && (
        <div className="rounded-2xl border border-danger/30 bg-danger/5 px-4 py-3 text-xs text-danger">
          {loadError}
        </div>
      )}
      {exportError && (
        <p
          role="alert"
          className="rounded-2xl border border-danger/30 bg-danger/5 px-4 py-2.5 text-xs text-danger"
        >
          {exportError}
        </p>
      )}
      {exportNotice && (
        <p
          role="status"
          className="rounded-2xl border border-accent/30 bg-accent/5 px-4 py-2.5 text-xs text-accent"
        >
          {exportNotice}
        </p>
      )}

      <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[28px] border border-line bg-panel shadow-[var(--shadow-panel)]">
        {loading ? (
          <div className="flex flex-1 items-center justify-center gap-2 py-16 text-sm text-muted">
            <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
            Cargando inventario…
          </div>
        ) : visible.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-panel-soft text-subtle">
              <Boxes size={24} aria-hidden="true" />
            </span>
            <p className="mt-3 text-sm font-semibold text-ink">Sin productos</p>
            <p className="mt-1 max-w-sm text-xs text-muted">
              {search
                ? 'No hay coincidencias para tu búsqueda.'
                : 'Crea tu primer producto para comenzar a vender.'}
            </p>
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-auto">
            <table className="w-full min-w-[820px] border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 bg-panel-soft text-[10px] uppercase tracking-[0.12em] text-subtle">
                <tr>
                  <th className="px-4 py-3 font-semibold">Producto</th>
                  <th className="px-4 py-3 font-semibold">Categoría</th>
                  <th className="px-4 py-3 text-right font-semibold">Costo</th>
                  <th className="px-4 py-3 text-right font-semibold">Precio</th>
                  <th className="px-4 py-3 text-right font-semibold">Stock</th>
                  <th className="px-4 py-3 text-right font-semibold">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {visible.map((product) => {
                  const low =
                    product.trackInventory && product.active && product.stock <= product.minStock;
                  return (
                    <tr key={product.id} className={product.active ? '' : 'opacity-50'}>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-ink">{product.name}</p>
                        <p className="text-[10px] text-subtle">
                          {product.sku ?? 'Sin SKU'}
                          {product.barcode ? ` · ${product.barcode}` : ''}
                          {product.active ? '' : ' · Inactivo'}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-muted">{product.categoryName ?? '—'}</td>
                      <td className="tabular px-4 py-3 text-right text-muted">
                        {formatCents(product.costCents)}
                      </td>
                      <td className="tabular px-4 py-3 text-right font-semibold text-ink">
                        {formatCents(product.priceCents)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <span
                          className={[
                            'tabular inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold',
                            low
                              ? 'bg-warning/15 text-warning'
                              : 'bg-panel-soft text-ink',
                          ].join(' ')}
                        >
                          {formatQuantity(product.stock)} {unitLabel(product.unit)}
                        </span>
                        <p className="mt-0.5 text-[9px] text-subtle">mín {product.minStock}</p>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => void openKardex(product)}
                            title="Kardex"
                            className="rounded-lg p-1.5 text-muted hover:bg-panel-soft hover:text-ink"
                          >
                            <History size={15} aria-hidden="true" />
                          </button>
                          {canManage && product.active && (
                            <>
                              <button
                                type="button"
                                onClick={() => openAdjust(product)}
                                title="Ajustar stock"
                                className="rounded-lg p-1.5 text-muted hover:bg-panel-soft hover:text-ink"
                              >
                                <ArrowUpFromLine size={15} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEdit(product)}
                                title="Editar"
                                className="rounded-lg p-1.5 text-muted hover:bg-panel-soft hover:text-ink"
                              >
                                <Pencil size={15} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void deactivate(product)}
                                title="Dar de baja"
                                className="rounded-lg p-1.5 text-muted hover:bg-danger/10 hover:text-danger"
                              >
                                <Trash2 size={15} aria-hidden="true" />
                              </button>
                            </>
                          )}
                          {canManage && !product.active && (
                            <button
                              type="button"
                              onClick={() => void reactivate(product)}
                              title="Reactivar"
                              className="rounded-lg p-1.5 text-muted hover:bg-accent/10 hover:text-accent"
                            >
                              <RotateCcw size={15} aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {form && (
        <ModalShell
          eyebrow={form.id ? 'Editar producto' : 'Nuevo producto'}
          title={form.id ? form.name || 'Producto' : 'Alta de producto'}
          onClose={() => setForm(null)}
          wide
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="sm:col-span-2">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Nombre</span>
              <input
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-accent/70"
              />
            </label>
            <label>
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">SKU</span>
              <input
                value={form.sku}
                onChange={(event) => setForm({ ...form, sku: event.target.value })}
                className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-accent/70"
              />
            </label>
            <label>
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Código de barras</span>
              <input
                value={form.barcode}
                onChange={(event) => setForm({ ...form, barcode: event.target.value })}
                className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-accent/70"
              />
            </label>
            <label>
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Categoría</span>
              <input
                value={form.categoryName}
                onChange={(event) => setForm({ ...form, categoryName: event.target.value })}
                placeholder="Se crea si no existe"
                className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-accent/70"
              />
            </label>
            <label>
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Unidad</span>
              <select
                value={form.unit}
                onChange={(event) =>
                  setForm({ ...form, unit: event.target.value as ProductUnit })
                }
                className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-accent/70"
              >
                {UNIT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Costo</span>
              <input
                value={form.cost}
                onChange={(event) => setForm({ ...form, cost: event.target.value })}
                inputMode="decimal"
                className="tabular mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-right text-sm text-ink outline-none focus:border-accent/70"
              />
            </label>
            <label>
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Precio</span>
              <input
                value={form.price}
                onChange={(event) => setForm({ ...form, price: event.target.value })}
                inputMode="decimal"
                className="tabular mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-right text-sm text-ink outline-none focus:border-accent/70"
              />
            </label>
            <label>
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Precio mayoreo</span>
              <input
                value={form.wholesale}
                onChange={(event) => setForm({ ...form, wholesale: event.target.value })}
                inputMode="decimal"
                placeholder="Opcional"
                className="tabular mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-right text-sm text-ink outline-none placeholder:text-subtle focus:border-accent/70"
              />
            </label>
            <label>
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Mayoreo desde</span>
              <input
                value={form.wholesaleMin}
                onChange={(event) => setForm({ ...form, wholesaleMin: event.target.value })}
                inputMode="decimal"
                placeholder="Opcional"
                className="tabular mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-right text-sm text-ink outline-none placeholder:text-subtle focus:border-accent/70"
              />
            </label>
            <label>
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">IVA</span>
              <select
                value={form.iva}
                onChange={(event) => setForm({ ...form, iva: event.target.value })}
                className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-accent/70"
              >
                <option value="16">16%</option>
                <option value="0">0%</option>
                <option value="exento">Exento</option>
              </select>
            </label>
            <label>
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">IEPS (%)</span>
              <input
                value={form.ieps}
                onChange={(event) => setForm({ ...form, ieps: event.target.value })}
                inputMode="decimal"
                className="tabular mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-right text-sm text-ink outline-none focus:border-accent/70"
              />
            </label>
            <label>
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Cuota IEPS por unidad</span>
              <input
                value={form.iepsFixed}
                onChange={(event) => setForm({ ...form, iepsFixed: event.target.value })}
                inputMode="decimal"
                className="tabular mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-right text-sm text-ink outline-none focus:border-accent/70"
              />
            </label>
            <label>
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Stock mínimo</span>
              <input
                value={form.minStock}
                onChange={(event) => setForm({ ...form, minStock: event.target.value })}
                inputMode="decimal"
                className="tabular mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-right text-sm text-ink outline-none focus:border-accent/70"
              />
            </label>
            <label className="flex items-center gap-2 pt-5 text-xs text-muted">
              <input
                type="checkbox"
                checked={form.trackInventory}
                onChange={(event) => setForm({ ...form, trackInventory: event.target.checked })}
                className="h-4 w-4 accent-[var(--color-accent)]"
              />
              Controlar inventario
            </label>
          </div>

          {formError && (
            <p role="alert" className="mt-3 rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-xs text-danger">
              {formError}
            </p>
          )}

          <div className="mt-5 flex gap-2">
            <button
              type="button"
              onClick={() => setForm(null)}
              disabled={saving}
              className="h-11 flex-1 rounded-xl border border-line text-xs font-semibold text-muted hover:bg-panel-soft disabled:opacity-40"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => void saveProduct()}
              disabled={saving}
              className="flex h-11 flex-[1.4] items-center justify-center gap-2 rounded-xl bg-accent text-xs font-bold text-canvas hover:bg-[#34d36f] disabled:opacity-50"
            >
              {saving && <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />}
              Guardar producto
            </button>
          </div>
        </ModalShell>
      )}

      {adjustTarget && (
        <ModalShell
          eyebrow="Kardex"
          title={`Ajustar ${adjustTarget.name}`}
          onClose={() => setAdjustTarget(null)}
        >
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['IN_PURCHASE', 'Entrada'],
                  ['ADJUSTMENT', 'Ajuste'],
                  ['RETURN', 'Devolución'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setAdjustType(value)}
                  className={[
                    'h-10 rounded-xl border text-xs font-semibold transition-colors',
                    adjustType === value
                      ? 'border-accent/60 bg-accent/10 text-accent'
                      : 'border-line bg-panel-soft/50 text-muted hover:text-ink',
                  ].join(' ')}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-muted">
              Stock actual: <span className="font-bold text-ink">{formatQuantity(adjustTarget.stock)}</span>{' '}
              {unitLabel(adjustTarget.unit)}. En ajustes usa cantidades negativas para mermas.
            </p>
            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Cantidad</span>
              <input
                value={adjustQty}
                onChange={(event) => setAdjustQty(event.target.value)}
                inputMode="decimal"
                autoFocus
                className="tabular mt-1 h-11 w-full rounded-xl border border-line bg-canvas px-3 text-right text-sm text-ink outline-none focus:border-accent/70"
              />
            </label>
            {adjustType === 'IN_PURCHASE' && (
              <label className="block">
                <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Costo unitario</span>
                <input
                  value={adjustCost}
                  onChange={(event) => setAdjustCost(event.target.value)}
                  inputMode="decimal"
                  className="tabular mt-1 h-11 w-full rounded-xl border border-line bg-canvas px-3 text-right text-sm text-ink outline-none focus:border-accent/70"
                />
              </label>
            )}
            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Notas</span>
              <textarea
                value={adjustNotes}
                onChange={(event) => setAdjustNotes(event.target.value)}
                rows={2}
                maxLength={300}
                className="mt-1 w-full resize-none rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-ink outline-none focus:border-accent/70"
              />
            </label>
            {adjustError && (
              <p role="alert" className="rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-xs text-danger">
                {adjustError}
              </p>
            )}
            <button
              type="button"
              onClick={() => void submitAdjust()}
              disabled={adjusting}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent text-xs font-bold text-canvas hover:bg-[#34d36f] disabled:opacity-50"
            >
              {adjusting && <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />}
              Registrar movimiento
            </button>
          </div>
        </ModalShell>
      )}

      {kardexTarget && (
        <ModalShell
          eyebrow="Kardex"
          title={kardexTarget.name}
          onClose={() => setKardexTarget(null)}
          wide
        >
          {kardexLoading ? (
            <div className="flex items-center gap-2 py-8 text-sm text-muted">
              <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
              Cargando movimientos…
            </div>
          ) : kardex.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted">Sin movimientos registrados.</p>
          ) : (
            <ul className="divide-y divide-line-soft">
              {kardex.map((movement) => (
                <li key={movement.id} className="flex items-center gap-3 py-2.5 text-xs">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-panel-soft text-muted">
                    {movement.quantity < 0 || movement.type === 'OUT_SALE' ? (
                      <ArrowUpFromLine size={14} aria-hidden="true" />
                    ) : (
                      <ArrowDownToLine size={14} aria-hidden="true" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-ink">{movement.type}</p>
                    <p className="text-[10px] text-subtle">
                      {formatDateTime(movement.createdAt)}
                      {movement.notes ? ` · ${movement.notes}` : ''}
                    </p>
                  </div>
                  <span className="tabular font-bold text-ink">
                    {movement.type === 'OUT_SALE' ? '−' : ''}
                    {formatQuantity(Math.abs(movement.quantity))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </ModalShell>
      )}

      {importOpen && (
        <ModalShell
          eyebrow="Importación masiva"
          title="Importar productos desde CSV"
          onClose={() => setImportOpen(false)}
          wide
        >
          <div className="space-y-3">
            <p className="text-[11px] leading-5 text-muted">
              Encabezados mínimos: <span className="font-mono text-ink">nombre, precio</span>. Opcionales:
              sku, codigo_barras, categoria, unidad, costo, iva, ieps, stock, stock_minimo.
            </p>
            <label className="flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-line bg-panel-soft/40 text-xs font-semibold text-muted hover:text-ink">
              <FileSpreadsheet size={15} aria-hidden="true" />
              Seleccionar archivo CSV
              <input
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (!file) {
                    return;
                  }
                  void file.text().then((text) => setImportText(text));
                }}
              />
            </label>
            <textarea
              value={importText}
              onChange={(event) => setImportText(event.target.value)}
              rows={8}
              placeholder="nombre,precio,sku,stock&#10;Refresco 600 ml,19.00,BEB-001,48"
              className="w-full resize-none rounded-xl border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink outline-none placeholder:text-subtle focus:border-accent/70"
            />
            {importError && (
              <p role="alert" className="rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-xs text-danger">
                {importError}
              </p>
            )}
            {importResult && (
              <p className="rounded-xl border border-accent/30 bg-accent/5 px-3 py-2 text-xs text-accent">
                {importResult}
              </p>
            )}
            <button
              type="button"
              onClick={() => void submitImport()}
              disabled={importing || !importText.trim()}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent text-xs font-bold text-canvas hover:bg-[#34d36f] disabled:opacity-50"
            >
              {importing && <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />}
              Importar productos
            </button>
          </div>
        </ModalShell>
      )}
    </main>
  );
}
