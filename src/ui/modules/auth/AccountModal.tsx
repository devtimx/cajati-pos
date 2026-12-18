import { KeyRound, LoaderCircle, LockKeyhole, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { isAppError } from '../../../core/domain/errors';
import { appContainer } from '../../composition-root';
import { ModalShell } from '../../components/ModalShell';
import type { SessionUser } from '../../store/session-store';

interface AccountModalProps {
  user: SessionUser;
  onClose: () => void;
}

const PASSWORD_HINT = 'Mínimo 8 caracteres, con al menos una letra y un número.';

function errorMessage(caught: unknown, fallback: string): string {
  if (isAppError(caught)) {
    return caught.message;
  }
  return caught instanceof Error ? caught.message : fallback;
}

function isValidPassword(value: string): boolean {
  return (
    value.length >= 8 &&
    value.length <= 128 &&
    /[A-Za-z]/.test(value) &&
    /\d/.test(value)
  );
}

/** Self-service credential rotation for the signed-in user. */
export function AccountModal({ user, onClose }: AccountModalProps) {
  const [hasPassword, setHasPassword] = useState<boolean | null>(null);
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmNewPin, setConfirmNewPin] = useState('');
  const [pinSaving, setPinSaving] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinNotice, setPinNotice] = useState<string | null>(null);

  const [passwordCurrentPin, setPasswordCurrentPin] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordNotice, setPasswordNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    appContainer.listLoginUsers
      .execute()
      .then((users) => {
        if (!active) {
          return;
        }
        const own = users.find((candidate) => candidate.id === user.id);
        setHasPassword(own?.hasPassword ?? false);
      })
      .catch(() => {
        if (active) {
          setHasPassword(false);
        }
      });
    return () => {
      active = false;
    };
  }, [user.id]);

  const submitPinChange = async () => {
    if (pinSaving) {
      return;
    }
    if (!/^\d{4,6}$/.test(currentPin)) {
      setPinError('Ingresa tu PIN actual de 4 a 6 dígitos.');
      return;
    }
    if (!/^\d{4,6}$/.test(newPin)) {
      setPinError('El nuevo PIN debe tener entre 4 y 6 dígitos numéricos.');
      return;
    }
    if (newPin !== confirmNewPin) {
      setPinError('Los nuevos PIN no coinciden.');
      return;
    }
    setPinSaving(true);
    setPinError(null);
    setPinNotice(null);
    try {
      await appContainer.changeOwnPin.execute({
        userId: user.id,
        currentPin,
        newPin,
      });
      setCurrentPin('');
      setNewPin('');
      setConfirmNewPin('');
      setPinNotice('PIN actualizado correctamente.');
    } catch (caught) {
      setPinError(errorMessage(caught, 'No se pudo cambiar el PIN.'));
    } finally {
      setPinSaving(false);
    }
  };

  const submitPasswordChange = async () => {
    if (passwordSaving) {
      return;
    }
    if (!/^\d{4,6}$/.test(passwordCurrentPin)) {
      setPasswordError('Ingresa tu PIN actual de 4 a 6 dígitos para confirmar el cambio.');
      return;
    }
    if (!isValidPassword(newPassword)) {
      setPasswordError(PASSWORD_HINT);
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Las contraseñas no coinciden.');
      return;
    }
    setPasswordSaving(true);
    setPasswordError(null);
    setPasswordNotice(null);
    try {
      await appContainer.changeOwnPassword.execute({
        userId: user.id,
        currentPin: passwordCurrentPin,
        newPassword,
      });
      setPasswordCurrentPin('');
      setNewPassword('');
      setConfirmPassword('');
      setHasPassword(true);
      setPasswordNotice(
        hasPassword
          ? 'Contraseña actualizada correctamente.'
          : 'Contraseña creada. Ya puedes iniciar sesión con ella.',
      );
    } catch (caught) {
      setPasswordError(errorMessage(caught, 'No se pudo guardar la contraseña.'));
    } finally {
      setPasswordSaving(false);
    }
  };

  return (
    <ModalShell eyebrow="Seguridad personal" title="Mi cuenta" onClose={onClose} wide>
      <div className="grid gap-4 sm:grid-cols-2">
        <section className="rounded-2xl border border-line bg-panel-soft/40 p-4">
          <div className="flex items-center gap-2">
            <KeyRound size={16} className="text-accent" aria-hidden="true" />
            <h3 className="text-sm font-bold text-ink">Cambiar PIN</h3>
          </div>
          <p className="mt-1 text-[11px] leading-5 text-muted">
            Tu PIN se usa para entrar y autorizar operaciones. Se guarda cifrado con PBKDF2.
          </p>
          <div className="mt-3 space-y-3">
            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                PIN actual
              </span>
              <input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                value={currentPin}
                maxLength={6}
                onChange={(event) => {
                  setCurrentPin(event.target.value.replace(/\D/g, '').slice(0, 6));
                  setPinError(null);
                }}
                aria-label="PIN actual"
                className="tabular mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm tracking-[0.3em] text-ink outline-none focus:border-accent/70"
              />
            </label>
            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                Nuevo PIN (4-6 dígitos)
              </span>
              <input
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                value={newPin}
                maxLength={6}
                onChange={(event) => {
                  setNewPin(event.target.value.replace(/\D/g, '').slice(0, 6));
                  setPinError(null);
                }}
                aria-label="Nuevo PIN"
                className="tabular mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm tracking-[0.3em] text-ink outline-none focus:border-accent/70"
              />
            </label>
            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                Confirmar nuevo PIN
              </span>
              <input
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                value={confirmNewPin}
                maxLength={6}
                onChange={(event) => {
                  setConfirmNewPin(event.target.value.replace(/\D/g, '').slice(0, 6));
                  setPinError(null);
                }}
                aria-label="Confirmar nuevo PIN"
                className="tabular mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm tracking-[0.3em] text-ink outline-none focus:border-accent/70"
              />
            </label>
            {pinError && (
              <p
                role="alert"
                className="rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-[11px] text-danger"
              >
                {pinError}
              </p>
            )}
            {pinNotice && (
              <p
                role="status"
                className="rounded-xl border border-accent/30 bg-accent/5 px-3 py-2 text-[11px] text-accent"
              >
                {pinNotice}
              </p>
            )}
            <button
              type="button"
              onClick={() => void submitPinChange()}
              disabled={pinSaving}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-accent text-xs font-bold text-canvas hover:bg-[#34d36f] disabled:opacity-50"
            >
              {pinSaving && <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />}
              Actualizar PIN
            </button>
          </div>
        </section>

        <section className="rounded-2xl border border-line bg-panel-soft/40 p-4">
          <div className="flex items-center gap-2">
            <LockKeyhole size={16} className="text-accent" aria-hidden="true" />
            <h3 className="text-sm font-bold text-ink">Contraseña de acceso</h3>
          </div>
          <p className="mt-1 text-[11px] leading-5 text-muted">
            {hasPassword === null
              ? 'Consultando estado de la contraseña…'
              : hasPassword
                ? 'Ya tienes contraseña. Puedes cambiarla cuando quieras.'
                : 'Opcional: crea una contraseña para iniciar sesión además del PIN.'}
          </p>
          <div className="mt-3 space-y-3">
            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                PIN actual para confirmar
              </span>
              <input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                value={passwordCurrentPin}
                maxLength={6}
                onChange={(event) => {
                  setPasswordCurrentPin(event.target.value.replace(/\D/g, '').slice(0, 6));
                  setPasswordError(null);
                }}
                aria-label="PIN actual para contraseña"
                className="tabular mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm tracking-[0.3em] text-ink outline-none focus:border-accent/70"
              />
            </label>
            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                Nueva contraseña
              </span>
              <input
                type="password"
                autoComplete="new-password"
                value={newPassword}
                maxLength={128}
                onChange={(event) => {
                  setNewPassword(event.target.value);
                  setPasswordError(null);
                }}
                aria-label="Nueva contraseña"
                placeholder={PASSWORD_HINT}
                className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none placeholder:text-[10px] placeholder:text-subtle focus:border-accent/70"
              />
            </label>
            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                Confirmar contraseña
              </span>
              <input
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                maxLength={128}
                onChange={(event) => {
                  setConfirmPassword(event.target.value);
                  setPasswordError(null);
                }}
                aria-label="Confirmar nueva contraseña"
                className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-accent/70"
              />
            </label>
            {passwordError && (
              <p
                role="alert"
                className="rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-[11px] text-danger"
              >
                {passwordError}
              </p>
            )}
            {passwordNotice && (
              <p
                role="status"
                className="rounded-xl border border-accent/30 bg-accent/5 px-3 py-2 text-[11px] text-accent"
              >
                {passwordNotice}
              </p>
            )}
            <button
              type="button"
              onClick={() => void submitPasswordChange()}
              disabled={passwordSaving}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-accent/40 bg-accent/10 text-xs font-bold text-accent hover:bg-accent/15 disabled:opacity-50"
            >
              {passwordSaving && (
                <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
              )}
              {hasPassword ? 'Cambiar contraseña' : 'Crear contraseña'}
            </button>
          </div>
        </section>
      </div>
      <p className="mt-4 flex items-start gap-1.5 text-[10px] leading-4 text-subtle">
        <ShieldCheck size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
        Los intentos fallidos en estas operaciones cuentan para el bloqueo temporal de tu cuenta.
      </p>
    </ModalShell>
  );
}
