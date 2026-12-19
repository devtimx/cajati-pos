# 006 — Reportes, configuración del negocio y respaldos

- **Estado:** Cerrado (MVP v0.2) — implementado y aprobado.
- **Revisión:** 2026-12-15 — nota de atomicidad SQLite actualizada a la sesión transaccional nativa (autorizada por el propietario del proyecto).
- **Revisión:** 2026-12-16 — nota de estado: persistencia SQLite Wasm/OPFS en navegador, SQLite nativo en Tauri, primer administrador y respaldo no disponible en modos persistentes; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de verificación: puente Rust compilado y probado (14 pruebas), ejecutable y migración 1 verificados; respaldo/restauración nativa Tauri implementados con validación de integridad, esquema y administrador activo; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de cierre de riesgos: respaldo SQLite verificado también en web OPFS (`WebBackupService` + worker), respaldo demo validado entidad por entidad con Zod, sesión de UI sanitizada y refrescada tras restaurar (incluido turno activo); suite 148 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de smoke real: en navegador Chromium con SQLite Wasm y OPFS se descargó un respaldo v1 íntegro (13 tablas, `ADMIN` activo), se alteró stock/precio y se creó la venta #000002, y al restaurar se revirtió a stock 23, precio $18.00 y venta #1 con cabecera POS `1 / $18.00 / $18.00` y sesión activa; un respaldo con SQLite corrupto se rechazó con mensaje seguro sin modificar datos; smoke manual no automatizado en CI; suite 148 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de revisión autorizada: respaldo cifrado v2 (AES-256-GCM + PBKDF2-HMAC-SHA256 con contraseña de 8–200 caracteres) en Tauri, web OPFS y demo, con lectura de sobres legacy v1 sin cifrar; smoke E2E web OPFS automatizado (`npm run test:e2e`) que cubre descarga cifrada, rechazo de contraseña ausente/incorrecta o archivo alterado, restauración y persistencia; suite 158 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-17 — nota de validación: respaldo cifrado v2, rechazos de restauración (alterado/contraseña ausente/incorrecta), restauración, recarga y reinicio del proceso validados en la app Tauri de escritorio vía WebView2 CDP; guardado/lectura nativo SAF de respaldo, `.sig` y CSV validado en emulador Android API 37, incluida cancelación de diálogos y restauración con firma (manual, no CI); suite 180 pruebas/21 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-17 — nota de revisión autorizada: firma separada `.sig` v1 (JSON `cajati-pos-backup-signature`, HMAC-SHA256 sobre `contexto|signedAt|contenido` con clave derivada de la contraseña por PBKDF2-HMAC-SHA256 y sal propia; es autenticación simétrica, no una firma de clave pública/privada) generada junto con el respaldo y verificada opcionalmente antes de descifrar/reemplazar; guardado/lectura mediante diálogo nativo de Tauri (`plugin-dialog` + `plugin-fs`) con fallback web y mensajes honestos al cancelar/fallar; instaladores MSI/NSIS, smoke Tauri y CI; suite 180 pruebas/21 archivos y 14 Rust; criterios de aceptación sin cambios, se agregan CA-12 y CA-13.
- **Revisión:** 2026-12-18 — nota de revisión autorizada (deuda técnica MVP): reporte de ventas neto de devoluciones parciales (`SalesReport.returnsCents`, neteo de brutas/netas/impuestos/descuentos/pagos/top productos) y exportación CSV RFC 4180 (`salesReportToCsv`, `shiftSummaryToCsv`) desde Reportes y cortes X/Z; respaldo v3 con llave de datos aleatoria (DEK) envuelta por separado con contraseña y con código de recuperación de un solo uso (alfabeto `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, 32 símbolos en 8 grupos de 4); firma separada `.sig` v2 Ed25519 verificable con clave pública sin contraseña (la v1 HMAC-SHA256 queda como legacy restaurable); recordatorio local configurable de respaldo (Desactivado/Diario/Semanal/Mensual en `localStorage`, sin guardar secretos ni escribir sin diálogo); se conservan CA-01 a CA-13 y se agregan CA-14 a CA-17; suite 214 pruebas/23 archivos y 14 Rust.
- **Revisión:** 2026-12-19 — nota de alcance: la firma de código con CA, las certificaciones y el empaquetado/firma de distribución (MSI/NSIS, APK/AAB Android de release, tiendas) no son pendientes del proyecto y son responsabilidad de quien use o distribuya el proyecto; los instaladores locales se generan sin firma; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-19 — nota de cierre formal (autorizada por el propietario del proyecto): spec cerrada y aprobada sobre el MVP v0.2; CI (`.github/workflows/ci.yml`) queda como opcional y no bloqueante, con su ejecución en GitHub Actions dada por cerrada; las fases futuras (CFDI 4.0, sincronización remota, ESC/POS nativo, terminales de pago, impuestos configurables, etc.) quedan pendientes de decisión futura y no son deuda activa; criterios de aceptación sin cambios.
- **Módulo:** `reports` / `settings` / `backup` (Reportes y Respaldos; Configuración del Negocio).
- **Fuente:** `cajati-pos-sdd-spec.md` §3, Módulo 6 (RF-06.1, RF-06.2).
- **Depende de:** Módulo 1 (ventas, pagos y líneas, devoluciones parciales), Módulo 2 (productos,
  costos y stock bajo), Módulo 3 (turnos y movimientos), Módulo 4 (clientes), Módulo 5
  (autorización por rol, bloqueo y auditoría).
- **Implementación:**
  - Dominio: `src/core/domain/reporting.ts` (`buildSalesReport`, `salesReportToCsv`,
    `shiftSummaryToCsv`), `src/core/domain/entities.ts`, `src/core/domain/errors.ts`.
  - Validadores: `src/core/validators/reports.ts`, `src/core/validators/settings.ts`.
  - Casos de uso: `src/core/use-cases/reports/get-sales-report.ts`,
    `src/core/use-cases/settings/update-business-settings.ts`,
    `src/core/use-cases/backup/create-backup.ts`, `restore-backup.ts`.
  - Puertos y adaptadores: `src/core/ports/backup.ts`,
    `src/infrastructure/backup/backup-crypto.ts`,
    `src/infrastructure/backup/backup-signature.ts`,
    `src/infrastructure/backup/sqlite-backup-envelope.ts`,
    `src/infrastructure/backup/in-memory-state-schema.ts`,
    `src/infrastructure/backup/in-memory-backup-service.ts`,
    `src/infrastructure/backup/web-backup-service.ts`,
    `src/infrastructure/backup/tauri-backup-service.ts`,
    `src/infrastructure/backup/unavailable-backup-service.ts`,
    `src/infrastructure/database/web/web-backup-validation.ts`,
    `src-tauri/src/db.rs` (comandos `create_database_backup`/`restore_database_backup`),
    `src/infrastructure/repositories/in-memory/*`, `src/infrastructure/repositories/drizzle/*`
    (reloj inyectado vía `Clock`).
  - UI: `src/ui/modules/reports/ReportsPage.tsx`,
    `src/ui/modules/settings/SettingsPage.tsx`, `src/ui/store/settings-store.ts`,
    `src/ui/lib/download.ts`, `src/ui/modules/shifts/CutXModal.tsx`,
    `src/ui/components/Sidebar.tsx`, `src/ui/App.tsx`,
    `src/ui/composition-root.ts`; en Tauri, `src-tauri/src/lib.rs` (registro de
    `tauri-plugin-dialog`/`tauri-plugin-fs`), `src-tauri/capabilities/default.json` (permisos
    mínimos) y `src-tauri/tauri.conf.json` (metadatos de bundle).

---

## 1. Objetivo

Dar visibilidad operativa al negocio con un reporte agregado de ventas (neto de devoluciones
parciales), utilidad estimada, pagos, productos más vendidos y alertas de stock bajo, exportable a
CSV; permitir editar los datos fiscales/contacto que alimentarán tickets y futuras facturas; y
ofrecer respaldo/restauración local verificable del estado para proteger la información, con
cifrado por contraseña o código de recuperación y firma asimétrica Ed25519 sin contraseña.

## 2. Alcance

### Incluido

- **Reporte de ventas (`GetSalesReport`) para `ADMIN` y `SUPERVISOR`:**
  - Filtro por rango de fechas inclusivo (`from <= to`); rango invertido rechazado con
    `INVALID_REPORT_RANGE`.
  - Solo ventas `COMPLETED`; las devoluciones parciales (`SaleReturn`) del periodo se netean de
    las métricas, pagos y top productos.
  - Métricas: número de ventas, ventas brutas netas, ventas netas, IVA, IEPS, descuentos, costo,
    utilidad estimada, ticket promedio, efectivo vendido neto y `returnsCents`.
  - Desglose por método de pago siempre con los 5 métodos (`CASH`, `CARD`, `TRANSFER`, `VOUCHER`,
    `CREDIT`), con conteo de pagos e importe neto.
  - Top 10 productos por ingreso neto, acumulando cantidad, ingreso y utilidad por `productId`.
  - Productos con stock bajo (`active && trackInventory && stock <= minStock`) ordenados por stock
    ascendente.
- **Exportación CSV RFC 4180 (actualización 2026-12-18):**
  - `salesReportToCsv(report)` y `shiftSummaryToCsv(summary)` en `src/core/domain/reporting.ts`;
    importes en centavos enteros, fechas ISO 8601, fin de línea CRLF.
  - Página **Reportes** (`ADMIN`/`SUPERVISOR`): botón `Exportar CSV` que guarda
    `reporte-ventas-YYYY-MM-DD.csv` con `saveTextFile(..., 'text/csv')`.
  - Cortes X/Z (`CutXModal`): botón `CSV` que guarda
    `corte-<x|z>-<últimos 8 del turno>-YYYY-MM-DD.csv` con `shiftSummaryToCsv(summary)`.
  - En Tauri el guardado usa diálogo nativo (`plugin-dialog` + `plugin-fs`); en navegador descarga
    por anchor/Blob. La cancelación se informa sin mensaje de éxito.
- **Página Reportes** solo para `ADMIN`/`SUPERVISOR`: presets Hoy, Ayer, 7 días, Este mes; rango
  personalizado con fechas; tarjetas de métricas, barras por método de pago, lista de top
  productos, lista de stock bajo, fecha de generación y exportación CSV; fallback "Acceso
  restringido" para cajeros. Con devoluciones en el rango muestra `Bruto … · Dev. …` en Ventas
  netas y `· Devoluciones …` en Impuestos.
- **Configuración del negocio (`UpdateBusinessSettings`) solo para `ADMIN`:**
  nombre del negocio obligatorio, RFC opcional validado/normalizado a mayúsculas, dirección,
  teléfono y pie de ticket; conserva el pie previo si se envía vacío; audita `SETTINGS_UPDATE`.
- **Página Ajustes solo para `ADMIN`:** formulario de datos del negocio y sección de respaldos;
  fallback "Acceso restringido" para otros roles.
- **Respaldo (`CreateBackup`, `RestoreBackup`) solo para `ADMIN` (actualizado 2026-12-18):**
  - **Sobre v3:** el texto plano (estado en memoria demo o bytes SQLite) se cifra con AES-256-GCM
    usando una DEK aleatoria de 32 bytes; la DEK se envuelve por separado con una clave derivada de
    la contraseña (`passphraseWrap`) y con otra derivada de un código de recuperación generado
    (`recoveryWrap`). En Tauri y web OPFS el formato es `cajati-pos-sqlite-backup` v3; en demo es
    `cajati-pos-backup` v3.
  - **Código de recuperación:** 32 símbolos del alfabeto `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`
    (sin `0/O/1/I`), mostrado en 8 grupos de 4 separados por `-`; se muestra una sola vez al crear
    el respaldo, no se guarda ni se audita. Permite restaurar aunque se pierda la contraseña.
  - **Firma separada `.sig` v2 Ed25519:** cada respaldo genera un par Ed25519 efímero y firma
    `cajati-pos-backup-signature-v2|signedAt|content`; el `.sig` incluye `publicKey` (32 bytes),
    `fingerprint` (SHA-256 de la clave pública), `contentSha256` (SHA-256 del respaldo) y
    `signature` (64 bytes). Se verifica **sin contraseña** antes de descifrar o reemplazar.
  - **Compatibilidad:** los sobres v1 sin cifrar, v2 con contraseña (AES-256-GCM + PBKDF2) y la
    firma `.sig` v1 HMAC-SHA256 legacy siguen siendo restaurables. La firma v1 exige contraseña.
  - **Recordatorio local de respaldo:** preferencia de UI `off`/`daily`/`weekly`/`monthly`
    (Desactivado/Diario/Semanal/Mensual) persistida en `localStorage`
    (`cajati-pos.backup-reminder.v1`) junto con la fecha del último respaldo guardado; muestra un
    aviso cuando vence. No guarda contraseñas ni códigos y no crea archivos automáticamente: el
    respaldo siempre se genera pidiendo la contraseña y confirmando el diálogo de guardado.
  - **Guardado/lectura:** `saveTextFile`/`pickTextFile` (`src/ui/lib/download.ts`): en Tauri usa
    `@tauri-apps/plugin-dialog` (`save`/`open`) y `@tauri-apps/plugin-fs`
    (`writeTextFile`/`readTextFile`) con permisos `dialog:allow-save`, `dialog:allow-open`,
    `fs:allow-write-text-file` y `fs:allow-read-text-file`; en navegador usa descarga por anchor e
    `input[type=file]`. El resultado distingue `saved` de `cancelled`; una cancelación o error de
    escritura nunca muestra mensaje de éxito (si se guarda el respaldo pero se cancela la firma, se
    muestra un aviso específico).
  - **Restauración:** desde archivo `.json` o contenido, con contraseña y/o código de
    recuperación y `.sig` opcional; valida actor `ADMIN` antes de reemplazar, verifica la firma si
    se envía, descifra v3 (código de recuperación o contraseña), v2 (contraseña) o acepta v1 sin
    cifrar, valida integridad/esquema/administrador activo, revive fechas, reemplaza el estado,
    devuelve resumen y audita `BACKUP_RESTORE` con `signatureVerified` y `usedRecoveryCode`.
  - **Post-restauración en UI:** recarga la configuración, limpia el formulario, carrito y resumen
    de turno, y relee el actor restaurado; si no existe o está inactivo cierra sesión; si sigue
    activo actualiza `SessionUser` (sanitizado) y recalcula su turno abierto.

### Fuera de alcance

- Restauración selectiva por tablas/entidades, recuperación de la contraseña (solo el código de
  recuperación o una nueva contraseña administrativa) y respaldos programados que se ejecuten o
  escriban archivos automáticamente sin capturar la contraseña y confirmar el diálogo (solo existe
  el recordatorio local configurable). Tampoco hay historial/rotación automática de respaldos ni
  sincronización de respaldos a la nube.
- Exportación de reportes en PDF/Excel, envío por correo/WhatsApp o exportación de cortes fuera de
  CSV.
- Panel/dashboard en tiempo real, comparativas entre periodos, filtros por cajero, sucursal o
  método de pago, o reportes de inventario/clientes dedicados.
- Edición de impuestos, moneda, datos de impresora, logo, certificados CSD o configuración por
  sucursal.
- Facturación CFDI 4.0 y uso de los datos fiscales del negocio en un CFDI real.
- Limpieza/purga histórica de ventas o auditoría.

---

## 3. Actores

| Actor | Permisos |
| --- | --- |
| Administrador (`ADMIN`) | Ver reportes, exportar CSV, editar configuración del negocio, crear y restaurar respaldos y configurar el recordatorio local. |
| Supervisor (`SUPERVISOR`) | Ver reportes y exportar CSV; no edita configuración ni administra respaldos. |
| Cajero (`CASHIER`) | Sin acceso a reportes, configuración ni respaldos; las páginas muestran Acceso restringido y los casos de uso rechazan. |
| Sistema | Agrega ventas del rango y netea devoluciones con aritmética entera, serializa CSV RFC 4180, valida respaldos, cifra/descifra y audita cambios/operaciones sin secretos. |

La autorización se valida dentro de `GetSalesReport`, `UpdateBusinessSettings`, `CreateBackup` y
`RestoreBackup` con `assertRole`; la UI solo refleja el resultado.

---

## 4. Contratos

### 4.1 Entidades y resultados

```ts
export interface ReportPaymentTotal {
  method: PaymentMethod;
  count: number;
  amountCents: number;
}

export interface TopProductReportRow {
  productId: string;
  name: string;
  quantity: number;
  revenueCents: number;
  profitCents: number;
}

export interface SalesReport {
  from: Date;
  to: Date;
  generatedAt: Date;
  salesCount: number;
  grossSalesCents: number;       // ventas COMPLETED menos devoluciones del periodo
  netSalesCents: number;         // subtotal neto
  taxIvaCents: number;
  taxIepsCents: number;
  discountCents: number;
  costCents: number;
  profitCents: number;
  averageTicketCents: number;
  cashSalesCents: number;        // pagos CASH netos de devoluciones
  returnsCents: number;          // totalCents devuelto en el periodo
  payments: ReportPaymentTotal[];       // siempre 5 métodos, en orden fijo
  topProducts: TopProductReportRow[];   // máx. 10, ordenados por ingreso desc
  lowStockProducts: Product[];          // stock ascendente
}

export interface BusinessSettings {
  businessName: string;
  rfc: string;
  address: string;
  phone: string;
  ticketFooter: string;
}

export interface BackupSignatureFile {
  fileName: string; // "<backup>.json.sig"
  mimeType: string; // 'application/json'
  content: string;  // JSON cajati-pos-backup-signature v2 (Ed25519) al crear
}

export interface BackupFile {
  fileName: string;
  mimeType: string; // 'application/json'
  content: string;  // JSON del sobre v3
  signature: BackupSignatureFile;
  /** Código de recuperación de un solo uso; la UI lo muestra una vez y no se persiste. */
  recoveryCode: string;
}

