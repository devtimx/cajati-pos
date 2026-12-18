import {
  KeyRound,
  LoaderCircle,
  Lock,
  LockKeyhole,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
  UserRound,
  UserX,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User, UserRole } from '../../../core/domain/entities';
import { isAppError } from '../../../core/domain/errors';
import { isLocked, remainingLockSeconds } from '../../../core/domain/pin';
import { appContainer } from '../../composition-root';
import { ModalShell } from '../../components/ModalShell';
import { formatDateTime } from '../../lib/format';
import type { SessionUser } from '../../store/session-store';

interface UsersPageProps {
  user: SessionUser;
}

const ROLE_OPTIONS: Array<{ value: UserRole; label: string; description: string }> = [
  { value: 'ADMIN', label: 'Administrador', description: 'Acceso total y configuración' },
  { value: 'SUPERVISOR', label: 'Supervisor', description: 'Reportes y autorizaciones' },
  { value: 'CASHIER', label: 'Cajero', description: 'Ventas y turnos' },
];

const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: 'Administrador',
  SUPERVISOR: 'Supervisor',
  CASHIER: 'Cajero',
};

interface UserFormState {
  id: string | null;
  name: string;
  role: UserRole;
  active: boolean;
  pin: string;
  password: string;
  passwordConfirm: string;
}

const PASSWORD_HINT = 'Mínimo 8 caracteres, con al menos una letra y un número.';

function isValidPassword(value: string): boolean {
  return (
    value.length >= 8 &&
    value.length <= 128 &&
    /[A-Za-z]/.test(value) &&
    /\d/.test(value)
  );
}

function errorMessage(caught: unknown, fallback: string): string {
  if (isAppError(caught)) {
    return caught.message;
  }
  return caught instanceof Error ? caught.message : fallback;
}

