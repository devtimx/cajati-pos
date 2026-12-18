import { KeyRound, LoaderCircle, ShieldCheck, Store } from 'lucide-react';
import { useState } from 'react';
import { isAppError } from '../../../core/domain/errors';
import { appContainer } from '../../composition-root';
import { toSessionUser, type SessionUser } from '../../store/session-store';

interface SetupScreenProps {
  onComplete: (user: SessionUser) => void;
}

const PASSWORD_HINT = 'Mínimo 8 caracteres, con al menos una letra y un número.';

function errorMessage(caught: unknown): string {
  if (isAppError(caught)) {
    return caught.message;
  }
  if (caught instanceof Error) {
    return caught.message;
  }
  return 'No se pudo crear el administrador inicial.';
}

function isValidPassword(value: string): boolean {
  return (
    value.length >= 8 &&
    value.length <= 128 &&
    /[A-Za-z]/.test(value) &&
    /\d/.test(value)
  );
}

/**
 * First-run screen: an installation without users has no actor to authorize
 * `CreateUser`, so this is the only path that creates the initial ADMIN.
 */
export function SetupScreen({ onComplete }: SetupScreenProps) {
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mismatch = confirmation.length > 0 && confirmation !== pin;
  const passwordRequested = password.length > 0 || passwordConfirmation.length > 0;
  const passwordError = passwordRequested
    ? !isValidPassword(password)
      ? PASSWORD_HINT
      : password !== passwordConfirmation
        ? 'Las contraseñas no coinciden.'
        : null
    : null;

  const submit = async () => {
    if (submitting) {
      return;
    }
    if (pin !== confirmation) {
      setError('Los PIN no coinciden.');
      return;
    }
    if (passwordError) {
      setError(passwordError);
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const admin = await appContainer.createFirstAdmin.execute({
        name,
        pin,
        ...(passwordRequested ? { password } : {}),
      });
      onComplete(toSessionUser(admin));
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSubmitting(false);
    }
  };

  const submitDisabled =
    submitting ||
    name.trim().length === 0 ||
    pin.length < 4 ||
    pin !== confirmation ||
    passwordError !== null;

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
              Configura tu caja
            </h1>
            <p className="mt-2 max-w-sm text-sm leading-6 text-muted">
              Esta instalación todavía no tiene usuarios. Crea el primer administrador para empezar
              a operar; después podrás dar de alta cajeros y supervisores desde Usuarios.
            </p>
          </div>

          <div className="space-y-3 text-[11px] text-muted">
            <p className="flex items-center gap-2">
              <ShieldCheck size={15} className="text-accent" aria-hidden="true" />
              El PIN y la contraseña se guardan con PBKDF2-SHA256; nunca en texto plano.
            </p>
            <p className="flex items-center gap-2">
              <Store size={15} className="text-accent" aria-hidden="true" />
              Este paso se ejecuta una sola vez y queda auditado.
            </p>
          </div>
        </section>

        <section className="p-6 sm:p-9">
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-accent">
            Primer administrador
          </p>
          <h2 className="mt-1 text-lg font-bold tracking-tight text-ink">Datos de acceso</h2>

          <form
            className="mt-5 space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <div>
              <label
                htmlFor="setup-name"
                className="block text-[11px] font-bold uppercase tracking-[0.14em] text-muted"
              >
                Nombre
              </label>
              <input
                id="setup-name"
                type="text"
                autoComplete="name"
                autoFocus
                value={name}
                maxLength={80}
                onChange={(event) => {
                  setName(event.target.value);
                  setError(null);
                }}
                className="mt-2 h-11 w-full rounded-xl border border-line bg-canvas px-3.5 text-sm font-semibold text-ink outline-none transition-colors focus:border-accent/70"
              />
            </div>

            <div>
              <label
                htmlFor="setup-pin"
                className="block text-[11px] font-bold uppercase tracking-[0.14em] text-muted"
              >
                PIN (4 a 6 dígitos)
              </label>
              <input
                id="setup-pin"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                value={pin}
                maxLength={6}
                onChange={(event) => {
                  setPin(event.target.value.replace(/\D/g, '').slice(0, 6));
                  setError(null);
                }}
                className="tabular mt-2 h-11 w-full rounded-xl border border-line bg-canvas px-3.5 text-sm font-semibold tracking-[0.3em] text-ink outline-none transition-colors focus:border-accent/70"
              />
            </div>

            <div>
              <label
                htmlFor="setup-pin-confirm"
                className="block text-[11px] font-bold uppercase tracking-[0.14em] text-muted"
              >
                Confirmar PIN
              </label>
              <input
                id="setup-pin-confirm"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                value={confirmation}
                maxLength={6}
                onChange={(event) => {
                  setConfirmation(event.target.value.replace(/\D/g, '').slice(0, 6));
                  setError(null);
                }}
                className="tabular mt-2 h-11 w-full rounded-xl border border-line bg-canvas px-3.5 text-sm font-semibold tracking-[0.3em] text-ink outline-none transition-colors focus:border-accent/70"
              />
            </div>

            <div className="rounded-2xl border border-line bg-panel-soft/40 p-3">
              <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                Contraseña (opcional)
              </p>
              <p className="mt-1 text-[10px] leading-4 text-subtle">
                Te permite iniciar sesión sin PIN, por ejemplo en equipos compartidos. {PASSWORD_HINT}
              </p>
              <div className="mt-3 space-y-3">
                <div>
                  <label
                    htmlFor="setup-password"
                    className="block text-[10px] font-bold uppercase tracking-[0.12em] text-muted"
                  >
                    Contraseña
                  </label>
                  <input
                    id="setup-password"
                    type="password"
                    autoComplete="new-password"
                    value={password}
                    maxLength={128}
                    onChange={(event) => {
                      setPassword(event.target.value);
                      setError(null);
                    }}
                    className="mt-1 h-11 w-full rounded-xl border border-line bg-canvas px-3.5 text-sm font-semibold text-ink outline-none transition-colors focus:border-accent/70"
                  />
                </div>
                <div>
                  <label
                    htmlFor="setup-password-confirm"
                    className="block text-[10px] font-bold uppercase tracking-[0.12em] text-muted"
                  >
                    Confirmar contraseña
                  </label>
                  <input
                    id="setup-password-confirm"
                    type="password"
                    autoComplete="new-password"
                    value={passwordConfirmation}
                    maxLength={128}
                    onChange={(event) => {
                      setPasswordConfirmation(event.target.value);
                      setError(null);
                    }}
                    className="mt-1 h-11 w-full rounded-xl border border-line bg-canvas px-3.5 text-sm font-semibold text-ink outline-none transition-colors focus:border-accent/70"
                  />
                </div>
              </div>
              {passwordError && (
                <p className="mt-2 text-[10px] font-medium text-warning">{passwordError}</p>
              )}
            </div>

            {(error || mismatch) && (
              <p
                role="alert"
                className="rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-xs font-medium leading-5 text-danger"
              >
                {error ?? 'Los PIN no coinciden.'}
              </p>
            )}

            <button
              type="submit"
              disabled={submitDisabled}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-accent px-4 text-sm font-bold text-canvas transition-colors hover:bg-[#34d36f] disabled:cursor-not-allowed disabled:bg-panel-soft disabled:text-subtle"
            >
              {submitting ? (
                <>
                  <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                  Creando administrador…
                </>
              ) : (
                <>
                  <KeyRound size={16} aria-hidden="true" />
                  Crear administrador
                </>
              )}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