export interface BackupRestoreResult {
  restoredAt: Date;
  summary: string; // "<n> productos, <n> clientes, <n> ventas."
}

export interface BackupService {
  describe(): string;
  create(passphrase: string): Promise<BackupFile>;
  restore(
    fileName: string,
    content: string,
    passphrase?: string,
    signatureContent?: string,
    recoveryCode?: string,
  ): Promise<BackupRestoreResult>;
}
```

### 4.2 Entradas (Zod)

```ts
export const salesReportSchema = z.object({
  actorUserId: z.string().trim().min(1).max(64),
  from: z.coerce.date(),
  to: z.coerce.date(),
});

export const updateBusinessSettingsSchema = z.object({
  actorUserId: z.string().trim().min(1).max(64),
  businessName: z.string().trim().min(1).max(120),
  rfc: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/, 'El RFC no tiene un formato válido.')
    .optional()
    .or(z.literal('')),
  address: z.string().trim().max(200).optional().or(z.literal('')),
  phone: z.string().trim().max(30).optional().or(z.literal('')),
  ticketFooter: z.string().trim().max(200).optional().or(z.literal('')),
});

const backupPassphraseSchema = z
  .string()
  .min(8, 'La contraseña del respaldo debe tener al menos 8 caracteres.')
  .max(200, 'La contraseña del respaldo no puede exceder 200 caracteres.');

export const createBackupSchema = z.object({
  actorUserId: z.string().trim().min(1).max(64),
  passphrase: backupPassphraseSchema,
});

