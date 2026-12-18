import {
  CircleDollarSign,
  HandCoins,
  History,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  UserRound,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Customer, CustomerPayment, PaymentMethod } from '../../../core/domain/entities';
import { isAppError } from '../../../core/domain/errors';
import { formatCents } from '../../../core/domain/money';
import { appContainer } from '../../composition-root';
import {
  PaymentReceiptModal,
  type PaymentReceiptData,
} from '../../components/PaymentReceiptModal';
import { ModalShell } from '../../components/ModalShell';
import { formatDateTime, paymentMethodLabel } from '../../lib/format';
import { centsToInput, parseMoneyInput } from '../../lib/money-input';
import { useSessionStore, type SessionUser } from '../../store/session-store';

interface CustomersPageProps {
  user: SessionUser;
}

interface CustomerFormState {
  id: string | null;
  name: string;
  phone: string;
  rfc: string;
  fiscalRegime: string;
  zipCode: string;
  creditLimit: string;
}

const EMPTY_FORM: CustomerFormState = {
  id: null,
  name: '',
  phone: '',
  rfc: '',
  fiscalRegime: '',
  zipCode: '',
  creditLimit: '0.00',
};

const ABONO_METHODS: Array<Exclude<PaymentMethod, 'CREDIT'>> = [
  'CASH',
  'CARD',
  'TRANSFER',
  'VOUCHER',
];

function errorMessage(caught: unknown, fallback: string): string {
  if (isAppError(caught)) {
    return caught.message;
  }
  return caught instanceof Error ? caught.message : fallback;
}