export function UsersPage({ user }: UsersPageProps) {
  const canManage = user.role === 'ADMIN';
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [form, setForm] = useState<UserFormState | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [pinTarget, setPinTarget] = useState<User | null>(null);
  const [pinValue, setPinValue] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);
  const [passwordTarget, setPasswordTarget] = useState<User | null>(null);
  const [passwordValue, setPasswordValue] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [resettingPassword, setResettingPassword] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const items = await appContainer.users.list();
      setUsers(items);
    } catch (caught) {
      setLoadError(errorMessage(caught, 'No se pudieron cargar los usuarios.'));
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
      return users;
    }
    return users.filter((item) =>
      [item.name, ROLE_LABELS[item.role]].some((value) =>
        value.toLocaleLowerCase('es-MX').includes(text),
      ),
    );
  }, [users, search]);

  const activeAdmins = users.filter((item) => item.active && item.role === 'ADMIN').length;

  const openCreate = () => {
    setForm({
      id: null,
      name: '',
      role: 'CASHIER',
      active: true,
      pin: '',
      password: '',
      passwordConfirm: '',
    });
    setFormError(null);
  };

  const openEdit = (target: User) => {
    setForm({
      id: target.id,
      name: target.name,
      role: target.role,
      active: target.active,
      pin: '',
      password: '',
      passwordConfirm: '',
    });
    setFormError(null);
  };

  const saveUser = async () => {
    if (!form || saving) {
      return;
    }
    if (!form.name.trim()) {
      setFormError('El nombre es obligatorio.');
      return;
    }
    if (!form.id && !/^\d{4,6}$/.test(form.pin)) {
      setFormError('El PIN debe tener entre 4 y 6 dígitos numéricos.');
      return;
    }
    const passwordRequested = form.password.length > 0 || form.passwordConfirm.length > 0;
    if (!form.id && passwordRequested) {
      if (!isValidPassword(form.password)) {
        setFormError(PASSWORD_HINT);
        return;
      }
      if (form.password !== form.passwordConfirm) {
        setFormError('Las contraseñas no coinciden.');
        return;
      }
    }

    setSaving(true);
    setFormError(null);
    try {
      if (form.id) {
        await appContainer.updateUser.execute({
          actorUserId: user.id,
          userId: form.id,
          name: form.name.trim(),
          role: form.role,
          active: form.active,
        });
      } else {
        await appContainer.createUser.execute({
          actorUserId: user.id,
          name: form.name.trim(),
          role: form.role,
          pin: form.pin,
          ...(passwordRequested ? { password: form.password } : {}),
        });
      }
      setForm(null);
      await reload();
    } catch (caught) {
      setFormError(errorMessage(caught, 'No se pudo guardar el usuario.'));
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (target: User) => {
    if (!target.active) {
      try {
        await appContainer.updateUser.execute({
          actorUserId: user.id,
          userId: target.id,
          name: target.name,
          role: target.role,
          active: true,
        });
        await reload();
      } catch (caught) {
        window.alert(errorMessage(caught, 'No se pudo reactivar el usuario.'));
      }
      return;
    }

    if (!window.confirm(`¿Desactivar a "${target.name}"? No podrá iniciar sesión.`)) {
      return;
    }
    try {
      await appContainer.updateUser.execute({
        actorUserId: user.id,
        userId: target.id,
        name: target.name,
        role: target.role,
        active: false,
      });
      await reload();
    } catch (caught) {
      window.alert(errorMessage(caught, 'No se pudo desactivar el usuario.'));
    }
  };

  const openResetPin = (target: User) => {
    setPinTarget(target);
    setPinValue('');
    setPinConfirm('');
    setPinError(null);
  };

  const submitResetPin = async () => {
    if (!pinTarget || resetting) {
      return;
    }
    if (!/^\d{4,6}$/.test(pinValue)) {
      setPinError('El PIN debe tener entre 4 y 6 dígitos numéricos.');
      return;
    }
    if (pinValue !== pinConfirm) {
      setPinError('Los PIN no coinciden.');
      return;
    }
    setResetting(true);
    setPinError(null);
    try {
      await appContainer.resetUserPin.execute({
        actorUserId: user.id,
        userId: pinTarget.id,
        pin: pinValue,
      });
      setPinTarget(null);
      await reload();
    } catch (caught) {
      setPinError(errorMessage(caught, 'No se pudo restablecer el PIN.'));
    } finally {
      setResetting(false);
    }
  };

  const openResetPassword = (target: User) => {
    setPasswordTarget(target);
    setPasswordValue('');
    setPasswordConfirm('');
    setPasswordError(null);
  };

  const submitResetPassword = async () => {
    if (!passwordTarget || resettingPassword) {
      return;
    }
    if (!isValidPassword(passwordValue)) {
      setPasswordError(PASSWORD_HINT);
      return;
    }
    if (passwordValue !== passwordConfirm) {
      setPasswordError('Las contraseñas no coinciden.');
      return;
    }
    setResettingPassword(true);
    setPasswordError(null);
    try {
      await appContainer.resetUserPassword.execute({
        actorUserId: user.id,
        userId: passwordTarget.id,
        password: passwordValue,
      });
      setPasswordTarget(null);
      await reload();
    } catch (caught) {
      setPasswordError(errorMessage(caught, 'No se pudo restablecer la contraseña.'));
    } finally {
      setResettingPassword(false);
    }
  };

  if (!canManage) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-panel-soft text-subtle">
          <Lock size={24} aria-hidden="true" />
        </span>
        <p className="text-sm font-semibold text-ink">Acceso restringido</p>
        <p className="max-w-sm text-xs text-muted">
          Solo un administrador puede administrar usuarios, roles y PIN de acceso.
        </p>
      </main>
    );
  }

  return (
    <main className="flex min-w-0 flex-1 flex-col gap-4 p-3 sm:p-5 lg:min-h-0 lg:overflow-hidden">
      <header className="flex shrink-0 flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-bold tracking-tight text-ink sm:text-xl">Usuarios</h1>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel-soft px-2 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
              <ShieldCheck size={12} aria-hidden="true" />
              {users.filter((item) => item.active).length} activos
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/30 bg-accent/10 px-2 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-accent">
              {activeAdmins} admin
            </span>
          </div>
          <p className="mt-1 text-[11px] text-muted">
            Los permisos se validan en el dominio; ocultar botones no sustituye la autorización.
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
              placeholder="Buscar usuario o rol"
              className="h-10 w-56 max-w-full rounded-xl border border-line bg-panel pl-9 pr-3 text-xs text-ink outline-none placeholder:text-subtle focus:border-accent/70"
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
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-bold text-canvas transition-colors hover:bg-[#34d36f]"
          >
            <Plus size={15} aria-hidden="true" />
            Nuevo usuario
          </button>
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
            Cargando usuarios…
          </div>
        ) : visible.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-panel-soft text-subtle">
              <UserRound size={24} aria-hidden="true" />
            </span>
            <p className="mt-3 text-sm font-semibold text-ink">Sin usuarios</p>
            <p className="mt-1 max-w-sm text-xs text-muted">
              {search ? 'No hay coincidencias.' : 'Crea el primer usuario para operar la caja.'}
            </p>
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 bg-panel-soft text-[10px] uppercase tracking-[0.12em] text-subtle">
                <tr>
                  <th className="px-4 py-3 font-semibold">Usuario</th>
                  <th className="px-4 py-3 font-semibold">Rol</th>
                  <th className="px-4 py-3 font-semibold">Estado</th>
                  <th className="px-4 py-3 text-right font-semibold">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {visible.map((item) => {
                  const locked = isLocked(item, new Date());
                  const self = item.id === user.id;
                  return (
                    <tr key={item.id} className={item.active ? '' : 'opacity-50'}>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-ink">
                          {item.name}
                          {self && <span className="ml-1 text-[10px] text-subtle">(tú)</span>}
                        </p>
                        <p className="text-[10px] text-subtle">{ROLE_LABELS[item.role]}</p>
                      </td>
                      <td className="px-4 py-3 text-muted">{ROLE_LABELS[item.role]}</td>
                      <td className="px-4 py-3">
                        {!item.active ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-panel-soft px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-subtle">
                            <UserX size={11} aria-hidden="true" />
                            Inactivo
                          </span>
                        ) : locked ? (
                          <span
                            title={`Bloqueado hasta ${item.lockedUntil ? formatDateTime(item.lockedUntil) : ''}`}
                            className="inline-flex items-center gap-1 rounded-full bg-danger/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-danger"
                          >
                            <Lock size={11} aria-hidden="true" />
                            Bloqueado {remainingLockSeconds(item, new Date())}s
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-accent/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-accent">
                            <UserCheck size={11} aria-hidden="true" />
                            Activo
                          </span>
                        )}
                        {item.failedPinAttempts > 0 && item.active && (
                          <p className="mt-0.5 text-[9px] text-warning">
                            {item.failedPinAttempts} intento(s) fallido(s)
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openResetPin(item)}
                            title="Restablecer PIN"
                            className="rounded-lg p-1.5 text-muted hover:bg-panel-soft hover:text-ink"
                          >
                            <KeyRound size={15} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openResetPassword(item)}
                            title="Restablecer contraseña"
                            className="rounded-lg p-1.5 text-muted hover:bg-panel-soft hover:text-ink"
                          >
                            <LockKeyhole size={15} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(item)}
                            title="Editar"
                            className="rounded-lg p-1.5 text-muted hover:bg-panel-soft hover:text-ink"
                          >
                            <Pencil size={15} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void toggleActive(item)}
                            disabled={self && item.active}
                            title={
                              self && item.active
                                ? 'No puedes desactivar tu propia cuenta'
                                : item.active
                                  ? 'Desactivar'
                                  : 'Reactivar'
                            }
                            className="rounded-lg p-1.5 text-muted hover:bg-danger/10 hover:text-danger disabled:opacity-30"
                          >
                            {item.active ? (
                              <UserX size={15} aria-hidden="true" />
                            ) : (
                              <UserCheck size={15} aria-hidden="true" />
                            )}
                          </button>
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
          eyebrow={form.id ? 'Editar usuario' : 'Nuevo usuario'}
          title={form.id ? form.name || 'Usuario' : 'Alta de usuario'}
          onClose={() => setForm(null)}
        >
          <div className="space-y-3">
            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                Nombre
              </span>
              <input
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                autoFocus
                className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-accent/70"
              />
            </label>

            <div>
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                Rol
              </span>
              <div className="mt-1.5 space-y-1.5">
                {ROLE_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setForm({ ...form, role: option.value })}
                    className={[
                      'flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left transition-colors',
                      form.role === option.value
                        ? 'border-accent/60 bg-accent/10'
                        : 'border-line bg-panel-soft/40 hover:text-ink',
                    ].join(' ')}
                  >
                    <span>
                      <span
                        className={[
                          'block text-xs font-semibold',
                          form.role === option.value ? 'text-accent' : 'text-ink',
                        ].join(' ')}
                      >
                        {option.label}
                      </span>
                      <span className="block text-[10px] text-muted">{option.description}</span>
                    </span>
                    <span
                      className={[
                        'h-3.5 w-3.5 rounded-full border-2',
                        form.role === option.value
                          ? 'border-accent bg-accent'
                          : 'border-line',
                      ].join(' ')}
                      aria-hidden="true"
                    />
                  </button>
                ))}
              </div>
            </div>

            {form.id ? (
              <label className="flex items-center gap-2 text-xs text-muted">
                <input
                  type="checkbox"
                  checked={form.active}
                  disabled={form.id === user.id}
                  onChange={(event) => setForm({ ...form, active: event.target.checked })}
                  className="h-4 w-4 accent-[var(--color-accent)]"
                />
                Usuario activo
                {form.id === user.id && (
                  <span className="text-[10px] text-subtle">
                    (no puedes desactivar tu propia cuenta)
                  </span>
                )}
              </label>
            ) : (
              <>
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                    PIN inicial (4-6 dígitos)
                  </span>
                  <input
                    value={form.pin}
                    onChange={(event) =>
                      setForm({ ...form, pin: event.target.value.replace(/\D/g, '').slice(0, 6) })
                    }
                    inputMode="numeric"
                    autoComplete="new-password"
                    className="tabular mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm tracking-[0.3em] text-ink outline-none focus:border-accent/70"
                  />
                </label>
                <div className="rounded-2xl border border-line bg-panel-soft/40 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                    Contraseña (opcional)
                  </p>
                  <p className="mt-1 text-[10px] leading-4 text-subtle">
                    Permite iniciar sesión sin PIN. {PASSWORD_HINT}
                  </p>
                  <div className="mt-3 space-y-2">
                    <label className="block">
                      <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                        Contraseña
                      </span>
                      <input
                        type="password"
                        value={form.password}
                        maxLength={128}
                        autoComplete="new-password"
                        onChange={(event) => {
                          setForm({ ...form, password: event.target.value });
                          setFormError(null);
                        }}
                        className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-accent/70"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                        Confirmar contraseña
                      </span>
                      <input
                        type="password"
                        value={form.passwordConfirm}
                        maxLength={128}
                        autoComplete="new-password"
                        onChange={(event) => {
                          setForm({ ...form, passwordConfirm: event.target.value });
                          setFormError(null);
                        }}
                        className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-accent/70"
                      />
                    </label>
                  </div>
                </div>
              </>
            )}

            {formError && (
              <p
                role="alert"
                className="rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-xs text-danger"
              >
                {formError}
              </p>
            )}

            <div className="flex gap-2 pt-1">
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
                onClick={() => void saveUser()}
                disabled={saving}
                className="flex h-11 flex-[1.4] items-center justify-center gap-2 rounded-xl bg-accent text-xs font-bold text-canvas hover:bg-[#34d36f] disabled:opacity-50"
              >
                {saving && <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />}
                Guardar usuario
              </button>
            </div>
          </div>
        </ModalShell>
      )}

      {pinTarget && (
        <ModalShell
          eyebrow="Seguridad"
          title={`Restablecer PIN de ${pinTarget.name}`}
          onClose={() => setPinTarget(null)}
        >
          <div className="space-y-3">
            <p className="rounded-xl border border-line bg-panel-soft/40 px-3 py-2 text-[11px] text-muted">
              El nuevo PIN reemplaza al anterior y limpia cualquier bloqueo por intentos fallidos.
            </p>
            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                Nuevo PIN (4-6 dígitos)
              </span>
              <input
                value={pinValue}
                onChange={(event) =>
                  setPinValue(event.target.value.replace(/\D/g, '').slice(0, 6))
                }
                inputMode="numeric"
                autoComplete="new-password"
                autoFocus
                className="tabular mt-1 h-11 w-full rounded-xl border border-line bg-canvas px-3 text-center text-lg tracking-[0.4em] text-ink outline-none focus:border-accent/70"
              />
            </label>
            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                Confirmar PIN
              </span>
              <input
                value={pinConfirm}
                onChange={(event) =>
                  setPinConfirm(event.target.value.replace(/\D/g, '').slice(0, 6))
                }
                inputMode="numeric"
                autoComplete="new-password"
                className="tabular mt-1 h-11 w-full rounded-xl border border-line bg-canvas px-3 text-center text-lg tracking-[0.4em] text-ink outline-none focus:border-accent/70"
              />
            </label>
            {pinError && (
              <p
                role="alert"
                className="rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-xs text-danger"
              >
                {pinError}
              </p>
            )}
            <button
              type="button"
              onClick={() => void submitResetPin()}
              disabled={resetting}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent text-xs font-bold text-canvas hover:bg-[#34d36f] disabled:opacity-50"
            >
              {resetting && <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />}
              Actualizar PIN
            </button>
          </div>
        </ModalShell>
      )}

      {passwordTarget && (
        <ModalShell
          eyebrow="Seguridad"
          title={`Restablecer contraseña de ${passwordTarget.name}`}
          onClose={() => setPasswordTarget(null)}
        >
          <div className="space-y-3">
            <p className="rounded-xl border border-line bg-panel-soft/40 px-3 py-2 text-[11px] text-muted">
              La nueva contraseña reemplaza a la anterior y limpia cualquier bloqueo por intentos
              fallidos. {PASSWORD_HINT}
            </p>
            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                Nueva contraseña
              </span>
              <input
                type="password"
                value={passwordValue}
                onChange={(event) => {
                  setPasswordValue(event.target.value);
                  setPasswordError(null);
                }}
                maxLength={128}
                autoComplete="new-password"
                autoFocus
                className="mt-1 h-11 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-accent/70"
              />
            </label>
            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                Confirmar contraseña
              </span>
              <input
                type="password"
                value={passwordConfirm}
                onChange={(event) => {
                  setPasswordConfirm(event.target.value);
                  setPasswordError(null);
                }}
                maxLength={128}
                autoComplete="new-password"
                className="mt-1 h-11 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-accent/70"
              />
            </label>
            {passwordError && (
              <p
                role="alert"
                className="rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-xs text-danger"
              >
                {passwordError}
              </p>
            )}
            <button
              type="button"
              onClick={() => void submitResetPassword()}
              disabled={resettingPassword}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent text-xs font-bold text-canvas hover:bg-[#34d36f] disabled:opacity-50"
            >
              {resettingPassword && (
                <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
              )}
              Actualizar contraseña
            </button>
          </div>
        </ModalShell>
      )}
    </main>
  );
}
