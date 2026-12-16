import {
  Building2,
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
import { appContainer } from '../../composition-root';
import { refreshActiveShift } from '../../lib/active-shift';
import { downloadTextFile } from '../../lib/download';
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
  const [restoreSummary, setRestoreSummary] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [newPassphrase, setNewPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [restorePassphrase, setRestorePassphrase] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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
    setRestoreSummary(null);
    try {
      const file = await appContainer.createBackup.execute({
        actorUserId: user.id,
        passphrase: newPassphrase,
      });
      downloadTextFile(file.fileName, file.content, file.mimeType);
      setNewPassphrase('');
      setConfirmPassphrase('');
      setRestoreSummary('Respaldo cifrado descargado. Conserva la contraseña: sin ella no se puede restaurar.');
    } catch (caught) {
      setBackupError(errorMessage(caught, 'No se pudo generar el respaldo.'));
    } finally {
      setBackupBusy(false);
    }
  };

  const restoreFromFile = async (file: File) => {
    if (restoring) {
      return;
    }
    setRestoring(true);
    setBackupError(null);
    setRestoreSummary(null);
    try {
      const content = await file.text();
      const result = await appContainer.restoreBackup.execute({
        actorUserId: user.id,
        fileName: file.name,
        content,
        ...(restorePassphrase.length > 0 ? { passphrase: restorePassphrase } : {}),
      });
      setRestoreSummary(`${result.summary} · ${result.restoredAt.toLocaleString('es-MX')}`);
      setRestorePassphrase('');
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

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-line bg-panel-soft/40 p-3.5">
            <div className="flex items-center gap-2">
              <FileJson size={16} className="text-muted" aria-hidden="true" />
              <p className="text-xs font-semibold text-ink">Crear respaldo</p>
            </div>
            <p className="mt-1 text-[10px] leading-4 text-muted">
              Descarga un archivo cifrado (AES-256-GCM) con ventas, inventario, clientes,
              turnos y configuración. La contraseña no se guarda en el dispositivo.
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
              respaldo está cifrado, ingresa su contraseña antes de seleccionar el archivo.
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
          </div>
        </div>

        {backupError && (
          <p
            role="alert"
            className="mt-3 rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-xs text-danger"
          >
            {backupError}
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
              ? 'El respaldo descarga una copia cifrada con contraseña de la base SQLite (o del estado en memoria en modo demo). Restaurar descifra, valida integridad, esquema y administrador activo antes de reemplazar los datos; también acepta respaldos antiguos sin cifrar.'
              : 'El respaldo del archivo SQLite en este modo aún no está implementado. Mientras tanto, no borres los datos del dispositivo ni desinstales la aplicación: no existe todavía una copia verificada que puedas restaurar.'}
          </p>
        </div>
      </section>
    </main>
  );
}
