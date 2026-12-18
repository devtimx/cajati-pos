import { Delete, LoaderCircle, LockKeyhole, ShieldCheck, Store, UserRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { UserRole } from '../../../core/domain/entities';
import { isAppError } from '../../../core/domain/errors';
import { appContainer } from '../../composition-root';
import type { LoginUserSummary } from '../../../core/use-cases/users/list-login-users';
import { toSessionUser, type SessionUser } from '../../store/session-store';

interface LoginScreenProps {
  onLogin: (user: SessionUser) => void;
  demo?: boolean;
  volatile?: boolean;
  notice?: string | null;
}

const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: 'Administrador',
  SUPERVISOR: 'Supervisor',
  CASHIER: 'Cajero',
};

const PIN_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'];

type LoginMethod = 'pin' | 'password';

function errorMessage(caught: unknown): string {
  if (isAppError(caught)) {
    return caught.message;
  }
  return caught instanceof Error ? caught.message : 'No se pudo iniciar sesión.';
}

export function LoginScreen({ onLogin, demo = false, volatile = false, notice }: LoginScreenProps) {
  const [users, setUsers] = useState<LoginUserSummary[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [selected, setSelected] = useState<LoginUserSummary | null>(null);
  const [method, setMethod] = useState<LoginMethod>('pin');
  const [pin, setPin] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    appContainer
      .listLoginUsers
      .execute()
      .then((items) => {
        if (active) {
          setUsers(items);
        }
      })
      .catch(() => {
        if (active) {
          setError('No se pudieron cargar los usuarios locales.');
        }
      })
      .finally(() => {
        if (active) {
          setLoadingUsers(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const chooseUser = (user: LoginUserSummary) => {
    setSelected(user);
    setMethod('pin');
    setPin('');
    setPassword('');
    setError(null);
  };

  const resetCredentials = () => {
    setPin('');
    setPassword('');
  };

  const submitPin = async (candidatePin = pin) => {
    if (!selected || submitting || candidatePin.length < 4) {
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const user = await appContainer.authenticateUser.execute({
        userId: selected.id,
        pin: candidatePin,
      });
      onLogin(toSessionUser(user));
    } catch (caught) {
      setPin('');
      setError(errorMessage(caught));
    } finally {
      setSubmitting(false);
    }
  };

  const submitPassword = async () => {
    if (!selected || submitting || password.length === 0) {
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const user = await appContainer.authenticateUserWithPassword.execute({
        userId: selected.id,
        password,
      });
      onLogin(toSessionUser(user));
    } catch (caught) {
      setPassword('');
      setError(errorMessage(caught));
    } finally {
      setSubmitting(false);
    }
  };

  const submit = () => {
    if (method === 'password') {
      void submitPassword();
      return;
    }
    void submitPin();
  };

  const switchMethod = (next: LoginMethod) => {
    if (submitting || next === method) {
      return;
    }
    setMethod(next);
    resetCredentials();
    setError(null);
  };

  const pressKey = (key: string) => {
    if (submitting) {
      return;
    }
    if (key === 'clear') {
      setPin('');
      return;
    }
    if (key === 'back') {
      setPin((current) => current.slice(0, -1));
      return;
    }
    setPin((current) => (current.length >= 6 ? current : current + key));
  };

  const canSubmit = method === 'password' ? password.length > 0 : pin.length >= 4;

  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas p-4">
      <div className="grid w-full max-w-4xl overflow-hidden rounded-[32px] border border-line bg-panel shadow-[var(--shadow-panel)] lg:grid-cols-[1.05fr_0.95fr]">
        <section className="relative flex flex-col justify-between gap-8 border-b border-line bg-panel-soft/40 p-6 sm:p-9 lg:border-b-0 lg:border-r">
          <div>
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent text-xl font-black text-canvas">
                C
              </span>
              <div>
                <p className="text-lg font-bold tracking-tight text-ink">CajaTi POS</p>
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-subtle">
                  by DevTiMx
                </p>
              </div>
            </div>
            <h1 className="mt-8 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
              Bienvenido de nuevo
            </h1>
            <p className="mt-2 max-w-sm text-sm leading-6 text-muted">
              Selecciona tu cuenta e ingresa tu PIN o contraseña para abrir la caja. Todo se valida
              localmente, incluso sin conexión a internet.
            </p>
          </div>

          <div className="space-y-3 text-[11px] text-muted">
            <p className="flex items-center gap-2">
              <ShieldCheck size={15} className="text-accent" aria-hidden="true" />
              Credenciales protegidas con PBKDF2-SHA256 y bloqueo tras 5 intentos.
            </p>
            <p className="flex items-center gap-2">
              <Store size={15} className="text-accent" aria-hidden="true" />
              Datos guardados en tu dispositivo (local-first).
            </p>
          </div>

          <div className="rounded-2xl border border-line bg-canvas/50 p-3 text-[10px] leading-4 text-subtle">
            {demo ? (
              <>
                Demo — Ana (cajera) PIN <span className="font-bold text-ink">1234</span> · Sofía
                (supervisora) PIN <span className="font-bold text-ink">9999</span> · Diego (admin)
                PIN <span className="font-bold text-ink">2468</span>
              </>
            ) : (
              <>Cada credencial se valida localmente contra su hash PBKDF2.</>
            )}
          </div>

          {(volatile || notice) && (
            <p
              role="status"
              className="rounded-2xl border border-warning/40 bg-warning/5 px-3 py-2 text-[10px] font-medium leading-4 text-warning"
            >
              {notice ??
                (volatile ? 'Los datos de esta sesión no se conservarán al recargar.' : null)}
            </p>
          )}
        </section>

        <section className="p-6 sm:p-9">
          {!selected ? (
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-accent">
                Iniciar sesión
              </p>
              <h2 className="mt-1 text-lg font-bold tracking-tight text-ink">¿Quién está en caja?</h2>

              {loadingUsers ? (
                <div className="mt-6 flex items-center gap-2 text-sm text-muted">
                  <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                  Cargando usuarios…
                </div>
              ) : users.length === 0 ? (
                <p className="mt-6 text-sm text-muted">
                  No hay usuarios activos. Pide a un administrador que cree uno.
                </p>
              ) : (
                <ul className="mt-5 space-y-2">
                  {users.map((user) => (
                    <li key={user.id}>
                      <button
                        type="button"
                        onClick={() => chooseUser(user)}
                        className="flex w-full items-center gap-3 rounded-2xl border border-line bg-panel-soft/50 px-4 py-3 text-left transition-colors hover:border-accent/50 hover:bg-panel-soft"
                      >
                        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent/10 text-accent">
                          <UserRound size={18} aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-ink">
                            {user.name}
                          </span>
                          <span className="block text-[11px] text-subtle">
                            {ROLE_LABELS[user.role]}
                            {user.hasPassword ? ' · PIN o contraseña' : ' · PIN'}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {error && (
                <p role="alert" className="mt-4 text-xs font-medium text-danger">
                  {error}
                </p>
              )}
            </div>
          ) : (
            <div>
              <button
                type="button"
                onClick={() => {
                  setSelected(null);
                  setMethod('pin');
                  resetCredentials();
                  setError(null);
                }}
                className="text-[11px] font-semibold text-muted transition-colors hover:text-ink"
              >
                ← Cambiar de usuario
              </button>

              <div className="mt-4 flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-accent/10 text-accent">
                  <LockKeyhole size={19} aria-hidden="true" />
                </span>
                <div>
                  <p className="text-sm font-bold text-ink">{selected.name}</p>
                  <p className="text-[11px] text-subtle">{ROLE_LABELS[selected.role]}</p>
                </div>
              </div>

              {selected.hasPassword && (
                <div
                  role="group"
                  aria-label="Método de acceso"
                  className="mt-5 grid grid-cols-2 gap-2"
                >
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => switchMethod('pin')}
                    className={[
                      'h-9 rounded-xl border text-[11px] font-semibold transition-colors',
                      method === 'pin'
                        ? 'border-accent/60 bg-accent/10 text-accent'
                        : 'border-line bg-panel-soft/50 text-muted hover:text-ink',
                    ].join(' ')}
                  >
                    Usar PIN
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => switchMethod('password')}
                    className={[
                      'h-9 rounded-xl border text-[11px] font-semibold transition-colors',
                      method === 'password'
                        ? 'border-accent/60 bg-accent/10 text-accent'
                        : 'border-line bg-panel-soft/50 text-muted hover:text-ink',
                    ].join(' ')}
                  >
                    Usar contraseña
                  </button>
                </div>
              )}

              {method === 'password' ? (
                <>
                  <label
                    htmlFor="login-password"
                    className="mt-6 block text-[11px] font-bold uppercase tracking-[0.14em] text-muted"
                  >
                    Contraseña
                  </label>
                  <input
                    id="login-password"
                    type="password"
                    autoComplete="current-password"
                    autoFocus
                    value={password}
                    maxLength={128}
                    onChange={(event) => {
                      setPassword(event.target.value);
                      setError(null);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        submit();
                      }
                    }}
                    className="mt-2 h-14 w-full rounded-xl border border-line bg-canvas px-4 text-base font-semibold text-ink outline-none transition-colors focus:border-accent/70"
                  />
                </>
              ) : (
                <>
                  <label
                    htmlFor="login-pin"
                    className="mt-6 block text-[11px] font-bold uppercase tracking-[0.14em] text-muted"
                  >
                    PIN de acceso
                  </label>
                  <input
                    id="login-pin"
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    autoFocus
                    value={pin}
                    maxLength={6}
                    onChange={(event) => {
                      setPin(event.target.value.replace(/\D/g, '').slice(0, 6));
                      setError(null);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        submit();
                      }
                    }}
                    className="tabular mt-2 h-14 w-full rounded-xl border border-line bg-canvas px-4 text-center text-2xl font-bold tracking-[0.5em] text-ink outline-none transition-colors focus:border-accent/70"
                  />

                  <div className="mt-3 grid grid-cols-3 gap-2">
                    {PIN_KEYS.map((key) => (
                      <button
                        key={key}
                        type="button"
                        disabled={submitting}
                        onClick={() => pressKey(key)}
                        className="flex h-12 items-center justify-center rounded-xl border border-line bg-panel-soft/60 text-lg font-bold text-ink transition-colors hover:bg-elevated disabled:opacity-40"
                        aria-label={
                          key === 'clear'
                            ? 'Borrar todo'
                            : key === 'back'
                              ? 'Borrar último'
                              : `Tecla ${key}`
                        }
                      >
                        {key === 'back' ? (
                          <Delete size={18} aria-hidden="true" />
                        ) : key === 'clear' ? (
                          <span className="text-xs font-semibold">Limpiar</span>
                        ) : (
                          key
                        )}
                      </button>
                    ))}
                  </div>
                </>
              )}

              {error && (
                <div
                  role="alert"
                  className="mt-3 rounded-xl border border-danger/30 bg-danger/5 px-3 py-2.5 text-xs font-medium leading-5 text-danger"
                >
                  {error}
                </div>
              )}

              <button
                type="button"
                disabled={!canSubmit || submitting}
                onClick={submit}
                className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-accent px-4 text-sm font-bold text-canvas transition-colors hover:bg-[#34d36f] disabled:cursor-not-allowed disabled:bg-panel-soft disabled:text-subtle"
              >
                {submitting ? (
                  <>
                    <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                    Validando…
                  </>
                ) : (
                  'Entrar'
                )}
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