export const restoreBackupSchema = z.object({
  actorUserId: z.string().trim().min(1).max(64),
  fileName: z.string().trim().min(1).max(200),
  content: z.string().min(2).max(20_000_000),
  // Opcional porque los respaldos legacy v1 no están cifrados y los v2/v3 sin
  // secreto fallan con BACKUP_PASSPHRASE_REQUIRED.
  passphrase: z.string().max(200).optional(),
  /** Código de recuperación opcional para respaldos v3. */
  recoveryCode: z.string().max(200).optional(),
  /** Contenido del archivo .sig separado; se verifica antes de descifrar. */
  signatureContent: z.string().min(2).max(8_192).optional(),
});
```

### 4.3 Firma separada `.sig` v2 Ed25519 y v1 legacy

```json
{
  "format": "cajati-pos-backup-signature",
  "version": 2,
  "algorithm": "Ed25519",
  "publicKey": "<base64 de 32 bytes>",
  "fingerprint": "<base64 de SHA-256(publicKey), 32 bytes>",
  "contentSha256": "<base64 de SHA-256(content), 32 bytes>",
  "signature": "<base64 de 64 bytes>",
  "signedAt": "2026-12-18T12:00:00.000Z"
}
```

- **Creación (`createBackupSignatureV2`):** genera un par Ed25519 efímero; firma
  `cajati-pos-backup-signature-v2|signedAt|content`; exporta la clave pública raw (32 bytes),
  calcula `fingerprint = SHA-256(publicKey)` y `contentSha256 = SHA-256(content)`. El resultado se
  serializa como JSON con `format`, `version: 2`, `algorithm: 'Ed25519'` y `signedAt` ISO.
- **Verificación (`verifyBackupSignatureV2`):** exige contenido no vacío y firma JSON de hasta
  8192 caracteres con `format`, `version: 2`, `algorithm: 'Ed25519'`, `signedAt` fecha válida
  (≤64 caracteres) y los campos base64 con longitudes exactas (32/32/32/64 bytes). Comprueba
  `fingerprint` contra `SHA-256(publicKey)`, `contentSha256` contra `SHA-256(content)` y luego
  verifica la firma Ed25519; cualquier fallo, alteración o firma de otro respaldo lanza
  `INVALID_BACKUP_SIGNATURE` ("La firma del respaldo no es válida o no corresponde al archivo.").
  **No requiere contraseña.**
- **Despacho (`verifyBackupSignature(content, signature, passphrase?)`):** si el JSON de la firma
  tiene `version === 2`, usa Ed25519 sin secreto. Si no, aplica el flujo legacy v1 HMAC-SHA256:
  sin contraseña lanza `BACKUP_PASSPHRASE_REQUIRED` ("La firma del respaldo requiere la contraseña.
  Ingresa la contraseña para restaurarlo."); con contraseña >200, formato inválido, hash
  `contentSha256` distinto o HMAC incorrecto lanza `INVALID_BACKUP_SIGNATURE`.
- **Legacy v1 (no se emite al crear respaldos desde 2026-12-18):** JSON
  `cajati-pos-backup-signature` v1, `algorithm: 'HMAC-SHA256'`, `kdf: 'PBKDF2-HMAC-SHA256'`,
  `iterations: 600000`, `salt` (16 bytes), `contentSha256`, `signature` (32 bytes) y `signedAt`;
  HMAC sobre `cajati-pos-backup-signature-v1|signedAt|content` con clave derivada de la contraseña
  y la sal del `.sig`. Su verificación es simétrica y exige la contraseña.
- `backupSignatureFileNameFor(fileName)` devuelve `${fileName}.sig`.

### 4.4 Sobres de respaldo (v3 actual, v2 y v1 legacy)

```json
{
  "format": "cajati-pos-sqlite-backup",
  "version": 3,
  "exportedAt": "2026-12-18T12:00:00.000Z",
  "encrypted": {
    "cipher": "AES-256-GCM",
    "kdf": "PBKDF2-HMAC-SHA256",
    "iterations": 600000,
    "iv": "<base64 de 12 bytes>",
    "ciphertext": "<base64 del payload cifrado con la DEK>",
    "passphraseWrap": {
      "kdf": "PBKDF2-HMAC-SHA256",
      "iterations": 600000,
      "salt": "<base64 de 16 bytes>",
      "iv": "<base64 de 12 bytes>",
      "wrappedKey": "<base64 de 48 bytes: DEK 32 + tag GCM 16>"
    },
    "recoveryWrap": {
      "kdf": "PBKDF2-HMAC-SHA256",
      "iterations": 600000,
      "salt": "<base64 de 16 bytes>",
      "iv": "<base64 de 12 bytes>",
      "wrappedKey": "<base64 de 48 bytes: DEK 32 + tag GCM 16>"
    }
  }
}
```

- **Envoltura v3 (`EncryptedBackupPayloadV3`):** `cipher`, `kdf`, `iterations`, `iv`, `ciphertext`,
  `passphraseWrap` y `recoveryWrap`; no hay `salt` en el nivel superior del payload. Cada
  `KeyWrapV3` tiene su propio `salt` (16 bytes) e `iv` (12 bytes); `wrappedKey` mide 48 bytes. El
  payload usa AAD `cajati-pos-backup-v3|format|context|exportedAt|cipher|kdf|iterations|iv`; cada
  wrap usa AAD `cajati-pos-backup-v3-wrap|kind|format|context|exportedAt|kdf|iterations|salt|iv`,
  donde `kind` es `passphrase` o `recovery` y `context` es `sqlite` o `memory`.
- **Demo (`cajati-pos-backup` v3):** `{ format, version: 3, exportedAt, encrypted }`; el texto
  plano cifrado es el estado en memoria completo serializado como JSON (usuarios, categorías,
  productos, clientes, abonos, turnos, ventas, devoluciones, movimientos, auditoría, configuración
  y `nextFolio`).
- **Tauri y web OPFS (`cajati-pos-sqlite-backup` v3):** mismo `encrypted`; el texto plano son los
  bytes del archivo SQLite. Límites: contenido del respaldo ≤ 20 000 000 caracteres, ciphertext
  ≤ 27 000 000 caracteres antes de decodificar y bytes SQLite decodificados ≤ 64 MiB.
- **Legacy v2 (`cajati-pos-backup`/`cajati-pos-sqlite-backup` con `version: 2`):** sobre cifrado
  solo con contraseña usando `EncryptedBackupPayload` clásico (con `salt` de 16 bytes en el nivel
  superior y AAD `cajati-pos-backup-v2|format|context|exportedAt|cipher|kdf|iterations|salt|iv`);
  sigue siendo restaurable con contraseña.
- **Legacy v1 sin cifrar:** `cajati-pos-backup` con `state`, y `cajati-pos-sqlite-backup` con
  `encoding: 'base64'` y `database`; restaurables sin contraseña.
- `summary` del resultado de restauración:
  `${products.length} productos, ${customers.length} clientes, ${sales.length} ventas.`

---

## 5. Reglas de negocio

### 5.1 Reporte de ventas y neteo de devoluciones

- `GetSalesReport` valida con Zod, comprueba `from <= to` (`INVALID_REPORT_RANGE`) antes de abrir
  la unidad de trabajo y luego exige actor activo con rol `ADMIN` o `SUPERVISOR`.
- Obtiene en paralelo `sales.listBetween(from, to)` (filtro inclusivo
  `createdAt >= from && createdAt <= to`, ordenado por fecha ascendente), `products.listAll()` y
  `saleReturns.listBetween(from, to)`; `generatedAt = clock.now()`.
- `buildSalesReport({ sales, products, saleReturns, from, to, generatedAt })` ignora ventas con
  `status !== 'COMPLETED'` y acumula sobre las completadas:
  - `salesCount`: número de ventas completadas (no disminuye por devoluciones).
  - `grossSalesCents = Σ sale.totalCents`, `netSalesCents = Σ sale.subtotalCents`,
    `taxIvaCents = Σ sale.taxIvaCents`, `taxIepsCents = Σ sale.taxIepsCents`,
    `discountCents = Σ sale.discountCents`.
  - Por cada línea: `lineCost = divideRoundHalfUp(unitCostCents × toQuantityMilli(quantity), 1_000)`
    (costo histórico half-up a centavos) y `lineProfit = line.subtotalCents − lineCost`;
    `costCents += lineCost`, `profitCents += lineProfit`.
  - `topProducts`: agrupa por `productId` con el `productNameSnapshot` de la línea; suma
    `quantity`, `revenueCents += line.totalCents` y `profitCents += lineProfit`; ordena por
    `revenueCents` descendente y toma hasta 10.
  - `payments`: inicializa los 5 métodos en cero; por cada pago suma `amountCents` y `count`.
  - **Neteo de devoluciones parciales (actualización 2026-12-18):** por cada `SaleReturn` del
    periodo suma `returnsCents += totalCents`, resta `totalCents` de `grossSalesCents`,
    `subtotalCents` de `netSalesCents`, `taxIvaCents`/`taxIepsCents` de IVA/IEPS y `discountCents`
    de descuentos; por cada pago de la devolución resta `amountCents` y `count -= 1` en su método;
    por cada ítem devuelto calcula `itemCost = half-up(unitCostCents × cantidad / 1000)` y
    `itemProfit = item.subtotalCents − itemCost`, resta costo/utilidad y, **solo si el producto ya
    existe en `topProducts`**, resta cantidad, ingreso y utilidad netos (una devolución de un
    producto que no aparece entre las ventas completadas del rango no crea una fila nueva). El
    reembolso y el Kardex correspondientes viven en `specs/002-cash-shifts.md`.
  - `averageTicketCents = salesCount > 0 ? Math.round(grossSalesCents / salesCount) : 0` (brutas
    netas); `cashSalesCents` es el importe neto de `CASH` en `payments`.
  - `lowStockProducts = products.filter(active && trackInventory && stock <= minStock)` ordenado
    por `stock` ascendente (alerta también cuando el stock es igual al mínimo).
- Todos los importes son enteros en centavos; no hay flotantes en el resultado financiero.

### 5.2 Exportación CSV

- `csvField` convierte fechas a ISO 8601 y números a texto; entrecomilla con `"` y duplica comillas
  internas si el valor contiene `"`, coma, `\r` o `\n`; las filas se unen con CRLF y el archivo
  termina en CRLF (RFC 4180).
- `salesReportToCsv(report)`:
  1. Encabezado:
     `desde,hasta,generado_en,ventas,ventas_brutas_centavos,ventas_netas_centavos,iva_centavos,ieps_centavos,descuentos_centavos,costo_centavos,utilidad_centavos,ticket_promedio_centavos,efectivo_centavos,devoluciones_centavos`.
  2. Fila de datos con `from`, `to`, `generatedAt` ISO, `salesCount`, `grossSalesCents`,
     `netSalesCents`, `taxIvaCents`, `taxIepsCents`, `discountCents`, `costCents`, `profitCents`,
     `averageTicketCents`, `cashSalesCents` y `returnsCents`.
  3. Línea en blanco; bloque `metodo_pago,operaciones,monto_centavos` con los 5 métodos en orden
     fijo (`CASH`, `CARD`, `TRANSFER`, `VOUCHER`, `CREDIT`).
  4. Línea en blanco; bloque `producto_id,producto,cantidad,ingresos_centavos,utilidad_centavos`
     con las filas de `topProducts`.
- `shiftSummaryToCsv(summary)`: bloque `concepto,valor` con las filas `turno_id`, `usuario_id`,
  `estado`, `abierto_en`, `cerrado_en`, `fondo_inicial_centavos`, `ventas`,
  `ventas_brutas_centavos`, `ventas_efectivo_centavos`, `iva_centavos`, `ieps_centavos`,
  `descuentos_centavos`, `devoluciones_centavos`, `reembolsos_efectivo_centavos`,
  `retiros_centavos`, `depositos_centavos`, `gastos_centavos`, `efectivo_esperado_centavos`,
  `efectivo_declarado_centavos`, `diferencia_centavos` y `generado_en` (fecha ISO); luego línea en
  blanco y bloque `metodo_pago,operaciones,monto_centavos` con los pagos del turno.
- La exportación es de solo lectura: no modifica datos ni audita; la UI muestra el error de
  cancelación o de escritura sin mensaje de éxito.

### 5.3 Configuración del negocio

- `UpdateBusinessSettings` valida con Zod; `businessName` obligatorio (falla Zod si queda vacío),
  `rfc` opcional con formato de persona física/moral y mayúsculas automáticas; dirección, teléfono
  y pie de ticket opcionales con límites de longitud.