export function CustomersPage({ user }: CustomersPageProps) {
  const canManage = user.role === 'ADMIN' || user.role === 'SUPERVISOR';
  const activeShift = useSessionStore((state) => state.activeShift);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [form, setForm] = useState<CustomerFormState | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [paymentTarget, setPaymentTarget] = useState<Customer | null>(null);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<Exclude<PaymentMethod, 'CREDIT'>>('CASH');
  const [paymentReference, setPaymentReference] = useState('');
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [historyTarget, setHistoryTarget] = useState<Customer | null>(null);
  const [history, setHistory] = useState<CustomerPayment[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [receipt, setReceipt] = useState<PaymentReceiptData | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const items = await appContainer.customers.listAll();
      setCustomers(items);
    } catch (caught) {
      setLoadError(errorMessage(caught, 'No se pudieron cargar los clientes.'));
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
      return customers;
    }
    return customers.filter((customer) =>
      [customer.name, customer.phone, customer.rfc]
        .filter(Boolean)
        .some((value) => value!.toLocaleLowerCase('es-MX').includes(text)),
    );
  }, [customers, search]);

  const totalDebt = customers
    .filter((customer) => customer.active)
    .reduce((total, customer) => total + customer.currentDebtCents, 0);

  const openCreate = () => {
    setForm({ ...EMPTY_FORM });
    setFormError(null);
  };

  const openEdit = (customer: Customer) => {
    setForm({
      id: customer.id,
      name: customer.name,
      phone: customer.phone ?? '',
      rfc: customer.rfc ?? '',
      fiscalRegime: customer.fiscalRegime ?? '',
      zipCode: customer.zipCode ?? '',
      creditLimit: centsToInput(customer.creditLimitCents),
    });
    setFormError(null);
  };

  const saveCustomer = async () => {
    if (!form || saving) {
      return;
    }
    const creditLimitCents = parseMoneyInput(form.creditLimit || '0');
    if (!form.name.trim()) {
      setFormError('El nombre es obligatorio.');
      return;
    }
    if (creditLimitCents === null) {
      setFormError('El límite de crédito no es válido.');
      return;
    }
    const payload = {
      actorUserId: user.id,
      name: form.name.trim(),
      phone: form.phone.trim() || undefined,
      rfc: form.rfc.trim() || undefined,
      fiscalRegime: form.fiscalRegime.trim() || undefined,
      zipCode: form.zipCode.trim() || undefined,
      creditLimitCents,
    };
    setSaving(true);
    setFormError(null);
    try {
      if (form.id) {
        await appContainer.updateCustomer.execute({ ...payload, customerId: form.id });
      } else {
        await appContainer.createCustomer.execute(payload);
      }
      setForm(null);
      await reload();
    } catch (caught) {
      setFormError(errorMessage(caught, 'No se pudo guardar el cliente.'));
    } finally {
      setSaving(false);
    }
  };

  const deactivate = async (customer: Customer) => {
    if (!window.confirm(`¿Dar de baja a "${customer.name}"?`)) {
      return;
    }
    try {
      await appContainer.deactivateCustomer.execute({
        actorUserId: user.id,
        customerId: customer.id,
      });
      await reload();
    } catch (caught) {
      window.alert(errorMessage(caught, 'No se pudo dar de baja al cliente.'));
    }
  };

  const reactivate = async (customer: Customer) => {
    if (!window.confirm(`¿Reactivar a "${customer.name}"?`)) {
      return;
    }
    try {
      await appContainer.reactivateCustomer.execute({
        actorUserId: user.id,
        customerId: customer.id,
      });
      await reload();
    } catch (caught) {
      window.alert(errorMessage(caught, 'No se pudo reactivar al cliente.'));
    }
  };

  const openPayment = (customer: Customer) => {
    setPaymentTarget(customer);
    setPaymentAmount(centsToInput(customer.currentDebtCents));
    setPaymentMethod('CASH');
    setPaymentReference('');
    setPaymentError(null);
  };

  const submitPayment = async () => {
    if (!paymentTarget || paying) {
      return;
    }
    const amountCents = parseMoneyInput(paymentAmount);
    if (amountCents === null || amountCents <= 0) {
      setPaymentError('Ingresa un importe válido.');
      return;
    }
    if (amountCents > paymentTarget.currentDebtCents) {
      setPaymentError('El abono no puede superar el saldo pendiente.');
      return;
    }
    if (paymentMethod === 'CASH' && !activeShift) {
      setPaymentError('Abre un turno de caja para registrar abonos en efectivo.');
      return;
    }
    setPaying(true);
    setPaymentError(null);
    try {
      const payment = await appContainer.registerCustomerPayment.execute({
        userId: user.id,
        customerId: paymentTarget.id,
        amountCents,
        method: paymentMethod,
        shiftId: paymentMethod === 'CASH' ? activeShift?.id : undefined,
        reference: paymentReference.trim() || undefined,
      });
      const previousDebtCents = paymentTarget.currentDebtCents;
      setReceipt({
        customerName: paymentTarget.name,
        cashierName: user.name,
        previousDebtCents,
        remainingDebtCents: Math.max(0, previousDebtCents - payment.amountCents),
        payment,
      });
      setPaymentTarget(null);
      await reload();
    } catch (caught) {
      setPaymentError(errorMessage(caught, 'No se pudo registrar el abono.'));
    } finally {
      setPaying(false);
    }
  };

  const openHistory = async (customer: Customer) => {
    setHistoryTarget(customer);
    setHistoryLoading(true);
    setHistory([]);
    try {
      const payments = await appContainer.listCustomerPayments.execute({
        actorUserId: user.id,
        customerId: customer.id,
      });
      setHistory(payments);
    } catch {
      setHistory([]);
    } finally {
      setHistoryLoading(false);
    }
  };

  return (
    <main className="flex min-w-0 flex-1 flex-col gap-4 p-3 sm:p-5 lg:min-h-0 lg:overflow-hidden">
      <header className="flex shrink-0 flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-bold tracking-tight text-ink sm:text-xl">Clientes</h1>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel-soft px-2 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
              <Users size={12} aria-hidden="true" />
              {customers.filter((customer) => customer.active).length} activos
            </span>
            {totalDebt > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-warning/30 bg-warning/10 px-2 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-warning">
                <CircleDollarSign size={12} aria-hidden="true" />
                Fiado {formatCents(totalDebt)}
              </span>
            )}
          </div>
          <p className="mt-1 text-[11px] text-muted">
            Controla crédito, abonos y datos fiscales de tus clientes.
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
              placeholder="Buscar cliente"
              className="h-10 w-56 max-w-full rounded-xl border border-line bg-panel pl-9 pr-3 text-xs text-ink outline-none placeholder:text-subtle focus:border-accent/70"
            />
          </div>
          <button
            type="button"
            onClick={() => void reload()}
            aria-label="Actualizar"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-panel text-muted hover:text-ink"
          >
            <RefreshCw size={15} aria-hidden="true" />
          </button>
          {canManage && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-bold text-canvas hover:bg-[#34d36f]"
            >
              <Plus size={15} aria-hidden="true" />
              Nuevo cliente
            </button>
          )}
        </div>
      </header>

      {loadError && (
        <div className="rounded-2xl border border-danger/30 bg-danger/5 px-4 py-3 text-xs text-danger">
          {loadError}
        </div>
      )}

      <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[28px] border border-line bg-panel shadow-[var(--shadow-panel)]">
        {loading ? (
          <div className="flex flex-1 items-center justify-center gap-2 py-16 text-sm text-muted">
            <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
            Cargando clientes…
          </div>
        ) : visible.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-panel-soft text-subtle">
              <UserRound size={24} aria-hidden="true" />
            </span>
            <p className="mt-3 text-sm font-semibold text-ink">Sin clientes</p>
            <p className="mt-1 max-w-sm text-xs text-muted">
              {search ? 'No hay coincidencias.' : 'Registra clientes para vender a crédito.'}
            </p>
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 bg-panel-soft text-[10px] uppercase tracking-[0.12em] text-subtle">
                <tr>
                  <th className="px-4 py-3 font-semibold">Cliente</th>
                  <th className="px-4 py-3 font-semibold">Contacto</th>
                  <th className="px-4 py-3 text-right font-semibold">Límite</th>
                  <th className="px-4 py-3 text-right font-semibold">Saldo</th>
                  <th className="px-4 py-3 text-right font-semibold">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {visible.map((customer) => (
                  <tr key={customer.id} className={customer.active ? '' : 'opacity-50'}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-ink">{customer.name}</p>
                      <p className="text-[10px] text-subtle">
                        {customer.rfc ?? 'Sin RFC'}
                        {customer.active ? '' : ' · Inactivo'}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-muted">{customer.phone ?? '—'}</td>
                    <td className="tabular px-4 py-3 text-right text-muted">
                      {formatCents(customer.creditLimitCents)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span
                        className={[
                          'tabular font-bold',
                          customer.currentDebtCents > 0 ? 'text-warning' : 'text-muted',
                        ].join(' ')}
                      >
                        {formatCents(customer.currentDebtCents)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openPayment(customer)}
                          disabled={!customer.active || customer.currentDebtCents <= 0}
                          title="Registrar abono"
                          className="rounded-lg p-1.5 text-muted hover:bg-panel-soft hover:text-accent disabled:opacity-30"
                        >
                          <HandCoins size={15} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void openHistory(customer)}
                          title="Historial de abonos"
                          className="rounded-lg p-1.5 text-muted hover:bg-panel-soft hover:text-ink"
                        >
                          <History size={15} aria-hidden="true" />
                        </button>
                        {canManage && customer.active && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEdit(customer)}
                              title="Editar"
                              className="rounded-lg p-1.5 text-muted hover:bg-panel-soft hover:text-ink"
                            >
                              <Pencil size={15} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void deactivate(customer)}
                              title="Dar de baja"
                              className="rounded-lg p-1.5 text-muted hover:bg-danger/10 hover:text-danger"
                            >
                              <Trash2 size={15} aria-hidden="true" />
                            </button>
                          </>
                        )}
                        {canManage && !customer.active && (
                          <button
                            type="button"
                            onClick={() => void reactivate(customer)}
                            title="Reactivar"
                            className="rounded-lg p-1.5 text-muted hover:bg-accent/10 hover:text-accent"
                          >
                            <RotateCcw size={15} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {form && (
        <ModalShell
          eyebrow={form.id ? 'Editar cliente' : 'Nuevo cliente'}
          title={form.id ? form.name || 'Cliente' : 'Alta de cliente'}
          onClose={() => setForm(null)}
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
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Teléfono</span>
              <input
                value={form.phone}
                onChange={(event) => setForm({ ...form, phone: event.target.value })}
                className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-accent/70"
              />
            </label>
            <label>
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">RFC</span>
              <input
                value={form.rfc}
                onChange={(event) => setForm({ ...form, rfc: event.target.value.toUpperCase() })}
                placeholder="Opcional"
                className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm uppercase text-ink outline-none placeholder:normal-case placeholder:text-subtle focus:border-accent/70"
              />
            </label>
            <label>
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Régimen fiscal</span>
              <input
                value={form.fiscalRegime}
                onChange={(event) => setForm({ ...form, fiscalRegime: event.target.value })}
                placeholder="Ej. 612"
                maxLength={3}
                className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none placeholder:text-subtle focus:border-accent/70"
              />
            </label>
            <label>
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Código postal</span>
              <input
                value={form.zipCode}
                onChange={(event) => setForm({ ...form, zipCode: event.target.value })}
                maxLength={5}
                className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-accent/70"
              />
            </label>
            <label className="sm:col-span-2">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Límite de crédito</span>
              <input
                value={form.creditLimit}
                onChange={(event) => setForm({ ...form, creditLimit: event.target.value })}
                inputMode="decimal"
                className="tabular mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-right text-sm text-ink outline-none focus:border-accent/70"
              />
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
              onClick={() => void saveCustomer()}
              disabled={saving}
              className="flex h-11 flex-[1.4] items-center justify-center gap-2 rounded-xl bg-accent text-xs font-bold text-canvas hover:bg-[#34d36f] disabled:opacity-50"
            >
              {saving && <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />}
              Guardar cliente
            </button>
          </div>
        </ModalShell>
      )}

      {paymentTarget && (
        <ModalShell
          eyebrow="Abono"
          title={`Abonar a ${paymentTarget.name}`}
          onClose={() => setPaymentTarget(null)}
        >
          <div className="space-y-3">
            <p className="rounded-xl border border-line bg-panel-soft/40 px-3 py-2 text-[11px] text-muted">
              Saldo pendiente:{' '}
              <span className="tabular font-bold text-ink">
                {formatCents(paymentTarget.currentDebtCents)}
              </span>
            </p>
            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Importe</span>
              <input
                value={paymentAmount}
                onChange={(event) => setPaymentAmount(event.target.value)}
                inputMode="decimal"
                autoFocus
                className="tabular mt-1 h-12 w-full rounded-xl border border-line bg-canvas px-3 text-right text-lg font-bold text-ink outline-none focus:border-accent/70"
              />
            </label>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Forma de pago</span>
              <div className="mt-1.5 grid grid-cols-4 gap-2">
                {ABONO_METHODS.map((method) => (
                  <button
                    key={method}
                    type="button"
                    onClick={() => setPaymentMethod(method)}
                    className={[
                      'h-10 rounded-xl border text-[11px] font-semibold transition-colors',
                      paymentMethod === method
                        ? 'border-accent/60 bg-accent/10 text-accent'
                        : 'border-line bg-panel-soft/50 text-muted hover:text-ink',
                    ].join(' ')}
                  >
                    {paymentMethodLabel(method)}
                  </button>
                ))}
              </div>
            </div>
            {paymentMethod === 'CASH' && !activeShift && (
              <p className="rounded-xl border border-warning/30 bg-warning/5 px-3 py-2 text-[11px] text-warning">
                No hay turno de caja abierto. Los abonos en efectivo requieren un turno para
                conciliar la caja.
              </p>
            )}
            {paymentMethod !== 'CASH' && (
              <label className="block">
                <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Referencia</span>
                <input
                  value={paymentReference}
                  onChange={(event) => setPaymentReference(event.target.value)}
                  placeholder="Opcional"
                  className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none placeholder:text-subtle focus:border-accent/70"
                />
              </label>
            )}
            {paymentError && (
              <p role="alert" className="rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-xs text-danger">
                {paymentError}
              </p>
            )}
            <button
              type="button"
              onClick={() => void submitPayment()}
              disabled={paying}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent text-xs font-bold text-canvas hover:bg-[#34d36f] disabled:opacity-50"
            >
              {paying && <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />}
              Registrar abono
            </button>
          </div>
        </ModalShell>
      )}

      {historyTarget && (
        <ModalShell
          eyebrow="Abonos"
          title={historyTarget.name}
          onClose={() => setHistoryTarget(null)}
          wide
        >
          {historyLoading ? (
            <div className="flex items-center gap-2 py-8 text-sm text-muted">
              <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
              Cargando historial…
            </div>
          ) : history.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted">Sin abonos registrados.</p>
          ) : (
            <ul className="divide-y divide-line-soft">
              {history.map((payment) => (
                <li key={payment.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                  <div>
                    <p className="font-semibold text-ink">
                      {paymentMethodLabel(payment.method)}
                      {payment.reference ? ` · ${payment.reference}` : ''}
                    </p>
                    <p className="text-[10px] text-subtle">{formatDateTime(payment.createdAt)}</p>
                  </div>
                  <span className="tabular font-bold text-accent">
                    + {formatCents(payment.amountCents)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </ModalShell>
      )}
      {receipt && (
        <PaymentReceiptModal data={receipt} onClose={() => setReceipt(null)} />
      )}
    </main>
  );
}
