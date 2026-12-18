import {
  Building2,
  Copy,
  DatabaseBackup,
  Download,
  FileJson,
  LoaderCircle,
  Lock,
  Save,
  Settings as SettingsIcon,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { isAppError } from '../../../core/domain/errors';
import { isTauriRuntime } from '../../../infrastructure/database/client';
import { appContainer } from '../../composition-root';
import { refreshActiveShift } from '../../lib/active-shift';
import { pickTextFile, saveTextFile } from '../../lib/download';
import { usePosStore } from '../../store/pos-store';
import { useSessionStore, toSessionUser, type SessionUser } from '../../store/session-store';
import { useSettingsStore } from '../../store/settings-store';

interface SettingsPageProps {
  user: SessionUser;
}

interface SettingsFormState {
  businessName: string;
  rfc: string;
  address: string;
  phone: string;
  ticketFooter: string;
}

type BackupReminderFrequency = 'off' | 'daily' | 'weekly' | 'monthly';

interface BackupReminderState {
  frequency: BackupReminderFrequency;
  lastBackupAt: string | null;
}

const BACKUP_REMINDER_STORAGE_KEY = 'cajati-pos.backup-reminder.v1';

const BACKUP_REMINDER_OPTIONS: Array<{ value: BackupReminderFrequency; label: string }> = [
  { value: 'off', label: 'Desactivado' },
  { value: 'daily', label: 'Diario' },
  { value: 'weekly', label: 'Semanal' },
  { value: 'monthly', label: 'Mensual' },
];

const BACKUP_REMINDER_INTERVAL_MS: Record<Exclude<BackupReminderFrequency, 'off'>, number> = {
  daily: 24 * 60 * 60 * 1000,
  weekly: 7 * 24 * 60 * 60 * 1000,
  monthly: 30 * 24 * 60 * 60 * 1000,
};

function loadBackupReminder(): BackupReminderState {
  try {
    const raw = window.localStorage.getItem(BACKUP_REMINDER_STORAGE_KEY);
    if (!raw) {
      return { frequency: 'off', lastBackupAt: null };
    }
    const parsed = JSON.parse(raw) as Partial<BackupReminderState> | null;
    const frequency = BACKUP_REMINDER_OPTIONS.some((option) => option.value === parsed?.frequency)
      ? (parsed!.frequency as BackupReminderFrequency)
      : 'off';
    const lastBackupAt =
      typeof parsed?.lastBackupAt === 'string' &&
      !Number.isNaN(new Date(parsed.lastBackupAt).getTime())
        ? parsed.lastBackupAt
        : null;
    return { frequency, lastBackupAt };
  } catch {
    return { frequency: 'off', lastBackupAt: null };
  }
}

function persistBackupReminder(state: BackupReminderState): void {
  try {
    window.localStorage.setItem(BACKUP_REMINDER_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // A browser with storage disabled still gets the in-memory reminder state.
  }
}

function errorMessage(caught: unknown, fallback: string): string {
  if (isAppError(caught)) {
    return caught.message;
  }
  return caught instanceof Error ? caught.message : fallback;
}

export function SettingsPage({ user }: SettingsPageProps) {
  const canManage = user.role === 'ADMIN';
  const settings = useSettingsStore((state) => state.settings);
  const setSettings = useSettingsStore((state) => state.setSettings);
  const loadSettings = useSettingsStore((state) => state.load);
  const [form, setForm] = useState<SettingsFormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [backupWarning, setBackupWarning] = useState<string | null>(null);
  const [restoreSummary, setRestoreSummary] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [newPassphrase, setNewPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [restorePassphrase, setRestorePassphrase] = useState('');
  const [restoreRecoveryCode, setRestoreRecoveryCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
  const [recoveryCopied, setRecoveryCopied] = useState(false);
  const [reminder, setReminder] = useState<BackupReminderState>(() => loadBackupReminder());
  const [signatureFileName, setSignatureFileName] = useState<string | null>(null);
  const [signatureContent, setSignatureContent] = useState<string | null>(null);
  const nativeDialogs = isTauriRuntime();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const updateReminder = (patch: Partial<BackupReminderState>) => {
    setReminder((current) => {
      const next = { ...current, ...patch };
      persistBackupReminder(next);
      return next;
    });
  };

  const reminderDue =
    reminder.frequency !== 'off' &&
    (reminder.lastBackupAt === null ||
      Date.now() - new Date(reminder.lastBackupAt).getTime() >=
        BACKUP_REMINDER_INTERVAL_MS[reminder.frequency]);

  const copyRecoveryCode = async () => {
    if (!recoveryCode) {
      return;
    }
    try {
      await navigator.clipboard.writeText(recoveryCode);
      setRecoveryCopied(true);
    } catch {
      setRecoveryCopied(false);
    }
  };

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    if (settings && !form) {
      setForm({
        businessName: settings.businessName,
        rfc: settings.rfc,
        address: settings.address,
        phone: settings.phone,
        ticketFooter: settings.ticketFooter,
      });
    }
  }, [settings, form]);

  const saveSettings = async () => {
    if (!form || saving) {
      return;
    }
    if (!form.businessName.trim()) {
      setSaveError('El nombre del negocio es obligatorio.');
      return;
    }
    setSaving(true);
    setSaveError(null);
    setSavedNotice(null);
    try {
      const updated = await appContainer.updateBusinessSettings.execute({
        actorUserId: user.id,
        businessName: form.businessName,
        rfc: form.rfc,
        address: form.address,
        phone: form.phone,
        ticketFooter: form.ticketFooter,
      });
      setSettings(updated);
      setSavedNotice('Configuración guardada. Los tickets ya usan estos datos.');
    } catch (caught) {
      setSaveError(errorMessage(caught, 'No se pudo guardar la configuración.'));
    } finally {
      setSaving(false);
    }
  };

  const createBackup = async () => {
    if (backupBusy) {
      return;
    }
    if (newPassphrase.length < 8 || newPassphrase.length > 200) {
      setBackupError('La contraseña del respaldo debe tener entre 8 y 200 caracteres.');
      return;
    }
    if (newPassphrase !== confirmPassphrase) {
      setBackupError('Las contraseñas no coinciden.');
      return;
    }
    setBackupBusy(true);
    setBackupError(null);
    setBackupWarning(null);
    setRestoreSummary(null);
    setRecoveryCode(null);
    setRecoveryCopied(false);
    try {
      const file = await appContainer.createBackup.execute({
        actorUserId: user.id,
        passphrase: newPassphrase,
      });
      const backupResult = await saveTextFile(file.fileName, file.content, file.mimeType);
      if (backupResult.status === 'cancelled') {
        setBackupError('Guardado cancelado. El respaldo no se escribió; inténtalo de nuevo.');
        return;
      }
      setNewPassphrase('');
      setConfirmPassphrase('');
      setRecoveryCode(file.recoveryCode);
      updateReminder({ lastBackupAt: new Date().toISOString() });
      const signatureResult = await saveTextFile(
        file.signature.fileName,
        file.signature.content,
        file.signature.mimeType,
      );
      if (signatureResult.status === 'cancelled') {
        setBackupWarning(
          'El respaldo cifrado se guardó, pero la firma .sig no se guardó. Anota el código de recuperación y crea otro respaldo si quieres conservar la firma separada.',
        );
        return;
      }
      setRestoreSummary(
        'Respaldo cifrado descargado junto con su firma .sig (Ed25519 verificable sin contraseña). Conserva ambos archivos, la contraseña o el código de recuperación: sin alguno de ellos no se puede restaurar.',
      );
    } catch (caught) {
      setBackupError(errorMessage(caught, 'No se pudo generar o guardar el respaldo.'));
    } finally {
      setBackupBusy(false);
    }
  };

  const pickSignature = async () => {
    try {
      const picked = await pickTextFile({
        extension: 'sig',
        filterName: 'Firma de respaldo (.sig)',
        fallbackName: 'respaldo.json.sig',
      });
      if (!picked) {
        return;
      }
      setSignatureFileName(picked.name);
      setSignatureContent(picked.content);
      setBackupError(null);
    } catch (caught) {
      setBackupError(errorMessage(caught, 'No se pudo leer la firma del respaldo.'));
    }
  };

  const restoreFromContent = async (fileName: string, content: string) => {
    if (restoring) {
      return;
    }
    setRestoring(true);
    setBackupError(null);
    setBackupWarning(null);
    setRestoreSummary(null);
    try {
      const result = await appContainer.restoreBackup.execute({
        actorUserId: user.id,
        fileName,
        content,
        ...(restorePassphrase.length > 0 ? { passphrase: restorePassphrase } : {}),
        ...(restoreRecoveryCode.trim().length > 0
          ? { recoveryCode: restoreRecoveryCode.trim() }
          : {}),
        ...(signatureContent ? { signatureContent } : {}),
      });
      setRestoreSummary(`${result.summary} · ${result.restoredAt.toLocaleString('es-MX')}`);
      setRestorePassphrase('');
      setRestoreRecoveryCode('');
      setRecoveryCode(null);
      setRecoveryCopied(false);
      setSignatureFileName(null);
      setSignatureContent(null);
      // The restored snapshot may predate the current settings or even the
      // signed-in account; refresh both so the UI never shows stale data.
      await useSettingsStore.getState().load();
      setForm(null);
      const restoredActor = await appContainer.users.findById(user.id);
      usePosStore.getState().clearCart();
      usePosStore.getState().resetShiftSummary();
      if (!restoredActor || !restoredActor.active) {
        useSessionStore.getState().signOut();
      } else {
        const session = toSessionUser(restoredActor);
        useSessionStore.getState().setUser(session);
        await refreshActiveShift(session.id);
      }
    } catch (caught) {
      setBackupError(errorMessage(caught, 'No se pudo restaurar el respaldo.'));
    } finally {
      setRestoring(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const restoreFromFile = async (file: File) => {
    const content = await file.text();
    await restoreFromContent(file.name, content);
  };

  const pickAndRestore = async () => {
    try {
      const picked = await pickTextFile({
        extension: 'json',
        filterName: 'Respaldo CajaTi POS (.json)',
        fallbackName: 'respaldo.json',
      });
      if (!picked) {
        return;
      }
      if (!window.confirm('Restaurar reemplazará los datos actuales. ¿Deseas continuar?')) {
        return;
      }
      await restoreFromContent(picked.name, picked.content);
    } catch (caught) {
      setBackupError(errorMessage(caught, 'No se pudo leer el respaldo seleccionado.'));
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
          Solo un administrador puede editar la configuración del negocio y administrar respaldos.
        </p>
      </main>
    );
  }

  return (
    <main className="flex min-w-0 flex-1 flex-col gap-4 p-3 sm:p-5 lg:min-h-0 lg:overflow-y-auto">
      <header className="flex shrink-0 flex-col gap-2">
        <div className="flex items-center gap-2">
          <h1 className="text-lg font-bold tracking-tight text-ink sm:text-xl">Ajustes</h1>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel-soft px-2 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
            <SettingsIcon size={12} aria-hidden="true" />
            Administrador
          </span>
        </div>
        <p className="text-[11px] text-muted">
          Datos fiscales y de contacto del negocio, más respaldo local de la información.
        </p>
      </header>

      <section className="rounded-[28px] border border-line bg-panel p-4 shadow-[var(--shadow-panel)] sm:p-5">
        <div className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent/10 text-accent">
            <Building2 size={17} aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-sm font-bold text-ink">Datos del negocio</h2>
            <p className="text-[10px] text-subtle">Se imprimen en el ticket y futuras facturas.</p>
          </div>
        </div>

        {!form ? (
          <div className="flex items-center gap-2 py-8 text-sm text-muted">
            <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
            Cargando configuración…
          </div>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="sm:col-span-2">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                Nombre del negocio
              </span>
              <input
                value={form.businessName}
                onChange={(event) => setForm({ ...form, businessName: event.target.value })}
                className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-accent/70"
              />
            </label>
            <label>
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                RFC
              </span>
              <input
                value={form.rfc}
                onChange={(event) =>
                  setForm({ ...form, rfc: event.target.value.toUpperCase().slice(0, 13) })
                }
                placeholder="XAXX010101000"
                className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm uppercase text-ink outline-none placeholder:normal-case placeholder:text-subtle focus:border-accent/70"
              />
            </label>
            <label>
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                Teléfono
              </span>
              <input
                value={form.phone}
                onChange={(event) => setForm({ ...form, phone: event.target.value })}
                className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-accent/70"
              />
            </label>
            <label className="sm:col-span-2">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                Dirección
              </span>
              <input
                value={form.address}
                onChange={(event) => setForm({ ...form, address: event.target.value })}
                className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-accent/70"
              />
            </label>
            <label className="sm:col-span-2">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                Pie de ticket
              </span>
              <input
                value={form.ticketFooter}
                onChange={(event) => setForm({ ...form, ticketFooter: event.target.value })}
                maxLength={200}
                className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-accent/70"
              />
            </label>
          </div>
        )}

        {saveError && (
          <p
            role="alert"
            className="mt-3 rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-xs text-danger"
          >
            {saveError}
          </p>
        )}
        {savedNotice && (
          <p className="mt-3 rounded-xl border border-accent/30 bg-accent/5 px-3 py-2 text-xs text-accent">
            {savedNotice}
          </p>
        )}

        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={() => void saveSettings()}
            disabled={saving || !form}
            className="flex h-11 items-center justify-center gap-2 rounded-xl bg-accent px-5 text-xs font-bold text-canvas transition-colors hover:bg-[#34d36f] disabled:opacity-50"
          >
            {saving ? (
              <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
            ) : (
              <Save size={15} aria-hidden="true" />
            )}
            Guardar cambios
          </button>
        </div>
      </section>

      <section className="rounded-[28px] border border-line bg-panel p-4 shadow-[var(--shadow-panel)] sm:p-5">
        <div className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent/10 text-accent">
            <DatabaseBackup size={17} aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-sm font-bold text-ink">Respaldos</h2>
            <p className="text-[10px] text-subtle">{appContainer.backupService.describe()}</p>
          </div>
        </div>

        <div className="mt-4 rounded-2xl border border-line bg-panel-soft/40 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-ink">Respaldo programado</p>
              <p className="mt-0.5 text-[10px] leading-4 text-muted">
                CajaTi POS no guarda tu contraseña ni escribe archivos sin pedirla. Programa un
                recordatorio y, cuando toque, descarga el respaldo capturando la contraseña en ese
                momento.
              </p>
              {reminder.lastBackupAt && (
                <p className="mt-1 text-[10px] text-subtle">
                  Último respaldo guardado en este dispositivo:{' '}
                  {new Date(reminder.lastBackupAt).toLocaleString('es-MX')}
                </p>
              )}
            </div>
            <label className="block shrink-0">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                Recordatorio
              </span>
              <select
                value={reminder.frequency}
                onChange={(event) =>
                  updateReminder({ frequency: event.target.value as BackupReminderFrequency })
                }
                className="mt-1 h-9 w-full min-w-40 rounded-xl border border-line bg-canvas px-3 text-xs font-semibold text-ink outline-none focus:border-accent/70"
              >
                {BACKUP_REMINDER_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {reminderDue && (
            <p
              role="status"
              className="mt-3 rounded-xl border border-warning/40 bg-warning/5 px-3 py-2 text-[11px] font-medium text-warning"
            >
              Es momento de crear un respaldo. Captura la contraseña abajo y pulsa “Descargar
              respaldo”; el recordatorio se reinicia al guardar el archivo.
            </p>
          )}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-line bg-panel-soft/40 p-3.5">
            <div className="flex items-center gap-2">
              <FileJson size={16} className="text-muted" aria-hidden="true" />
              <p className="text-xs font-semibold text-ink">Crear respaldo</p>
            </div>
            <p className="mt-1 text-[10px] leading-4 text-muted">
              Guarda un archivo cifrado (AES-256-GCM con llave aleatoria envuelta por contraseña y
              por código de recuperación, PBKDF2-HMAC-SHA256) con ventas, inventario, clientes,
              turnos y configuración, más su firma separada .sig (Ed25519 verificable sin
              contraseña). La contraseña no se guarda en el dispositivo.
            </p>
            <div className="mt-3 space-y-2">
              <label className="block">
                <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                  Contraseña del respaldo
                </span>
                <input
                  type="password"
                  value={newPassphrase}
                  onChange={(event) => setNewPassphrase(event.target.value)}
                  maxLength={200}
                  autoComplete="new-password"
                  placeholder="Mínimo 8 caracteres"
                  className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-accent/70"
                />
              </label>
              <label className="block">
                <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                  Confirmar contraseña
                </span>
                <input
                  type="password"
                  value={confirmPassphrase}
                  onChange={(event) => setConfirmPassphrase(event.target.value)}
                  maxLength={200}
                  autoComplete="new-password"
                  className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-accent/70"
                />
              </label>
            </div>
            <button
              type="button"
              onClick={() => void createBackup()}
              disabled={backupBusy || !appContainer.backupAvailable}
              className="mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-accent/40 bg-accent/10 text-xs font-bold text-accent transition-colors hover:bg-accent/15 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {backupBusy ? (
                <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
              ) : (
                <Download size={15} aria-hidden="true" />
              )}
              Descargar respaldo
            </button>
          </div>

          <div className="rounded-2xl border border-line bg-panel-soft/40 p-3.5">
            <div className="flex items-center gap-2">
              <Upload size={16} className="text-muted" aria-hidden="true" />
              <p className="text-xs font-semibold text-ink">Restaurar respaldo</p>
            </div>
            <p className="mt-1 text-[10px] leading-4 text-muted">
              Reemplaza la información actual con el contenido del archivo seleccionado. Si el
              respaldo está cifrado, ingresa su contraseña o su código de recuperación antes de
              seleccionar el archivo.
            </p>
            <label className="mt-3 block">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                Contraseña del respaldo (si está cifrado)
              </span>
              <input
                type="password"
                value={restorePassphrase}
                onChange={(event) => setRestorePassphrase(event.target.value)}
                maxLength={200}
                autoComplete="new-password"
                className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-accent/70"
              />
            </label>
            <label className="mt-2 block">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                Código de recuperación (si no usas contraseña)
              </span>
              <input
                type="text"
                value={restoreRecoveryCode}
                onChange={(event) => setRestoreRecoveryCode(event.target.value)}
                maxLength={80}
                autoComplete="off"
                spellCheck={false}
                placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                className="tabular mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm uppercase text-ink outline-none placeholder:text-[10px] placeholder:normal-case placeholder:text-subtle focus:border-accent/70"
              />
            </label>
            <div className="mt-3 flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                Firma .sig (opcional)
              </span>
              {signatureContent ? (
                <button
                  type="button"
                  onClick={() => {
                    setSignatureFileName(null);
                    setSignatureContent(null);
                  }}
                  className="text-[10px] font-semibold text-muted underline-offset-2 hover:underline"
                >
                  Quitar firma
                </button>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => void pickSignature()}
              disabled={restoring || !appContainer.backupAvailable}
              className="mt-1 flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-line bg-canvas px-3 text-xs font-semibold text-ink transition-colors hover:bg-panel-soft disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ShieldCheck size={15} aria-hidden="true" />
              {signatureFileName ? signatureFileName : 'Seleccionar firma (.sig)'}
            </button>
            {nativeDialogs ? (
              <button
                type="button"
                onClick={() => void pickAndRestore()}
                disabled={restoring || !appContainer.backupAvailable}
                className="mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-line bg-panel text-xs font-bold text-ink transition-colors hover:bg-panel-soft disabled:cursor-not-allowed disabled:opacity-50"
              >
                {restoring ? (
                  <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Upload size={15} aria-hidden="true" />
                )}
                Seleccionar archivo
              </button>
            ) : (
              <label
                className={[
                  'mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-line bg-panel text-xs font-bold text-ink transition-colors',
                  appContainer.backupAvailable
                    ? 'cursor-pointer hover:bg-panel-soft'
                    : 'cursor-not-allowed opacity-50',
                ].join(' ')}
              >
                {restoring ? (
                  <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Upload size={15} aria-hidden="true" />
                )}
                Seleccionar archivo
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  disabled={restoring || !appContainer.backupAvailable}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (!file) {
                      return;
                    }
                    if (
                      !window.confirm(
                        'Restaurar reemplazará los datos actuales. ¿Deseas continuar?',
                      )
                    ) {
                      event.target.value = '';
                      return;
                    }
                    void restoreFromFile(file);
                  }}
                />
              </label>
            )}
          </div>
        </div>

        {recoveryCode && (
          <div className="mt-4 rounded-2xl border border-accent/40 bg-accent/5 p-3.5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-ink">
                  Código de recuperación (se muestra una sola vez)
                </p>
                <p className="mt-0.5 text-[10px] leading-4 text-muted">
                  Anótalo o guárdalo en un lugar seguro. Permite restaurar este respaldo si pierdes
                  la contraseña; CajaTi POS no lo guarda ni lo vuelve a mostrar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setRecoveryCode(null);
                  setRecoveryCopied(false);
                }}
                className="shrink-0 text-[10px] font-semibold text-muted underline-offset-2 hover:underline"
              >
                Ocultar
              </button>
            </div>
            <p
              role="status"
              aria-label="Código de recuperación generado"
              className="tabular mt-3 select-all rounded-xl border border-line bg-canvas px-3 py-2.5 text-center text-sm font-bold tracking-[0.14em] text-ink"
            >
              {recoveryCode}
            </p>
            <div className="mt-2 flex items-center justify-end gap-2">
              {recoveryCopied && (
                <span className="text-[10px] font-semibold text-accent">Código copiado</span>
              )}
              <button
                type="button"
                onClick={() => void copyRecoveryCode()}
                className="flex h-8 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-[11px] font-semibold text-ink transition-colors hover:bg-panel-soft"
              >
                <Copy size={13} aria-hidden="true" />
                Copiar código
              </button>
            </div>
          </div>
        )}

        {backupError && (
          <p
            role="alert"
            className="mt-3 rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-xs text-danger"
          >
            {backupError}
          </p>
        )}
        {backupWarning && (
          <p
            role="status"
            className="mt-3 rounded-xl border border-warning/30 bg-warning/5 px-3 py-2 text-xs text-warning"
          >
            {backupWarning}
          </p>
        )}
        {restoreSummary && (
          <p className="mt-3 rounded-xl border border-accent/30 bg-accent/5 px-3 py-2 text-xs text-accent">
            {restoreSummary}
          </p>
        )}

        <div className="mt-4 flex items-start gap-2 rounded-xl border border-warning/25 bg-warning/5 px-3 py-2.5 text-[10px] leading-4 text-warning">
          <ShieldCheck size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          <p>
            {appContainer.backupAvailable
              ? 'El respaldo guarda una copia cifrada (AES-256-GCM v3 con llave aleatoria envuelta por contraseña y código de recuperación) de la base SQLite (o del estado en memoria en modo demo), más una firma separada .sig Ed25519 verificable con clave pública sin contraseña. Restaurar verifica la firma si la seleccionas, descifra con contraseña o código de recuperación y valida integridad, esquema y administrador activo antes de reemplazar los datos; también acepta respaldos antiguos v1 sin cifrar y v2 con contraseña. CajaTi POS nunca guarda la contraseña ni el código de recuperación.'
              : 'El respaldo del archivo SQLite en este modo aún no está implementado. Mientras tanto, no borres los datos del dispositivo ni desinstales la aplicación: no existe todavía una copia verificada que puedas restaurar.'}
          </p>
        </div>
      </section>
    </main>
  );
}