- Solo `ADMIN` activo puede actualizar (`assertRole`).
- Normalización: `rfc`, `address` y `phone` se guardan como `''` si vienen vacíos/espacios;
  `ticketFooter` vacío o solo espacios **conserva el pie actual** (`input.ticketFooter?.trim() ||
  current.ticketFooter`), por lo que la UI no permite borrar el pie de ticket existente.
- Guarda en `repositories.settings.save(updated)` y audita `SETTINGS_UPDATE` con
  `detailsJson = { businessName, rfc }` (sin dirección, teléfono ni pie).
- `useSettingsStore` carga la configuración al iniciar la app y al abrir Ajustes; el
  `businessName` se usa como respaldo visual del nombre del negocio.

### 5.4 Respaldo y restauración

- **Crear (`CreateBackup`):**
  1. Valida con Zod (`passphrase` de 8–200 caracteres con mensajes específicos de longitud) y
     comprueba rol `ADMIN` dentro de una unidad de trabajo.
  2. Llama a `BackupService.create(passphrase)`:
     - Genera DEK aleatoria de 32 bytes e IV aleatorio de 12 bytes; cifra el payload (bytes SQLite
       o JSON del estado demo) con AES-256-GCM y el AAD de payload v3.
     - Genera el código de recuperación (32 símbolos, rechazo de bytes `>= 224` para distribución
       uniforme) y lo formatea en 8 grupos de 4 con `-`.
     - Deriva la KEK de contraseña y la KEK del código normalizado con PBKDF2-HMAC-SHA256
       (600 000 iteraciones) usando sales aleatorias independientes de 16 bytes; cifra la DEK con
       AES-256-GCM (IV propio de 12 bytes) y el AAD de wrap v3 correspondiente (`passphrase` o
       `recovery`), guardando `wrappedKey` de 48 bytes.
     - Arma el sobre v3 (`cajati-pos-backup` o `cajati-pos-sqlite-backup`) con
       `JSON.stringify(envelope, null, 2)` y `mimeType: 'application/json'`.
     - Genera la firma separada `.sig` v2 Ed25519 con `signedAt = exportedAt` y la devuelve en
       `BackupFile.signature`; devuelve también `recoveryCode`.
  3. `fileName` se deriva de `exportedAt.toISOString().slice(0, 19)` reemplazando `:` y `T` por
     `-`, resultando `cajati-pos-YYYY-MM-DD-HH-MM-SS.json` (UTC); la firma usa el mismo nombre con
     sufijo `.sig`.
  4. Audita `BACKUP_CREATE` con `fileName`, `signatureFileName` y
     `sizeBytes = content.length`; ni la contraseña ni el código de recuperación se guardan o
     auditan.
- **Restaurar (`RestoreBackup`):**
  1. Valida con Zod (`content` entre 2 y 20 000 000 caracteres; `fileName` 1–200; `passphrase`
     opcional ≤200; `recoveryCode` opcional ≤200; `signatureContent` opcional 2–8192).
  2. **Antes de reemplazar**, verifica en la base actual que el actor exista, esté activo y tenga
     rol `ADMIN` (`USER_NOT_FOUND`, `USER_INACTIVE`, `PERMISSION_DENIED`).
  3. Llama a `backupService.restore(fileName, content, passphrase, signatureContent, recoveryCode)`.
  4. Si se envió firma, el adaptador llama a `verifyBackupSignature(content, signatureContent,
     passphrase)` **antes** de parsear/descifrar/reemplazar. Un `.sig` v2 se verifica sin
     contraseña; un `.sig` v1 sin contraseña falla con `BACKUP_PASSPHRASE_REQUIRED`.
  5. El adaptador parsea el sobre y rechaza formato/versión inválidos, tamaños excedidos,
     `wrappedKey`/salt/IV con longitudes incorrectas o ciphertext mal formado (`INVALID_BACKUP` o
     `INVALID_BACKUP_PASSPHRASE` según el caso).
  6. Descifrado:
     - **v3:** si se envía `recoveryCode` no vacío, tiene prioridad sobre `passphrase`; se
       normaliza (quita espacios/guiones y pasa a mayúsculas), debe tener 32 símbolos del alfabeto o
       lanza `INVALID_BACKUP_RECOVERY_CODE` ("El código de recuperación no tiene un formato
       válido."); si no, se usa la contraseña normalizada como está. Sin ninguno de los dos →
       `BACKUP_PASSPHRASE_REQUIRED` ("Este respaldo está protegido: ingresa la contraseña o el
       código de recuperación."). Código incorrecto/alterado →
       `INVALID_BACKUP_RECOVERY_CODE` ("El código de recuperación no es correcto o el respaldo fue
       alterado."). Contraseña >200 o incorrecta/alterada → `INVALID_BACKUP_PASSPHRASE` ("La
       contraseña no es correcta o el respaldo fue alterado.").
     - **v2:** solo contraseña (`decryptBackupPayload`); ausente →
       `BACKUP_PASSPHRASE_REQUIRED`; incorrecta/alterada → `INVALID_BACKUP_PASSPHRASE`.
     - **v1:** se acepta sin contraseña.
  7. En demo, `InMemoryBackupService.restore` revive fechas (`createdAt`, `updatedAt`, `openedAt`,
     `closedAt`, `lockedUntil`, `cancelledAt`) y valida el estado completo con
     `inMemoryStateSchema` (Zod): todas las colecciones como arreglos, cada entidad con sus campos,
     importes enteros en centavos, fechas `Date` válidas, estados/roles/métodos en sus enums y al
     menos un usuario `ADMIN` activo; si no, `INVALID_BACKUP` sin modificar el estado. En Tauri y
     web OPFS se valida tamaño (≤64 MiB), `PRAGMA integrity_check`, las **16 tablas** y un
     administrador activo antes de reemplazar; Tauri descifra en TS, re-envuelve como v1 para Rust
     y Rust revalida el snapshot.
  8. Reemplaza el estado con `database.replaceState` o intercambia el archivo SQLite; si falla,
     `BACKUP_RESTORE_FAILED`. En web OPFS se restauran los bytes previos si falla el intercambio.
  9. Devuelve `restoredAt = clock.now()` (o `now()` del adaptador web) y `summary` con conteos de
     productos, clientes y ventas.
  10. Audita `BACKUP_RESTORE` **después** del reemplazo: busca de nuevo al actor en el estado
      restaurado y usa `userId = actor?.id ?? null` (puede ser `null` si no existía en el respaldo);
      `detailsJson` incluye `fileName`, `restoredAt` ISO, `summary`, `signatureVerified`
      (`signatureContent !== undefined`) y `usedRecoveryCode` (`Boolean(recoveryCode)`), sin
      secretos.

### 5.5 Recordatorio local de respaldo

- La UI de Ajustes guarda en `localStorage` bajo `cajati-pos.backup-reminder.v1` el estado
  `{ frequency: 'off' | 'daily' | 'weekly' | 'monthly', lastBackupAt: string | null }`.
- Si el valor no existe, está corrupto o tiene una frecuencia desconocida, se usa
  `{ frequency: 'off', lastBackupAt: null }`; si `localStorage` falla al escribir, el estado sigue
  funcionando en memoria.
- Intervalos: `daily` 24 h, `weekly` 7 días, `monthly` 30 días. El aviso está vencido si la
  frecuencia no es `off` y (`lastBackupAt` es `null` o `Date.now() - lastBackupAt >= intervalo`).
- El recordatorio es solo un aviso local: no guarda la contraseña ni el código de recuperación, no
  crea archivos por sí mismo y no solicita permisos. Al guardar el archivo del respaldo (no al
  cancelar) se actualiza `lastBackupAt`, lo que reinicia el recordatorio.
- Al crear el respaldo se pide la contraseña en ese momento; si el usuario cancela el diálogo de
  guardado del respaldo no se actualiza `lastBackupAt` ni se muestra código, y si solo se cancela
  la firma se conserva el respaldo guardado, se muestra el código y se avisa que el `.sig` no se
  guardó.

### 5.6 UI de reportes, cortes y respaldo

- **Página Reportes:**
  - Presets Hoy, Ayer, 7 días (últimos 7 días incluyendo hoy) y Este mes (día 1 hasta hoy); rango
    personalizado con dos inputs `YYYY-MM-DD`; si faltan o son inválidos muestra "Selecciona un
    rango de fechas válido."; al aplicar usa inicio del día para `from` y fin del día para `to`.
  - Muestra tarjetas de Ventas netas (con `Bruto …` y, si `returnsCents > 0`,
    `Bruto … · Dev. …`), Ticket promedio, Utilidad estimada (con costo), Impuestos (IVA + IEPS y,
    si `returnsCents > 0`, `· Devoluciones …`); barras de pagos con conteo e importe; Top 10
    productos con cantidad, ingreso y utilidad; stock bajo; y "Generado el …".
  - Botón `Exportar CSV` (`disabled` sin reporte, cargando o exportando): llama a
    `saveTextFile('reporte-ventas-YYYY-MM-DD.csv', salesReportToCsv(report), 'text/csv')` donde la
    fecha es `toDateInput(report.to)`. Cancelación → "Guardado cancelado. El archivo CSV no se
    escribió."; éxito → `Reporte exportado: ${fileName}`; error → "No se pudo exportar el reporte a
    CSV.".
- **Cortes X/Z (`CutXModal`):**
  - Botón `CSV` (muestra `Exportando…` mientras guarda): archivo
    `corte-<x|z>-<últimos 8 caracteres del id del turno>-YYYY-MM-DD.csv`, fecha
    `(isZ && shift.closedAt ? shift.closedAt : summary.generatedAt).toISOString().slice(0, 10)` y
    `shiftSummaryToCsv(summary)`. Cancelación → "Guardado cancelado. El archivo CSV no se escribió.";
    éxito → `Corte exportado: ${fileName}`; error → "No se pudo exportar el corte a CSV.".
  - El resumen del corte muestra las filas conciliadas `Ventas en efectivo`,
    `Reembolsos en efectivo`, `Devoluciones (netas en ventas)` y `Devoluciones`; los movimientos
    operativos se etiquetan `SALE_CANCEL: 'Cancelación de venta'` y
    `SALE_REFUND: 'Reembolso por devolución'` (ver `specs/002-cash-shifts.md`).
- **Ajustes — respaldo:**
  - Muestra `backupService.describe()`: demo
    `Respaldo cifrado del estado en memoria con recuperación (demostración web).`; Tauri
    `Respaldo cifrado nativo de cajati.sqlite con recuperación y firma Ed25519.`; web OPFS
    `Respaldo cifrado de la base SQLite OPFS con recuperación y firma Ed25519.`. Si el modo no
    tiene respaldo (`UnavailableBackupService`, `backupAvailable = false`) los controles quedan
    deshabilitados y se muestra: "El respaldo del archivo SQLite en este modo aún no está
    implementado. Mientras tanto, no borres los datos del dispositivo ni desinstales la
    aplicación: no existe todavía una copia verificada que puedas restaurar.".
  - **Crear respaldo:** campos `Contraseña del respaldo` (placeholder "Mínimo 8 caracteres",
    `maxLength=200`) y `Confirmar contraseña`; valida "La contraseña del respaldo debe tener entre 8
    y 200 caracteres." y "Las contraseñas no coinciden."; botón `Descargar respaldo`. Ejecuta
    `CreateBackup`, guarda el `.json` con `saveTextFile` y luego el `.sig`. Si se cancela el
    respaldo → error "Guardado cancelado. El respaldo no se escribió; inténtalo de nuevo." y
    retorna sin limpiar contraseña, mostrar código ni actualizar `lastBackupAt`. Si se guarda el
    respaldo: limpia contraseñas, guarda `recoveryCode` en memoria para mostrarlo una vez,
    actualiza `lastBackupAt` e intenta guardar el `.sig`; si la firma se cancela → aviso "El
    respaldo cifrado se guardó, pero la firma .sig no se guardó. Anota el código de recuperación y
    crea otro respaldo si quieres conservar la firma separada."; si ambos se guardan → mensaje
    "Respaldo cifrado descargado junto con su firma .sig (Ed25519 verificable sin contraseña).
    Conserva ambos archivos, la contraseña o el código de recuperación: sin alguno de ellos no se
    puede restaurar.".
  - **Panel de código de recuperación:** `role="status"`,
    `aria-label="Código de recuperación generado"`, título "Código de recuperación (se muestra una
    sola vez)", nota "Anótalo o guárdalo en un lugar seguro. Permite restaurar este respaldo si
    pierdes la contraseña; CajaTi POS no lo guarda ni lo vuelve a mostrar.", botones `Copiar
    código` (muestra "Código copiado" solo si `navigator.clipboard.writeText` tiene éxito) y
    `Ocultar`.
  - **Restaurar respaldo:** campos `Contraseña del respaldo (si está cifrado)` (`maxLength=200`) y
    `Código de recuperación (si no usas contraseña)` (`maxLength=80`, placeholder
    `XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX`), firma opcional "Firma .sig (opcional)" con
    `Seleccionar firma (.sig)`/`Quitar firma`, y `Seleccionar archivo` (diálogo nativo en Tauri o
    `input[type=file]` `accept="application/json,.json"` en navegador) con confirmación
    `window.confirm('Restaurar reemplazará los datos actuales. ¿Deseas continuar?')`. Envía
    `passphrase`, `recoveryCode` (recortado) y `signatureContent` solo si están presentes. Tras
    restaurar muestra `${summary} · ${restoredAt.toLocaleString('es-MX')}`, limpia contraseña,
    contraseña de restauración, código capturado, panel de código y firma seleccionada; recarga
    `useSettingsStore`, limpia el formulario, carrito y resumen; relee el actor restaurado y, si no
    existe o está inactivo ejecuta `signOut`, o si sigue activo guarda su `SessionUser` sanitizado
    y recalcula su turno abierto.
  - **Recordatorio:** selector `Recordatorio` con opciones `Desactivado`, `Diario`, `Semanal` y
    `Mensual`; muestra "Último respaldo guardado en este dispositivo: <fecha local>" si existe; al
    vencer muestra el aviso `role="status"` "Es momento de crear un respaldo. Captura la contraseña
    abajo y pulsa “Descargar respaldo”; el recordatorio se reinicia al guardar el archivo.".
  - **Modo no disponible en navegador:** si el navegador persistente no expone OPFS y cae a
    memoria, `backupAvailable = false`, los controles se deshabilitan y
    `UnavailableBackupService` responde `BACKUP_NOT_AVAILABLE`.

---

## 6. Flujos

### 6.1 Consulta y exportación de reportes

1. Un administrador o supervisor navega a **Reportes**; la página carga el preset **Hoy** por
   defecto (inicio y fin del día local).
2. Al elegir Hoy, Ayer, 7 días o Este mes, se calculan `from`/`to` en hora local y se ejecuta
   `GetSalesReport`, que incluye las devoluciones parciales del periodo.
3. El rango personalizado usa dos inputs `YYYY-MM-DD`; si faltan o son inválidos muestra
   "Selecciona un rango de fechas válido."; al aplicar usa inicio del día para `from` y fin del día
   para `to`.
4. La UI muestra las métricas netas (con indicación de devoluciones cuando corresponde), pagos,
   top productos, stock bajo y fecha de generación.
5. Al pulsar `Exportar CSV`, se genera el CSV RFC 4180 y se guarda con `saveTextFile`; si el
   usuario cancela el diálogo se muestra "Guardado cancelado. El archivo CSV no se escribió."; si
   se guarda, `Reporte exportado: <nombre>`.
6. Desde **Turnos**, en el corte X/Z, `CSV` guarda `shiftSummaryToCsv(summary)` con nombre
   `corte-<x|z>-<turno>-<fecha>.csv` y los mismos mensajes de cancelación/éxito/error.

### 6.2 Edición de configuración

1. Un administrador entra a **Ajustes** y edita nombre, RFC, teléfono, dirección y pie de ticket.
2. Al guardar, `UpdateBusinessSettings` valida y persiste; la UI actualiza el store y muestra
   "Configuración guardada. Los tickets ya usan estos datos.".
3. Los errores de validación de dominio/Zod se muestran en el formulario sin modificar la
   configuración previa.

### 6.3 Respaldo, recuperación y restauración

1. Un administrador entra a **Ajustes** → **Respaldos**, elige opcionalmente la frecuencia del
   recordatorio local, captura una contraseña de 8–200 caracteres y su confirmación, y pulsa
   **Descargar respaldo**; se genera el sobre v3, el código de recuperación de un solo uso y la
   firma `.sig` Ed25519, y se guardan ambos archivos (diálogo nativo en Tauri o descarga en
   navegador).
2. El panel muestra el código de recuperación una sola vez con opciones `Copiar código` y
   `Ocultar`; al guardar el respaldo se actualiza `lastBackupAt` del recordatorio.
3. Para restaurar, el administrador puede ingresar la contraseña, o el código de recuperación si
   olvidó la contraseña, selecciona un `.json`, opcionalmente selecciona su `.sig`, confirma el
   reemplazo y espera el resumen. Los respaldos v1 legacy no requieren contraseña; los v2 legacy
   requieren contraseña y firma v1.
4. Si la firma `.sig` no corresponde, el respaldo/código/contraseña fue alterado, el código de
   recuperación tiene formato inválido o falta el secreto en un respaldo cifrado, se muestra el
   error estable sin reemplazar nada. Si el actor ya no es administrador activo en el estado
   actual, se rechaza antes de reemplazar.
5. Si el respaldo restaura un estado donde el administrador actual ya no existe o está inactivo,
   la UI cierra sesión y limpia carrito/turno para evitar operar con una sesión inválida.
6. Si el actor restaurado sigue activo, la UI refresca su sesión sanitizada y recalcula el turno
   abierto para evitar conservar rol o turno obsoletos.

---

## 7. Criterios de aceptación (Gherkin)

### CA-01 — Acceso a reportes por rol

```gherkin
Dado un usuario activo con rol ADMIN o SUPERVISOR
Cuando solicita el reporte de ventas de un rango válido
Entonces obtiene el reporte agregado
Dado un cajero o un administrador inactivo
Cuando solicita el reporte
Entonces se rechaza con PERMISSION_DENIED o USER_INACTIVE sin consultar ventas
```

### CA-02 — Rango inclusivo y solo ventas completadas

```gherkin
Dadas ventas completadas y canceladas en fechas distintas
Cuando se solicita el reporte con from y to inclusivos
Entonces solo se agregan las ventas COMPLETED cuyo createdAt está entre from y to, ambos inclusive
Y las ventas fuera del rango o canceladas no afectan las métricas
```

### CA-03 — Métricas financieras y neteo de devoluciones

```gherkin
Dado un rango con ventas completadas y devoluciones parciales del periodo
Cuando se genera el reporte
Entonces grossSalesCents es la suma de totalCents menos totalCents devuelto y netSalesCents la suma de subtotalCents menos subtotalCents devuelto
Y taxIvaCents, taxIepsCents y discountCents son las sumas de las ventas menos las devoluciones
Y costCents es la suma del costo de línea redondeado half-up y profitCents = Σ(subtotalCents − costoLínea) menos el costo/utilidad de los ítems devueltos
Y returnsCents acumula totalCents de las devoluciones y salesCount sigue siendo el número de ventas completadas
Y averageTicketCents es Math.round(grossSalesCents / salesCount) o 0 si no hay ventas
```

### CA-04 — Pagos, top productos y stock bajo

```gherkin
Dado un reporte con ventas en efectivo, tarjeta y otros métodos, y devoluciones parciales
Cuando se genera el reporte
Entonces payments contiene siempre CASH, CARD, TRANSFER, VOUCHER y CREDIT con count e importe netos
Y cashSalesCents coincide con el importe neto del método CASH
Y topProducts contiene hasta 10 productos agrupados por productId, ordenados por ingreso descendente, con cantidad/ingreso/utilidad netos solo si el producto ya existía en las ventas del rango
Y lowStockProducts lista productos activos con trackInventory y stock <= minStock ordenados por stock ascendente
```

### CA-05 — Rango invertido

```gherkin
Cuando se solicita un reporte con from posterior a to
Entonces se rechaza con INVALID_REPORT_RANGE antes de consultar ventas
```

### CA-06 — Actualización de configuración

```gherkin
Dado un administrador activo
Cuando actualiza la configuración con nombre, RFC en minúsculas, dirección, teléfono y pie de ticket
Entonces el RFC se guarda en mayúsculas, los campos vacíos opcionales quedan como cadena vacía
Y se persiste la configuración y se audita SETTINGS_UPDATE con businessName y rfc
Dado un supervisor o cajero
Cuando intenta actualizar la configuración
Entonces se rechaza con PERMISSION_DENIED
```

### CA-07 — Pie de ticket vacío y validación

```gherkin
Dada una configuración con pie "¡Gracias por su compra!"
Cuando un administrador guarda con ticketFooter vacío o solo espacios
Entonces se conserva el pie anterior
Cuando se guarda con nombre vacío o RFC inválido
Entonces Zod rechaza la solicitud sin modificar la configuración
```

### CA-08 — Crear respaldo v3 con recuperación y firma Ed25519

```gherkin
Dado un administrador activo y una contraseña de 8–200 caracteres confirmada
Cuando crea un respaldo
Entonces obtiene un archivo cajati-pos-YYYY-MM-DD-HH-MM-SS.json con mimeType application/json
Y su contenido es un sobre cifrado versión 3 (AES-256-GCM con DEK aleatoria de 32 bytes) con wraps independientes passphraseWrap y recoveryWrap (cada uno con PBKDF2-HMAC-SHA256 600000, sal de 16 bytes e IV de 12 bytes propios) del estado en demo o del snapshot SQLite en Tauri y web OPFS
Y obtiene un código de recuperación de 32 símbolos del alfabeto ABCDEFGHJKLMNPQRSTUVWXYZ23456789 en 8 grupos de 4 separados por guiones
Y obtiene una firma separada cajati-pos-YYYY-MM-DD-HH-MM-SS.json.sig versión 2 Ed25519 con publicKey, fingerprint, contentSha256, signature y signedAt, verificable sin contraseña
Y se audita BACKUP_CREATE con el nombre del archivo y de la firma, y nunca se guarda ni audita la contraseña ni el código de recuperación
Dado un supervisor o cajero
Cuando intenta crear un respaldo
Entonces se rechaza con PERMISSION_DENIED
```

### CA-09 — Restaurar respaldo

```gherkin
Dado un administrador activo y un respaldo v3 válido con su contraseña, o su código de recuperación, o un respaldo legacy v2/v1
Cuando restaura el respaldo
Entonces el estado completo se reemplaza por el del respaldo, con fechas revividas como Date
Y se devuelve un resumen con productos, clientes y ventas y se audita BACKUP_RESTORE con signatureVerified y usedRecoveryCode
Y los cambios posteriores al respaldo dejan de existir
Y un respaldo v3 se restaura con el código normalizado aunque se omitan guiones o se cambie a minúsculas, y si se envían contraseña y código se prioriza el código
```

### CA-10 — Respaldos inválidos y permisos

```gherkin
Cuando se intenta restaurar contenido que no es JSON, con formato/versión incorrectos, colecciones faltantes o entidades/importes/fechas inválidas
Entonces se rechaza con INVALID_BACKUP sin modificar el estado actual
Cuando se intenta restaurar un respaldo v3/v2 sin secreto, con contraseña incorrecta, con código de recuperación con formato inválido/incorrecto o con contenido alterado
Entonces se rechaza con BACKUP_PASSPHRASE_REQUIRED, INVALID_BACKUP_PASSPHRASE o INVALID_BACKUP_RECOVERY_CODE según el caso, sin modificar los datos
Cuando se intenta restaurar un snapshot SQLite con tamaño excedido, integridad fallida, tablas de la app faltantes o sin administrador activo
Entonces se rechaza con INVALID_BACKUP o BACKUP_NOT_AVAILABLE según el caso, sin reemplazar los datos
Cuando un no administrador intenta restaurar o el contenido excede el tamaño permitido
Entonces se rechaza con PERMISSION_DENIED o Zod antes de reemplazar datos
```

### CA-11 — Seguridad post-restauración en UI

```gherkin
Dado un administrador autenticado que restaura un respaldo donde su usuario ya no existe o está inactivo
Cuando la restauración termina
Entonces la UI recarga la configuración, limpia el formulario y cierra la sesión
Y limpia carrito y resumen de turno
Dado que el actor restaurado sigue activo
Cuando la restauración termina
Entonces la UI refresca su sesión sanitizada (sin pinHash) y recalcula su turno abierto
```

### CA-12 — Firma separada `.sig` Ed25519 (v2) y compatibilidad v1

```gherkin
Dado un respaldo v3 y su firma .sig v2 Ed25519 generados juntos
Cuando se restaura seleccionando ambos archivos con el código de recuperación o la contraseña correcta
Entonces la firma se verifica sin contraseña antes de descifrar y reemplazar
Y se audita BACKUP_RESTORE con signatureVerified = true
Cuando se altera el respaldo, la firma, la clave pública/fingerprint o el signedAt, se usa una firma de otro respaldo o una firma v1 sin contraseña
Entonces se rechaza con INVALID_BACKUP_SIGNATURE o BACKUP_PASSPHRASE_REQUIRED sin descifrar ni modificar datos
Cuando se restaura sin seleccionar firma
Entonces la restauración sigue permitida por retrocompatibilidad
Y un respaldo legacy v2 con firma HMAC-SHA256 v1 sigue siendo restaurable con su contraseña
```

### CA-13 — Guardado nativo y mensajes honestos

```gherkin
Dado un usuario que guarda un respaldo, una firma o un CSV en Tauri
Cuando confirma el diálogo nativo de guardado
Entonces el archivo se escribe en la ruta/URI elegida y la UI muestra éxito
Cuando cancela el diálogo o la escritura falla
Entonces la UI muestra un error o aviso honesto y nunca un mensaje de éxito
```

### CA-14 — Exportación CSV de reportes y cortes

```gherkin
Dado un reporte de ventas o un resumen de corte X/Z cargado
Cuando el usuario pulsa Exportar CSV o CSV y confirma el guardado
Entonces se genera un CSV RFC 4180 con montos en centavos enteros y fechas ISO, terminado en CRLF
Y el reporte incluye los encabezados desde, hasta, generado_en, ventas, ventas_brutas_centavos, ventas_netas_centavos, iva_centavos, ieps_centavos, descuentos_centavos, costo_centavos, utilidad_centavos, ticket_promedio_centavos, efectivo_centavos y devoluciones_centavos, seguido de los bloques metodo_pago,operaciones,monto_centavos y producto_id,producto,cantidad,ingresos_centavos,utilidad_centavos
Y el corte incluye los conceptos turno_id, usuario_id, estado, abierto_en, cerrado_en, fondo_inicial_centavos, ventas, ventas_brutas_centavos, ventas_efectivo_centavos, iva_centavos, ieps_centavos, descuentos_centavos, devoluciones_centavos, reembolsos_efectivo_centavos, retiros_centavos, depositos_centavos, gastos_centavos, efectivo_esperado_centavos, efectivo_declarado_centavos, diferencia_centavos y generado_en, más el bloque de métodos de pago
Cuando el usuario cancela el diálogo de guardado
Entonces la UI muestra "Guardado cancelado. El archivo CSV no se escribió." y no hay mensaje de éxito
Cuando el guardado funciona
Entonces la UI muestra "Reporte exportado: <archivo>.csv" o "Corte exportado: <archivo>.csv" según corresponda
Y la página de Reportes muestra las devoluciones del periodo cuando returnsCents es mayor que cero
```

### CA-15 — Código de recuperación v3

```gherkin
Dado un respaldo v3 recién creado
Cuando se muestra el código de recuperación en Ajustes
Entonces aparece una sola vez en role=status con aria-label "Código de recuperación generado", en 8 grupos de 4 símbolos separados por guiones, con botones Copiar código y Ocultar
Y no se guarda en localStorage, auditoría ni archivos
Cuando se restaura el respaldo con el código normalizado (sin guiones o en minúsculas) y sin contraseña
Entonces se descifra usando recoveryWrap y se audita BACKUP_RESTORE con usedRecoveryCode = true
Cuando se usa un código con formato inválido
Entonces se rechaza con INVALID_BACKUP_RECOVERY_CODE y no se modifica nada
```

### CA-16 — Recordatorio local de respaldo

```gherkin
Dado que el administrador configura el recordatorio en Diario, Semanal o Mensual
Cuando vence el intervalo desde el último respaldo guardado o no hay respaldo previo
Entonces Ajustes muestra el aviso "Es momento de crear un respaldo. Captura la contraseña abajo y pulsa “Descargar respaldo”; el recordatorio se reinicia al guardar el archivo."
Cuando el administrador guarda un respaldo nuevo
Entonces lastBackupAt se actualiza en localStorage y el aviso se reinicia
Cuando cancela el diálogo del respaldo
Entonces lastBackupAt no cambia y no se muestra el código de recuperación
Y el recordatorio no guarda contraseñas ni códigos y no crea archivos sin diálogo
```

### CA-17 — Cancelaciones parciales de guardado y firma

```gherkin
Dado que el administrador crea un respaldo
Cuando cancela el diálogo de guardado del respaldo
Entonces ve "Guardado cancelado. El respaldo no se escribió; inténtalo de nuevo." y no se limpia la contraseña ni aparece el código de recuperación
Cuando guarda el respaldo pero cancela el diálogo de la firma .sig
Entonces ve "El respaldo cifrado se guardó, pero la firma .sig no se guardó. Anota el código de recuperación y crea otro respaldo si quieres conservar la firma separada."
Y el código de recuperación queda visible y el respaldo guardado es restaurable sin firma
```

> La verificación en navegador y escritorio de estos flujos de UI queda registrada en el Completion
> Report de la tarea.

---

## 8. Errores

| Código | Causa |
| --- | --- |
| `INVALID_REPORT_RANGE` | `from` posterior a `to` |
| `PERMISSION_DENIED` | Actor sin rol `ADMIN`/`SUPERVISOR` en reportes o sin rol `ADMIN` en ajustes/respaldos |
| `USER_NOT_FOUND` / `USER_INACTIVE` | Actor inexistente o inactivo |
| `INVALID_BACKUP` | JSON inválido, formato/versión incorrectos, sobre cifrado mal formado, colecciones faltantes, entidades/importes/fechas inválidas, settings sin `businessName`, `nextFolio` inválido, archivo vacío o respaldo sin administrador activo; en Tauri y web OPFS también integridad, tamaño o esquema SQLite inválidos |
| `BACKUP_PASSPHRASE_REQUIRED` | Respaldo v3/v2 cifrado sin contraseña/código al restaurar, o firma legacy v1 sin contraseña |
| `INVALID_BACKUP_PASSPHRASE` | Contraseña incorrecta, alterada, fuera de 8–200 o contenido cifrado alterado en un respaldo v2/v3 (GCM/limpieza) |
| `INVALID_BACKUP_RECOVERY_CODE` | Código de recuperación con formato inválido, incorrecto o respaldo v3 alterado al usar `recoveryWrap` |
| `INVALID_BACKUP_SIGNATURE` | Firma `.sig` mal formada, de otro respaldo, con `fingerprint`/`contentSha256`/`signedAt`/firma alterados o HMAC v1 inválido |
| `BACKUP_SIGNATURE_REQUIRED` | Código reservado en `AppErrorCode`; actualmente no se emite porque la firma es opcional al restaurar |
| `BACKUP_CREATE_FAILED` | Fallo al generar o exportar el snapshot (nativo o SQLite Wasm OPFS) |
| `BACKUP_RESTORE_FAILED` | Fallo al reemplazar el estado o el archivo SQLite tras validar el sobre, o base ocupada por una transacción abierta |
| `BACKUP_NOT_AVAILABLE` | Navegador sin OPFS que cae a SQLite en memoria: respaldo persistente no disponible y controles deshabilitados |
| `SETTINGS_NOT_FOUND` | Definido en `AppErrorCode` pero no emitido actualmente: el repositorio de configuración siempre devuelve la configuración vigente |

Los errores de validación de RFC, nombre, longitudes, fechas de reporte, contraseña de respaldo o
tamaño del respaldo se rechazan con `ZodError` antes de escribir. Los mensajes de criptografía y
validación son estáticos y no exponen secretos, rutas ni detalles internos.

---

## 9. Persistencia

- Tablas existentes utilizadas por reportes: `sales`, `sale_items`, `sale_payments`, `products`,
  `sale_returns`, `sale_return_items` y `sale_return_payments` (los repositorios Drizzle
  reconstruyen las ventas con sus líneas/pagos y las devoluciones con sus ítems/pagos). La
  migración v2 (`0001_deep_scarecrow.sql`) agrega las tablas de devoluciones y
  `sales.cancelled_in_shift_id`; `sale_items.unit` persiste la unidad de cada línea.
- Configuración: tabla **`app_settings`** (una fila con datos del negocio), accesible vía
  `SettingsRepository.get()/save()`. No se requiere migración nueva por configuración. Total de
  tablas de la app: **16** (`app_settings`, `audit_logs`, `cash_movements`, `cash_shifts`,
  `categories`, `customer_payments`, `customers`, `inventory_movements`, `products`, `sale_items`,
  `sale_payments`, `sale_return_items`, `sale_return_payments`, `sale_returns`, `sales`, `users`).
- Respaldo demo (`InMemoryBackupService`): serializa el estado en memoria (`InMemoryState`) como
  JSON, lo cifra con AES-256-GCM usando una DEK aleatoria de 32 bytes envuelta por separado con
  contraseña y código de recuperación (PBKDF2-HMAC-SHA256 600 000 iteraciones, sales de 16 bytes,
  IV de 12 bytes, AAD de payload y wraps v3), y arma el sobre `cajati-pos-backup` v3; genera la
  firma `.sig` Ed25519 v2. No lee ni escribe `cajati.sqlite`, no usa el sistema de archivos nativo
  y no ejecuta `PRAGMA integrity_check`. La restauración acepta v3 (código de recuperación o
  contraseña), v2 legacy (contraseña) y v1 legacy sin cifrar, valida el estado completo con
  `inMemoryStateSchema` (Zod por entidad, importes enteros y fechas `Date` válidas, con campos de
  cancelación/devoluciones opcionales para retrocompatibilidad) y exige un `ADMIN` activo antes de
  reemplazar. La criptografía compartida vive en
  `src/infrastructure/backup/backup-crypto.ts`, la firma `.sig` en
  `src/infrastructure/backup/backup-signature.ts` y el parseo de sobres SQLite en
  `src/infrastructure/backup/sqlite-backup-envelope.ts`. En Tauri el guardado/lectura del archivo
  final usa los plugins `dialog`/`fs` con permisos mínimos; en navegador, descarga/input de
  archivo.
- Recordatorio de respaldo: solo UI; `localStorage['cajati-pos.backup-reminder.v1']` guarda
  `{ frequency, lastBackupAt }`, sin secretos ni datos del negocio.
- Auditoría: `audit_logs` es solo inserción; `BACKUP_CREATE` y `BACKUP_RESTORE` se agregan al
  estado vigente (tras una restauración, la auditoría previa del respaldo reemplaza a la actual y
  luego se añade el evento de restauración con `signatureVerified` y `usedRecoveryCode`).
- En SQLite/Tauri el respaldo nativo está implementado en `src-tauri/src/db.rs` y expuesto por
  `TauriBackupService`. `create_database_backup` ejecuta `VACUUM INTO` sobre un archivo temporal
  (incluye páginas confirmadas aún en WAL), verifica `PRAGMA integrity_check` y devuelve un sobre
  JSON/base64 `cajati-pos-sqlite-backup` v1 que `TauriBackupService` cifra en TypeScript como
  sobre v3. Al restaurar, TypeScript verifica la firma si existe, descifra el sobre v3 (contraseña
  o código de recuperación), v2 legacy (contraseña) o acepta v1 legacy, valida el contrato y
  re-envuelve el snapshot como v1 para llamar a `restore_database_backup`, que valida el sobre y su
  tamaño (máximo 20M caracteres / 64 MiB decodificados), escribe un archivo temporal, verifica
  integridad (revalidando el `PRAGMA integrity_check`), las **16 tablas** y al menos un `ADMIN`
  activo, rechaza la restauración si hay una sesión transaccional abierta, cierra el pool, limpia
  `-wal`/`-shm`, aparta el archivo previo (`.cajati-pre-restore.sqlite`), coloca el snapshot, reabre
  y migra, y revierte el intercambio si la apertura falla. Los comandos devuelven solo códigos
  estáticos; `TauriBackupService` los traduce a `AppError` sin exponer rutas ni stack, e incluye
  `BACKUP_RESTORE_BUSY` → `BACKUP_RESTORE_FAILED` con guía accionable.
- En web OPFS (`WebBackupService` + worker SQLite Wasm): `export` usa `sqlite3_js_db_export` en el
  worker y cifra en TypeScript el snapshot en el sobre `cajati-pos-sqlite-backup` v3; `import`
  verifica la firma si existe, descifra v3 (contraseña o código de recuperación), v2 legacy o
  acepta v1 legacy en TS y valida en una conexión `:memory:` aislada con `sqlite3_deserialize` en
  modo solo lectura, `PRAGMA integrity_check`, las 16 tablas y un `ADMIN` activo, exporta los bytes
  previos, cierra la conexión activa, reemplaza el archivo OPFS con `OpfsDb.importDb`/
  `OpfsWlDb.importDb`, reabre y reaplica migraciones; si falla restaura los bytes previos. Las
  peticiones del worker se serializan en una cola para no intercalarse con transacciones en curso.
- Las escrituras SQLite/Drizzle usan la sesión transaccional nativa de
  `specs/001-pos-checkout.md` sobre el pool Rust único (sin `tauri-plugin-sql`) y un `Clock`
  inyectado (`SystemClock` en el composition root; los repositorios Drizzle no llaman a
  `new Date()` directamente), verificado con `cargo test --lib` (14 pruebas, incluida la migración
  v2 con 2 migraciones aplicadas y 16 tablas).
- Actualización 2026-12-16: la UI usa persistencia SQLite Wasm/OPFS en navegador y SQLite nativo
  en Tauri mediante `bootstrapApp()`. En Tauri el composition root inyecta `TauriBackupService`
  (`backupAvailable = true`); en `?demo=1` o `forceMemory` inyecta `InMemoryBackupService`; en
  web OPFS persistente inyecta `WebBackupService` (`backupAvailable = true`); si el navegador cae
  a SQLite en memoria sin OPFS inyecta `UnavailableBackupService` (`backupAvailable = false`),
  que responde `BACKUP_NOT_AVAILABLE` y deshabilita ambos controles con un aviso. `?demo=1` pierde
  cambios al recargar.

---

## 10. Pruebas

- `src/core/use-cases/reports/reports.test.ts` (5 pruebas):
  - Agregación de ventas, IVA, IEPS, descuentos, costo, utilidad, ticket promedio, pagos por
    método (incluidos métodos en cero), top productos y stock bajo.
  - Inclusión de todas las ventas del rango, orden del top por ingreso y ticket promedio con
    redondeo.
  - Neteo de devoluciones parciales en ventas brutas, netas, impuestos, descuentos, costos,
    utilidad, pagos, efectivo y top productos, sin crear filas nuevas para productos devueltos
    ausentes en ventas del rango y conservando `salesCount`.
  - Autorización `ADMIN`/`SUPERVISOR`, rechazo a cajero y usuario inactivo.
  - Rechazo de rango invertido con `INVALID_REPORT_RANGE`.
- `src/core/use-cases/settings/settings-backup.test.ts` (15 pruebas):
  - Configuración: solo administrador actualiza y audita `SETTINGS_UPDATE` (RFC normalizado);
    pie de ticket vacío conserva el anterior; RFC/nombre inválidos rechazados sin escribir.
  - Respaldos: solo administrador crea, nombre/formato/versión v3 esperados con
    `passphraseWrap`/`recoveryWrap`, sobre cifrado sin texto plano y auditoría `BACKUP_CREATE` sin
    contraseña ni código; contraseñas ausentes/cortas rechazadas; restauración v3 con contraseña
    reviviendo fechas y auditando `BACKUP_RESTORE`; restauración con código de recuperación sin
    contraseña y rechazo de códigos inválidos; restauración de sobre legacy v2 con contraseña y
    firma HMAC v1; restauración de v1 sin cifrar (incluidas ventas previas sin metadatos de
    cancelación); respaldos inválidos (incompletos, sin administrador activo, con
    entidades/fechas/importes/roles inválidos o colecciones mal formadas) no modifican el estado;
    permisos, tamaño y contraseña (Zod) se validan antes de reemplazar.
  - Firma `.sig`: creación v2 Ed25519 (`publicKey`, `fingerprint`, `contentSha256`, `signature`),
    restauración con firma verificada (`signatureVerified: true`, sin contraseña),
    rechazo de firma/respaldo/`signedAt` alterados, firma de otro respaldo o firma v1 sin
    contraseña con `INVALID_BACKUP_SIGNATURE`/`BACKUP_PASSPHRASE_REQUIRED` sin modificar el estado,
    y restauración sin firma permitida.
- `src/infrastructure/backup/tauri-backup-service.test.ts` (8 pruebas): creación cifrada v3 con
  wraps de contraseña/recuperación y firma Ed25519; restauración v3 descifrando antes de invocar
  la restauración nativa con sobre v1; restauración con código de recuperación sin contraseña;
  rechazo de contraseña incorrecta/ausente sin invocar el comando nativo; restauración legacy v1
  sin cambios; códigos nativos de validación traducidos a `INVALID_BACKUP`; base ocupada como
  `BACKUP_RESTORE_FAILED` con guía accionable; ocultamiento de errores crudos de sistema de
  archivos en `BACKUP_CREATE_FAILED`/`BACKUP_RESTORE_FAILED`.
- `src/infrastructure/backup/web-backup-service.test.ts` (10 pruebas): sobre
  `cajati-pos-sqlite-backup` v3 con wraps sin exponer bytes; sales/IVs/DEKs/códigos frescos por
  respaldo; descifrado y restauración de bytes originales; restauración con código de
  recuperación y verificación de firma sin contraseña; restauración legacy v1; rechazo de
  contraseña ausente/incorrecta o archivo alterado antes de importar; rechazo de sobres mal
  formados, versiones no soportadas o metadatos degradados; contraseñas débiles rechazadas antes
  de exportar; fallos de exportación mapeados a error seguro; errores de validación/disponibilidad
  del worker mapeados a códigos estables.
- `src/infrastructure/database/web/web-backup-validation.test.ts` (6 pruebas) y
  `src/infrastructure/database/web/web-sqlite.test.ts` (8 pruebas): validación de snapshots
  SQLite Wasm real (integridad, 16 tablas faltantes/ajenas, admin inactivo/ausente, tamaño),
  round-trip base64, y RPC `exportDatabase`/`importDatabase` del cliente del worker.
- `src/ui/store/pos-store.test.ts` (4 pruebas): descuento manual por línea y descuento global con
  clamp al bruto disponible. `src/ui/store/session-store.test.ts` (5 pruebas) y
  `src/core/domain/returns.test.ts` (8 pruebas) cubren sesión sanitizada y prorrateo de
  devoluciones consumido por reportes/cortes.
- Smoke E2E web OPFS automatizado (`npm run test:e2e`, `scripts/e2e-smoke.mjs`): cubre respaldo v3
  cifrado con `passphraseWrap`/`recoveryWrap` (PBKDF2 600k, salts distintos), `.sig` v2 Ed25519,
  panel de código de recuperación con formato de 8 grupos, ausencia de secretos en respaldo/firma,
  rechazo de respaldo alterado, contraseña ausente/incorrecta, código de recuperación incorrecto y
  firma alterada sin modificar datos, restauración exitosa con código normalizado y `.sig`
  verificada que revierte un cambio posterior, y persistencia del estado/turno tras recargar.
  **No** cubre devoluciones parciales, reactivaciones, login por contraseña, comprobante de abono
  ni exportación CSV.
- Smoke Tauri de escritorio (`scripts/tauri-smoke.mjs`): flujo POS, venta con descuentos/PIN,
  cancelación con PIN y persistencia tras reiniciar el proceso sobre SQLite nativo; re-ejecutado y
  en verde el 2026-12-19 sobre el build actual; no automatiza diálogos nativos de archivo.
  Revalidación nativa de escritorio del respaldo v3/Ed25519 (2026-12-19, 73 aserciones): sobre
  v3 AES-256-GCM/PBKDF2 600k, `.sig` v2 Ed25519, código de recuperación, rechazos sin modificar el
  estado, restauración con código normalizado + `.sig` y con contraseña, 16 tablas de app +
  `_sqlx_migrations`, `integrity_check = ok`, `foreign_key_check` sin violaciones y auditoría sin
  secretos. La validación Android SAF documentada (2026-12-17) se hizo sobre el **build v2/HMAC
  previo**; repetirla con el build v3/Ed25519 no está automatizada y queda como verificación manual
  opcional. CI (`.github/workflows/ci.yml`) es opcional y no bloqueante; su ejecución en GitHub
  Actions se da por cerrada.
- Suite completa (actualización 2026-12-19): **214 pruebas en verde en 23 archivos** (`npm test`),
  14 pruebas Rust (`cargo test --lib`), `npx tsc --noEmit`, `npm run build`, smoke Tauri de
  escritorio y revalidación nativa de escritorio v3/Ed25519. Las pruebas Rust
  cubren migración idempotente (2 migraciones), pragmas WAL/foreign_keys, binding parametrizado,
  transacciones interactivas/lote con rollback y persistencia, barrido de sesiones abandonadas,
  respaldo/restauración round-trip con escrituras WAL, rechazo de sobres inválidos o corruptos,
  esquema ajeno, ausencia de administrador activo y restauración bloqueada por transacción
  abierta.

---

## 11. Riesgos

1. **Respaldo v3 con recuperación y firma Ed25519 (actualizado 2026-12-18).** En Tauri se toma un
   snapshot `VACUUM INTO` verificado con `PRAGMA integrity_check`; en web OPFS se exporta la base
   SQLite Wasm con `sqlite3_js_db_export` y se restaura con validación previa en conexión aislada
   y rollback; ambos comparten el sobre JSON/base64 `cajati-pos-sqlite-backup` v3 cifrado
   (AES-256-GCM con DEK aleatoria envuelta por contraseña y código de recuperación mediante
   PBKDF2-HMAC-SHA256 600 000 iteraciones, límite de 20M caracteres / 64 MiB decodificados) y
   aceptan al restaurar sobres legacy v2 con contraseña y v1 sin cifrar. En `?demo=1` se cifra el
   sobre JSON `cajati-pos-backup` v3 del estado en memoria. El guardado y la lectura usan el
   diálogo nativo de Tauri (`plugin-dialog` + `plugin-fs`) con permisos mínimos, con fallback web
   de descarga/input de archivo. La firma `.sig` actual es Ed25519 v2 verificable con clave pública
   sin contraseña; la firma `.sig` HMAC-SHA256 v1 queda como legacy restaurable con contraseña. El
   código de recuperación se muestra una sola vez, no se persiste y depende del usuario; el
   recordatorio local de respaldo no ejecuta respaldos automáticos ni guarda secretos. No hay
   restauración selectiva. Si el navegador cae a memoria sin OPFS, `UnavailableBackupService`
   responde `BACKUP_NOT_AVAILABLE` y deshabilita los controles.
2. **Contraseña, código de recuperación y firma (actualizado 2026-12-18).** El sobre cifrado no
   expone en texto plano hashes PBKDF2 de PIN/contraseña, datos fiscales/contacto de clientes ni
   auditoría. La contraseña no se guarda ni se audita, y si se pierde puede usarse el código de
   recuperación; si se pierden ambos secretos, el respaldo no se puede restaurar. PBKDF2-HMAC-SHA256
   con 600 000 iteraciones (WebCrypto) y AES-256-GCM con DEK aleatoria protegen contra fuerza bruta
   offline razonable, pero no impiden ataques si la contraseña es débil (mínimo 8 caracteres) o si
   el código de recuperación se filtra. La firma Ed25519 v2 usa una clave efímera por respaldo y
   verifica integridad/autenticidad del archivo y su `.sig` sin contraseña; no acredita identidad
   del emisor (no hay PKI ni clave de dispositivo persistente), por lo que un atacante que
   reemplace respaldo y `.sig` juntos por otro par consistente no es detectado. El AAD v3 liga
   formato/contexto/fecha/parámetros del payload y de cada wrap, de modo que alterar metadatos o
   mezclar wraps entre archivos invalida la autenticación GCM. Los respaldos legacy v1 sin cifrar
   siguen siendo legibles y restaurables, por lo que deben tratarse como sensibles.
3. **Validación de respaldo reforzada.** En demo `inMemoryStateSchema` (Zod) valida entidad por
   entidad, importes enteros, fechas `Date` válidas, enums y al menos un administrador activo. En
   Tauri y web OPFS se valida tamaño, `PRAGMA integrity_check`, las 16 tablas requeridas y un
   `ADMIN` activo antes de reemplazar, y Tauri revalida el snapshot re-envuelto como v1 tras
   descifrar en TS; el rollback web restaura los bytes previos si falla el intercambio. Como
   límite residual, en SQLite no se hace una validación semántica de cada fila más allá de la
   integridad, el esquema esperado y el administrador activo; la sanitización de datos queda fuera
   del alcance de este MVP.
4. **Sesión de UI tras restaurar (actualizado 2026-12-18).** Tras la restauración la UI recarga
   configuración, limpia formulario, carrito y resumen, relee el actor restaurado y, si sigue
   activo, guarda su `SessionUser` sanitizado y recalcula su turno abierto; si no existe o está
   inactivo cierra sesión. Queda como riesgo residual que no hay notificación push ni revocación
   inmediata ante cambios hechos por otro usuario/dispositivo: el siguiente caso de uso rechaza
   con `USER_INACTIVE`/`PERMISSION_DENIED`; la revalidación de UI es periódica (60 s/foco) y el
   auto-lock por inactividad es de 15 minutos (ver `specs/005-users-pin-roles.md`).
5. **Persistencia y verificación por modo.** Con `?demo=1` (o fallback `:memory:` sin OPFS) la UI
   reinicia datos (ventas, respaldos, configuración, sesión) al recargar. La app web persistente
   usa SQLite Wasm/OPFS y Tauri SQLite nativo. Verificado 2026-12-19: `cargo test --lib` (14
   pruebas, migración v2/16 tablas), build Tauri, smoke Tauri de escritorio, suite web/unit/E2E y
   revalidación nativa de escritorio del respaldo v3/Ed25519 (73 aserciones) sobre el build actual.
   El smoke E2E web cubre respaldo v3/Ed25519/recuperación. La repetición manual de la validación
   SAF Android con la APK debug v3/Ed25519 no está automatizada y queda como verificación manual
   opcional; la validación Android documentada (2026-12-17, manual, fuera de CI) corresponde al
   build v2/HMAC previo. La APK universal debug v3/Ed25519 actual se compiló correctamente el
   2026-12-19 (4 ABIs); no se instaló ni validó en emulador. CI (`.github/workflows/ci.yml`) es opcional y no bloqueante, con su
   ejecución en GitHub Actions dada por cerrada. La firma de código con CA, las certificaciones y
   el empaquetado/firma de distribución (instaladores MSI/NSIS firmados, APK/AAB Android de release
   firmados y tiendas) no son pendientes del proyecto: los MSI/NSIS locales se generan sin firma y
   esa parte es responsabilidad de quien use o distribuya el proyecto.
6. **Reportes y CSV (actualizado 2026-12-18).** No hay exportación en PDF/Excel, impresión,
   comparativas ni filtros por cajero o método. El reporte excluye ventas `CANCELLED` y netea
   devoluciones parciales del periodo (`saleReturns.listBetween(from, to)`); una devolución de un
   producto que no tenga ventas completadas en el rango no crea fila en `topProducts` y podría
   dejar `quantity`/ingresos/utilidad negativos en un producto existente si se devolvió más de lo
   vendido en el rango. La utilidad es estimada con el costo histórico de la línea y el redondeo
   por línea; el stock bajo usa `<=` y depende de que los productos estén activos y con
   `trackInventory`. El CSV es RFC 4180 básico con fechas ISO y montos en centavos; no incluye
   desglose separado de cancelaciones.
7. **Configuración acotada.** No se pueden borrar el pie de ticket ni editar impuestos, moneda o
   impresoras; `SETTINGS_NOT_FOUND` no se utiliza; el RFC solo se valida por formato y no se
   integra aún con CFDI 4.0.
8. **Zona horaria del reporte.** Los presets y rangos personalizados se calculan en la zona
   horaria local del navegador y se envían como `Date`; no hay selector de zona horaria ni
   normalización a UTC del negocio. El nombre de archivo CSV del reporte usa la fecha local de
   `report.to` (`toDateInput`) y el del corte usa la fecha UTC de cierre/generación.
