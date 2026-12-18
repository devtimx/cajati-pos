# 006 — Reportes, configuración del negocio y respaldos

- **Estado:** Implementado (MVP v0.2), pendiente de aprobación formal.
- **Revisión:** 2026-12-15 — nota de atomicidad SQLite actualizada a la sesión transaccional nativa (autorizada por el propietario del proyecto).
- **Revisión:** 2026-12-16 — nota de estado: persistencia SQLite Wasm/OPFS en navegador, SQLite nativo en Tauri, primer administrador y respaldo no disponible en modos persistentes; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de verificación: puente Rust compilado y probado (14 pruebas), ejecutable y migración 1 verificados; respaldo/restauración nativa Tauri implementados con validación de integridad, esquema y administrador activo; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de cierre de riesgos: respaldo SQLite verificado también en web OPFS (`WebBackupService` + worker), respaldo demo validado entidad por entidad con Zod, sesión de UI sanitizada y refrescada tras restaurar (incluido turno activo); suite 148 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de smoke real: en navegador Chromium con SQLite Wasm y OPFS se descargó un respaldo v1 íntegro (13 tablas, `ADMIN` activo), se alteró stock/precio y se creó la venta #000002, y al restaurar se revirtió a stock 23, precio $18.00 y venta #1 con cabecera POS `1 / $18.00 / $18.00` y sesión activa; un respaldo con SQLite corrupto se rechazó con mensaje seguro sin modificar datos; smoke manual no automatizado en CI; suite 148 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de revisión autorizada: respaldo cifrado v2 (AES-256-GCM + PBKDF2-HMAC-SHA256 con contraseña de 8–200 caracteres) en Tauri, web OPFS y demo, con lectura de sobres legacy v1 sin cifrar; smoke E2E web OPFS automatizado (`npm run test:e2e`) que cubre descarga cifrada, rechazo de contraseña ausente/incorrecta o archivo alterado, restauración y persistencia; suite 158 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-17 — nota de validación: respaldo cifrado v2, rechazos de restauración (alterado/contraseña ausente/incorrecta), restauración, recarga y reinicio del proceso validados en la app Tauri de escritorio vía WebView2 CDP; guardado/lectura nativo SAF de respaldo, `.sig` y CSV validado en emulador Android API 37, incluida cancelación de diálogos y restauración con firma (manual, no CI); suite 180 pruebas/21 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-17 — nota de revisión autorizada: firma separada `.sig` v1 (JSON `cajati-pos-backup-signature`, HMAC-SHA256 sobre `contexto|signedAt|contenido` con clave derivada de la contraseña por PBKDF2-HMAC-SHA256 y sal propia; es autenticación simétrica, no una firma de clave pública/privada) generada junto con el respaldo y verificada opcionalmente antes de descifrar/reemplazar; guardado/lectura mediante diálogo nativo de Tauri (`plugin-dialog` + `plugin-fs`) con fallback web y mensajes honestos al cancelar/fallar; instaladores MSI/NSIS, smoke Tauri y CI; suite 180 pruebas/21 archivos y 14 Rust; criterios de aceptación sin cambios, se agregan CA-12 y CA-13.
- **Módulo:** `reports` / `settings` / `backup` (Reportes y Respaldos; Configuración del Negocio).
- **Fuente:** `cajati-pos-sdd-spec.md` §3, Módulo 6 (RF-06.1, RF-06.2).
- **Depende de:** Módulo 1 (ventas, pagos y líneas), Módulo 2 (productos, costos y stock bajo),
  Módulo 3 (turnos y movimientos), Módulo 4 (clientes), Módulo 5 (autorización por rol y
  auditoría).
- **Implementación:**
  - Dominio: `src/core/domain/reporting.ts`, `src/core/domain/entities.ts`,
    `src/core/domain/errors.ts`.
  - Validadores: `src/core/validators/reports.ts`, `src/core/validators/settings.ts`.
  - Casos de uso: `src/core/use-cases/reports/get-sales-report.ts`,
    `src/core/use-cases/settings/update-business-settings.ts`,
    `src/core/use-cases/backup/create-backup.ts`, `restore-backup.ts`.
  - Puertos y adaptadores: `src/core/ports/backup.ts`,
    `src/infrastructure/backup/sqlite-backup-envelope.ts`,
    `src/infrastructure/backup/backup-crypto.ts`,
    `src/infrastructure/backup/backup-signature.ts`,
    `src/infrastructure/backup/in-memory-state-schema.ts`,
    `src/infrastructure/backup/in-memory-backup-service.ts`,
    `src/infrastructure/backup/web-backup-service.ts`,
    `src/infrastructure/backup/tauri-backup-service.ts`,
    `src/infrastructure/backup/unavailable-backup-service.ts`,
    `src/infrastructure/database/web/web-backup-validation.ts`,
    `src-tauri/src/db.rs` (comandos `create_database_backup`/`restore_database_backup`),
    `src/infrastructure/repositories/in-memory/*`, `src/infrastructure/repositories/drizzle/*`.
  - UI: `src/ui/modules/reports/ReportsPage.tsx`,
    `src/ui/modules/settings/SettingsPage.tsx`, `src/ui/store/settings-store.ts`,
    `src/ui/lib/download.ts`, `src/ui/components/Sidebar.tsx`, `src/ui/App.tsx`,
    `src/ui/composition-root.ts`; en Tauri, `src-tauri/src/lib.rs` (registro de
    `tauri-plugin-dialog`/`tauri-plugin-fs`), `src-tauri/capabilities/default.json` (permisos
    mínimos) y `src-tauri/tauri.conf.json` (metadatos de bundle).

---

## 1. Objetivo

Dar visibilidad operativa al negocio con un reporte agregado de ventas, utilidad estimada, pagos,
productos más vendidos y alertas de stock bajo; permitir editar los datos fiscales/contacto que
alimentarán tickets y futuras facturas; y ofrecer respaldo/restauración local del estado para
proteger la información.

## 2. Alcance

### Incluido

- **Reporte de ventas (`GetSalesReport`) para `ADMIN` y `SUPERVISOR`:**
  - Filtro por rango de fechas inclusivo (`from <= to`); rango invertido rechazado con
    `INVALID_REPORT_RANGE`.
  - Solo ventas `COMPLETED`.
  - Métricas: número de ventas, ventas brutas, ventas netas, IVA, IEPS, descuentos, costo,
    utilidad estimada, ticket promedio y efectivo vendido.
  - Desglose por método de pago siempre con los 5 métodos (`CASH`, `CARD`, `TRANSFER`, `VOUCHER`,
    `CREDIT`), con conteo de pagos e importe.
  - Top 10 productos por ingreso, acumulando cantidad, ingreso y utilidad por `productId`.
  - Productos con stock bajo (`active && trackInventory && stock <= minStock`) ordenados por stock
    ascendente.
- **Página Reportes** solo para `ADMIN`/`SUPERVISOR`: presets Hoy, Ayer, 7 días, Este mes; rango
  personalizado con fechas; tarjetas de métricas, barras por método de pago, lista de top
  productos, lista de stock bajo y fecha de generación; fallback "Acceso restringido" para
  cajeros.
- **Configuración del negocio (`UpdateBusinessSettings`) solo para `ADMIN`:**
  nombre del negocio obligatorio, RFC opcional validado/normalizado a mayúsculas, dirección,
  teléfono y pie de ticket; conserva el pie previo si se envía vacío; audita `SETTINGS_UPDATE`.
- **Página Ajustes solo para `ADMIN`:** formulario de datos del negocio y sección de respaldos;
  fallback "Acceso restringido" para otros roles.
- **Respaldo (`CreateBackup`, `RestoreBackup`) solo para `ADMIN`:**
  - Descarga de un archivo JSON cifrado y su firma separada `.sig`; en demo contiene el sobre
    `cajati-pos-backup` versión 2 con el estado completo en memoria cifrado y validado por Zod antes
    de cifrar; nombre `cajati-pos-YYYY-MM-DD-HH-MM-SS.json` y `.json.sig`; auditoría
    `BACKUP_CREATE` sin contraseña (incluye `fileName`, `signatureFileName` y `sizeBytes`).
  - La firma `.sig` es un JSON `cajati-pos-backup-signature` v1 con algoritmo `HMAC-SHA256`, KDF
    PBKDF2-HMAC-SHA256 (600 000 iteraciones), sal aleatoria de 16 bytes, `contentSha256`,
    `signedAt` y `signature` (32 bytes base64). La clave HMAC se deriva de la contraseña con sal
    propia y el HMAC cubre `${BACKUP_SIGNATURE_CONTEXT}|${signedAt}|${content}`. Es una firma
    simétrica derivada de la contraseña: **no** es una firma de clave pública/privada ni permite
    verificar sin la contraseña.
  - Restauración desde archivo `.json` o contenido (con `.sig` opcional): valida actor antes de
    reemplazar; si se envía firma, la verifica antes de parsear/descifrar/reemplazar; parsea el
    sobre v2 (o el legacy v1 sin cifrar), descifra si aplica, valida sobre/colecciones, entidades,
    fechas y al menos un administrador activo, revive fechas, reemplaza el estado, devuelve resumen
    y audita `BACKUP_RESTORE` (con `signatureVerified`). Los respaldos sin `.sig` siguen siendo
    restaurables.
  - Guardado/lectura con `saveTextFile`/`pickTextFile` (`src/ui/lib/download.ts`): en Tauri usa
    `@tauri-apps/plugin-dialog` (`save`/`open`) y `@tauri-apps/plugin-fs`
    (`writeTextFile`/`readTextFile`) con permisos `dialog:allow-save`, `dialog:allow-open`,
    `fs:allow-write-text-file` y `fs:allow-read-text-file`; en navegador usa descarga por anchor e
    `input[type=file]`. El resultado distingue `saved` de `cancelled`; una cancelación o error de
    escritura nunca muestra mensaje de éxito (si se guarda el respaldo pero se cancela la firma, se
    muestra un aviso específico).
  - En Tauri (`TauriBackupService`): respaldo nativo de `cajati.sqlite` con snapshot `VACUUM
    INTO` y `PRAGMA integrity_check`; TypeScript cifra el snapshot en el sobre
    `cajati-pos-sqlite-backup` v2 (AES-256-GCM + PBKDF2-HMAC-SHA256). La restauración descifra v2
    (o acepta v1), re-envuelve como v1 para Rust, que revalida formato/tamaño, integridad, 13
    tablas y administrador activo, y rechaza si hay una transacción interactiva abierta antes de
    reemplazar el archivo de forma atómica.
  - En web OPFS (`WebBackupService`): exportación `sqlite3_js_db_export` en el worker y cifrado en
    TypeScript con el mismo sobre v2; restauración descifrando en TS y validando en una conexión
    aislada (`sqlite3_deserialize` solo lectura, `PRAGMA integrity_check`, 13 tablas y `ADMIN`
    activo) antes de reemplazar el archivo OPFS, con rollback a los bytes previos si falla.
  - Post-restauración en UI: recarga la configuración, limpia el formulario y el carrito/resumen
    de turno, y relee el actor restaurado; si no existe o está inactivo cierra sesión; si sigue
    activo actualiza `SessionUser` (sanitizado) y recalcula su turno abierto.

### Fuera de alcance

- Firma digital asimétrica de clave pública/privada, recuperación de contraseña, respaldos
  programados y restauración selectiva. Ya existe guardado/lectura mediante diálogo nativo de
  Tauri (escritorio y Android SAF) y una firma separada `.sig` HMAC-SHA256 derivada de la
  contraseña; los respaldos legacy v1 sin cifrar siguen siendo restaurables.
- Exportación/impresión de reportes (CSV, PDF, Excel) o envío por correo/WhatsApp.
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
| Administrador (`ADMIN`) | Ver reportes, editar configuración del negocio, crear y restaurar respaldos. |
| Supervisor (`SUPERVISOR`) | Ver reportes de ventas; no edita configuración ni administra respaldos. |
| Cajero (`CASHIER`) | Sin acceso a reportes, configuración ni respaldos; las páginas muestran Acceso restringido y los casos de uso rechazan. |
| Sistema | Agrega ventas del rango, calcula métricas con aritmética entera, valida respaldos y audita cambios/operaciones. |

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
  grossSalesCents: number;
  netSalesCents: number;
  taxIvaCents: number;
  taxIepsCents: number;
  discountCents: number;
  costCents: number;
  profitCents: number;
  averageTicketCents: number;
  cashSalesCents: number;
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
  fileName: string; // "<backup>.sig"
  mimeType: string; // 'application/json'
  content: string;  // JSON cajati-pos-backup-signature v1
}

export interface BackupFile {
  fileName: string;
  mimeType: string; // 'application/json'
  content: string;  // JSON del sobre
  signature: BackupSignatureFile;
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

export const createBackupSchema = z.object({
  actorUserId: z.string().trim().min(1).max(64),
  passphrase: z.string().min(8).max(200),
});

export const restoreBackupSchema = z.object({
  actorUserId: z.string().trim().min(1).max(64),
  fileName: z.string().trim().min(1).max(200),
  content: z.string().min(2).max(20_000_000),
  // Opcional para aceptar respaldos legacy v1; un v2 sin contraseña falla con
  // BACKUP_PASSPHRASE_REQUIRED.
  passphrase: z.string().max(200).optional(),
  signatureContent: z.string().min(2).max(8_192).optional(),
});
```

### 4.2.1 Firma separada `.sig` v1

```json
{
  "format": "cajati-pos-backup-signature",
  "version": 1,
  "algorithm": "HMAC-SHA256",
  "kdf": "PBKDF2-HMAC-SHA256",
  "iterations": 600000,
  "salt": "<base64 de 16 bytes>",
  "contentSha256": "<base64 de 32 bytes>",
  "signature": "<base64 de 32 bytes>",
  "signedAt": "2026-12-17T12:00:00.000Z"
}
```

La firma se calcula como `HMAC-SHA256(clave, "${contexto}|${signedAt}|${content}")` con
`contexto = "cajati-pos-backup-signature-v1"`; la clave se deriva de la contraseña con
PBKDF2-HMAC-SHA256 (600 000 iteraciones) y la sal del `.sig`. La verificación compara primero
`contentSha256` y luego el HMAC en tiempo constante; cualquier alteración del respaldo, de la
firma o del `signedAt` falla con `INVALID_BACKUP_SIGNATURE` antes de descifrar o tocar datos.

### 4.3 Sobres de respaldo (v2 cifrado y v1 legacy)

```json
{
  "format": "cajati-pos-backup",
  "version": 2,
  "exportedAt": "2026-12-15T12:00:00.000Z",
  "encrypted": {
    "cipher": "AES-256-GCM",
    "kdf": "PBKDF2-HMAC-SHA256",
    "iterations": 600000,
    "salt": "<base64 de 16 bytes>",
    "iv": "<base64 de 12 bytes>",
    "ciphertext": "<base64 del estado JSON cifrado>"
  }
}
```

En demo, el texto plano cifrado es el `state` completo (usuarios, categorías, productos, clientes,
abonos, turnos, ventas, movimientos, auditoría, configuración y `nextFolio`) serializado como JSON.
En Tauri y en web OPFS el formato es `cajati-pos-sqlite-backup` v2 y el texto plano cifrado son
los bytes del archivo SQLite; el límite es de 20 000 000 caracteres / 64 MiB decodificados y el
ciphertext se acota antes de decodificar. `summary` del resultado de restauración:
`${products.length} productos, ${customers.length} clientes, ${sales.length} ventas.`

Los sobres legacy v1 sin cifrar (`cajati-pos-backup` con `state`, y `cajati-pos-sqlite-backup` con
`encoding: "base64"` y `database`) siguen siendo restaurables. El sobre se parsea y valida en
`sqlite-backup-envelope.ts`/`in-memory-backup-service.ts` antes de llegar a SQLite o al estado.

---

## 5. Reglas de negocio

### 5.1 Reporte de ventas

- `GetSalesReport` valida con Zod, comprueba `from <= to` (`INVALID_REPORT_RANGE`) antes de abrir
  la unidad de trabajo y luego exige actor activo con rol `ADMIN` o `SUPERVISOR`.
- Obtiene `sales.listBetween(from, to)` (filtro inclusivo `createdAt >= from && createdAt <= to`,
  ordenado por fecha ascendente) y `products.listAll()`.
- `buildSalesReport` ignora ventas con `status !== 'COMPLETED'` y acumula sobre las completadas:
  - `salesCount`: número de ventas completadas.
  - `grossSalesCents = Σ sale.totalCents` (importe cobrado con impuestos incluidos).
  - `netSalesCents = Σ sale.subtotalCents` (base antes de impuestos).
  - `taxIvaCents = Σ sale.taxIvaCents`, `taxIepsCents = Σ sale.taxIepsCents`,
    `discountCents = Σ sale.discountCents`.
  - Por cada línea de venta:
    - `lineCost = divideRoundHalfUp(unitCostCents × toQuantityMilli(quantity), 1_000)`
      (costo de la línea redondeado half-up a centavos, usando el costo histórico
      `unitCostCents` guardado en la línea).
    - `lineProfit = line.subtotalCents − lineCost`.
    - `costCents += lineCost`, `profitCents += lineProfit`.
  - `topProducts`: agrupa por `productId` con el `productNameSnapshot` de la línea; suma
    `quantity`, `revenueCents += line.totalCents` y `profitCents += lineProfit`; ordena por
    `revenueCents` descendente y toma hasta 10.
  - `averageTicketCents = salesCount > 0 ? Math.round(grossSalesCents / salesCount) : 0`.
  - `payments`: inicializa los 5 métodos en cero; por cada pago de cada venta suma
    `amountCents` y `count`; `cashSalesCents` es el `amountCents` de `CASH`.
  - `lowStockProducts = products.filter(active && trackInventory && stock <= minStock)` ordenado
    por `stock` ascendente (alerta también cuando el stock es igual al mínimo).
- Todos los importes son enteros en centavos; no hay flotantes en el resultado financiero.

### 5.2 Configuración del negocio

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

### 5.3 Respaldo y restauración

- **Crear (`CreateBackup`)**:
  1. Valida con Zod (`passphrase` de 8–200 caracteres) y comprueba rol `ADMIN` dentro de una
     unidad de trabajo.
  2. Llama a `BackupService.create(passphrase)`. El servicio demo serializa el estado en memoria,
     lo cifra con AES-256-GCM y clave PBKDF2-HMAC-SHA256 (600 000 iteraciones, sal aleatoria de
     16 bytes, IV de 12 bytes) y arma el sobre `cajati-pos-backup` v2; `content` es
     `JSON.stringify(envelope, null, 2)` y `mimeType` es `application/json`. En Tauri y web OPFS
     se cifra igual el snapshot SQLite verificado en el sobre `cajati-pos-sqlite-backup` v2. El
     AAD autentica formato, contexto (`sqlite`/`memory`), `exportedAt`, cifrado, KDF, iteraciones,
     sal e IV.
  3. `fileName` se deriva de `exportedAt.toISOString().slice(0, 19)` reemplazando `:` y `T` por
     `-`, resultando `cajati-pos-YYYY-MM-DD-HH-MM-SS.json` (UTC), y la firma usa el mismo nombre
     con sufijo `.sig`.
  4. El servicio genera la firma separada `.sig` v1 con la contraseña y la fecha del respaldo
     (`createBackupSignature`) y la devuelve en `BackupFile.signature`.
  5. Audita `BACKUP_CREATE` con `fileName`, `signatureFileName` y `sizeBytes = content.length`; la
     contraseña nunca se guarda ni se audita.
  6. La UI guarda ambos archivos con `saveTextFile` (diálogo nativo en Tauri o descarga en
     navegador); si el respaldo se cancela no muestra éxito, y si la firma se cancela avisa que el
     respaldo se guardó sin `.sig`.
- **Restaurar (`RestoreBackup`)**:
  1. Valida con Zod (`content` entre 2 y 20 000 000 caracteres; `passphrase` opcional de hasta
     200 caracteres); el archivo debe ser `.json` seg?n el input de la UI.
  2. **Antes de reemplazar**, verifica en la base actual que el actor exista, est? activo y tenga
     rol `ADMIN` (`USER_NOT_FOUND`, `USER_INACTIVE`, `PERMISSION_DENIED`).
  3. Si el usuario seleccionó una firma `.sig`, el adaptador llama a `verifyBackupSignature`
     **antes** de parsear/descifrar/reemplazar: sin contraseña falla con
     `BACKUP_PASSPHRASE_REQUIRED`; firma, respaldo o `signedAt` alterados, o firma de otro
     respaldo, fallan con `INVALID_BACKUP_SIGNATURE`. Sin firma seleccionada la restauración sigue
     permitida (retrocompatibilidad).
  4. El adaptador parsea el sobre y rechaza formato/versi?n inv?lidos, tama?os excedidos y
     ciphertext mal formado (`INVALID_BACKUP`). Si es v2, descifra con la contrase?a: ausente ?
     `BACKUP_PASSPHRASE_REQUIRED`; incorrecta o contenido alterado ?
     `INVALID_BACKUP_PASSPHRASE`. Los sobres legacy v1 se aceptan sin contrase?a.
  5. En demo, `InMemoryBackupService.restore` revive fechas y valida el estado completo con
     `inMemoryStateSchema` (Zod): todas las colecciones como arreglos, cada entidad con sus
     campos, importes enteros en centavos, fechas `Date` v?lidas, estados/roles/m?todos en sus
     enums y al menos un usuario `ADMIN` activo; si no, `INVALID_BACKUP` sin modificar el estado.
     En Tauri y web OPFS, `restore_database_backup`/`validateSqliteSnapshot` aplican las
     validaciones equivalentes de tama?o, integridad, 13 tablas y administrador activo antes de
     reemplazar el archivo; Tauri descifra en TS, re-envuelve como v1 y Rust revalida el snapshot.
  6. Reemplaza el estado con `database.replaceState` o intercambia el archivo SQLite; si falla,
     `BACKUP_RESTORE_FAILED`. En web OPFS se restauran los bytes previos si falla el intercambio.
     Las fechas se reviven para las claves `createdAt`, `updatedAt`, `openedAt`, `closedAt`,
     `cancelledAt` y `lockedUntil` cuando son cadenas de fecha v?lidas.
  7. Devuelve `restoredAt = clock.now()` y `summary` con conteos de productos, clientes y ventas.
  8. Audita `BACKUP_RESTORE` **despu?s** del reemplazo: busca de nuevo al actor en el estado
     restaurado y usa `userId = actor?.id ?? null` (puede ser `null` si el actor no exist?a en el
     respaldo); `detailsJson` incluye `fileName`, `restoredAt`, `summary` y `signatureVerified`.
- **UI de respaldo en Ajustes**:
  - Muestra `backupService.describe()`: en demo, "Respaldo cifrado del estado en memoria
    (demostración web)."; en Tauri, "Respaldo cifrado nativo de cajati.sqlite (AES-256-GCM con
    contraseña)."; en web OPFS, "Respaldo cifrado de la base SQLite OPFS (AES-256-GCM con
    contraseña).".
  - **Crear respaldo** pide contraseña y confirmación (8–200 caracteres; deben coincidir), ejecuta
    `CreateBackup` y guarda el JSON cifrado y su `.sig` mediante `saveTextFile` (en Tauri abre el
    diálogo nativo de guardado; en navegador descarga ambos). El mensaje recuerda conservar ambos
    archivos y la contraseña; si se cancela el guardado del respaldo no hay éxito y si solo se
    cancela la firma se avisa que el respaldo se guardó sin `.sig`.
  - **Seleccionar archivo** acepta `application/json,.json`, pide confirmación
    (`window.confirm`) advirtiendo que reemplazará los datos, lee el texto con `pickTextFile`
    (diálogo nativo en Tauri, `input[type=file]` en navegador) y ejecuta `RestoreBackup` con la
    contraseña opcional ingresada. La firma `.sig` es opcional: **Seleccionar firma (.sig)** la lee
    y **Quitar firma** la descarta antes de restaurar.
  - Tras restaurar muestra el resumen con fecha local, recarga `useSettingsStore`, limpia el
    formulario y carrito/resumen, y consulta al actor en el estado restaurado: si no existe o está
    inactivo, ejecuta `signOut`; si sigue activo, guarda su `SessionUser` sanitizado y recalcula
    su turno abierto (o `null` si no hay).
  - Si el navegador persistente no expone OPFS y cae a memoria, `backupAvailable = false`, los
    controles se deshabilitan y `UnavailableBackupService` responde `BACKUP_NOT_AVAILABLE`.

---

## 6. Flujos

### 6.1 Consulta de reportes

1. Un administrador o supervisor navega a **Reportes**; la página carga el preset **Hoy** por
   defecto (inicio y fin del día local).
2. Al elegir Hoy, Ayer, 7 días (últimos 7 días incluyendo hoy) o Este mes (día 1 hasta hoy), se
   calculan `from`/`to` en hora local y se ejecuta `GetSalesReport`.
3. El rango personalizado usa dos inputs `YYYY-MM-DD`; si faltan o son inválidos muestra
   "Selecciona un rango de fechas válido."; al aplicar usa inicio del día para `from` y fin del
   día para `to`.
4. La UI muestra tarjetas de Ventas netas (con bruto), Ticket promedio, Utilidad estimada (con
   costo), Impuestos (IVA + IEPS); barras de pagos con conteo e importe; Top 10 productos con
   cantidad, ingreso y utilidad; stock bajo; y "Generado el …". Errores del caso de uso se
   muestran en un aviso.

### 6.2 Edición de configuración

1. Un administrador entra a **Ajustes** y edita nombre, RFC, teléfono, dirección y pie de ticket.
2. Al guardar, `UpdateBusinessSettings` valida y persiste; la UI actualiza el store y muestra
   "Configuración guardada. Los tickets ya usan estos datos.".
3. Los errores de validación de dominio/Zod se muestran en el formulario sin modificar la
   configuración previa.

### 6.3 Respaldo y restauración

1. Un administrador entra a **Ajustes** → **Respaldos**, captura una contraseña de 8–200
   caracteres y su confirmación, y pulsa **Descargar respaldo**; se genera el JSON cifrado y su
   firma `.sig`, y se guardan ambos (diálogo nativo en Tauri o descarga en navegador).
2. Para restaurar, ingresa la contraseña si el respaldo está cifrado, selecciona un `.json`,
   opcionalmente selecciona su `.sig`, confirma el reemplazo y espera el resumen. Los respaldos
   v1 legacy no requieren contraseña.
3. Si el respaldo o la firma `.sig` son inválidos, la contraseña es incorrecta o falta, o el actor
   ya no es administrador activo en el estado actual, se muestra el error y no se reemplaza nada.
4. Si el respaldo restaura un estado donde el administrador actual ya no existe o está inactivo,
   la UI cierra sesión y limpia carrito/turno para evitar operar con una sesión inválida.
5. Si el actor restaurado sigue activo, la UI refresca su sesión sanitizada y recalcula el turno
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

### CA-03 — Métricas financieras

```gherkin
Dado un rango con ventas completadas
Cuando se genera el reporte
Entonces grossSalesCents es la suma de totalCents y netSalesCents la suma de subtotalCents
Y taxIvaCents, taxIepsCents y discountCents son las sumas de las ventas
Y costCents es la suma del costo de línea redondeado half-up y profitCents = Σ(subtotalCents − costoLínea)
Y averageTicketCents es Math.round(grossSalesCents / salesCount) o 0 si no hay ventas
```

### CA-04 — Pagos, top productos y stock bajo

```gherkin
Dado un reporte con ventas en efectivo, tarjeta y otros métodos
Cuando se genera el reporte
Entonces payments contiene siempre CASH, CARD, TRANSFER, VOUCHER y CREDIT con count e importe
Y cashSalesCents coincide con el importe del método CASH
Y topProducts contiene hasta 10 productos agrupados por productId, ordenados por ingreso descendente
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

### CA-08 — Crear respaldo

```gherkin
Dado un administrador activo y una contraseña de 8–200 caracteres confirmada
Cuando crea un respaldo
Entonces obtiene un archivo cajati-pos-YYYY-MM-DD-HH-MM-SS.json con mimeType application/json
Y su contenido es un sobre cifrado versión 2 (AES-256-GCM + PBKDF2-HMAC-SHA256) del estado en demo o del snapshot SQLite en Tauri y web OPFS
Y obtiene una firma separada cajati-pos-YYYY-MM-DD-HH-MM-SS.json.sig (HMAC-SHA256 con clave derivada de la contraseña)
Y se audita BACKUP_CREATE con el nombre del archivo y de la firma, y nunca se guarda ni audita la contraseña
Dado un supervisor o cajero
Cuando intenta crear un respaldo
Entonces se rechaza con PERMISSION_DENIED
```

### CA-09 — Restaurar respaldo

```gherkin
Dado un administrador activo, un respaldo v2 válido y su contraseña (o un respaldo legacy v1 sin cifrar)
Cuando restaura el respaldo
Entonces el estado completo se reemplaza por el del respaldo, con fechas revividas como Date
Y se devuelve un resumen con productos, clientes y ventas y se audita BACKUP_RESTORE
Y los cambios posteriores al respaldo dejan de existir
```

### CA-10 — Respaldos inválidos y permisos

```gherkin
Cuando se intenta restaurar contenido que no es JSON, con formato/versión incorrectos, colecciones faltantes o entidades/importes/fechas inválidas
Entonces se rechaza con INVALID_BACKUP sin modificar el estado actual
Cuando se intenta restaurar un respaldo v2 sin contraseña o con contraseña incorrecta/contenido alterado
Entonces se rechaza con BACKUP_PASSPHRASE_REQUIRED o INVALID_BACKUP_PASSPHRASE sin modificar los datos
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

### CA-12 — Firma separada `.sig`

```gherkin
Dado un respaldo cifrado y su firma .sig generados con la misma contraseña
Cuando se restaura seleccionando ambos archivos con la contraseña correcta
Entonces la firma se verifica antes de descifrar y reemplazar
Y se audita BACKUP_RESTORE con signatureVerified = true
Cuando se altera el respaldo, la firma, el signedAt, se usa una firma de otro respaldo o falta la contraseña
Entonces se rechaza con INVALID_BACKUP_SIGNATURE o BACKUP_PASSPHRASE_REQUIRED sin descifrar ni modificar datos
Cuando se restaura sin seleccionar firma
Entonces la restauración sigue permitida por retrocompatibilidad
```

### CA-13 — Guardado nativo y mensajes honestos

```gherkin
Dado un usuario que guarda un respaldo, una firma o un CSV en Tauri
Cuando confirma el diálogo nativo de guardado
Entonces el archivo se escribe en la ruta/URI elegida y la UI muestra éxito
Cuando cancela el diálogo o la escritura falla
Entonces la UI muestra un error o aviso honesto y nunca un mensaje de éxito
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
| `INVALID_BACKUP` | JSON inválido, formato/versión incorrectos, sobre cifrado mal formado, colecciones faltantes, entidades/importes/fechas inválidas, settings sin `businessName`, `nextFolio` inválido o respaldo sin administrador activo; en Tauri y web OPFS también integridad, tamaño o esquema SQLite inválidos |
| `BACKUP_PASSPHRASE_REQUIRED` | Respaldo v2 cifrado sin contraseña al restaurar |
| `INVALID_BACKUP_PASSPHRASE` | Contraseña incorrecta o contenido cifrado alterado en un respaldo v2 (GCM no autentica) |
| `INVALID_BACKUP_SIGNATURE` | Firma `.sig` mal formada, de otro respaldo, o respaldo/`signedAt`/firma alterados |
| `BACKUP_SIGNATURE_REQUIRED` | Código reservado en `AppErrorCode`; actualmente no se emite porque la firma es opcional al restaurar |
| `BACKUP_CREATE_FAILED` | Fallo al generar o exportar el snapshot (nativo o SQLite Wasm OPFS) |
| `BACKUP_RESTORE_FAILED` | Fallo al reemplazar el estado o el archivo SQLite tras validar el sobre, o base ocupada por una transacción abierta |
| `BACKUP_NOT_AVAILABLE` | Navegador sin OPFS que cae a SQLite en memoria: respaldo persistente no disponible y controles deshabilitados |
| `SETTINGS_NOT_FOUND` | Definido en `AppErrorCode` pero no emitido actualmente: el repositorio de configuración siempre devuelve la configuración vigente |

Los errores de validación de RFC, nombre, longitudes, fechas de reporte o tamaño del respaldo se
rechazan con `ZodError` antes de escribir.

---

## 9. Persistencia

- Tablas existentes utilizadas por reportes: `sales`, `sale_items`, `sale_payments` y `products`
  (los repositorios Drizzle reconstruyen las ventas con sus líneas/pagos y la lista de productos).
- Configuración: tabla `settings` (una fila con datos del negocio), accesible vía
  `SettingsRepository.get()/save()`. No se requiere migración nueva.
- Respaldo demo: serializa el estado en memoria (`InMemoryState`) como JSON, lo cifra con
  AES-256-GCM + PBKDF2-HMAC-SHA256 (600 000 iteraciones, sal de 16 bytes, IV de 12 bytes, AAD
  ligado al sobre) y arma el sobre `cajati-pos-backup` v2; no lee ni escribe `cajati.sqlite`, no
  usa el sistema de archivos nativo y no ejecuta `PRAGMA integrity_check`. La restauración acepta
  v2 (descifrando con la contraseña) o v1 legacy sin cifrar, valida el estado completo con
  `inMemoryStateSchema` (Zod por entidad, importes enteros y fechas `Date` válidas, con campos de
  cancelación opcionales/nulos para retrocompatibilidad) y exige un `ADMIN` activo antes de
  reemplazar. La criptografía compartida vive en `src/infrastructure/backup/backup-crypto.ts`, la
  firma `.sig` en `src/infrastructure/backup/backup-signature.ts` y el parseo del sobre en
  `src/infrastructure/backup/sqlite-backup-envelope.ts`. En Tauri el guardado/lectura del archivo
  final usa los plugins `dialog`/`fs` con permisos mínimos; en navegador, descarga/input de
  archivo. La tabla `sales` ya incluía `cancelled_at`, `cancelled_by_user_id` y
  `cancellation_reason`, por lo que no hubo migración nueva.
- Auditoría: `audit_logs` es solo inserción; `BACKUP_CREATE` y `BACKUP_RESTORE` se agregan al
  estado vigente (tras una restauración, la auditoría previa del respaldo reemplaza a la actual y
  luego se añade el evento de restauración).
- En SQLite/Tauri el respaldo nativo está implementado en `src-tauri/src/db.rs` y expuesto por
  `TauriBackupService`. `create_database_backup` ejecuta `VACUUM INTO` sobre un archivo temporal
  (incluye páginas confirmadas aún en WAL), verifica `PRAGMA integrity_check` y devuelve un sobre
  JSON/base64 `cajati-pos-sqlite-backup` v1 que `TauriBackupService` cifra en TypeScript como
  sobre v2. Al restaurar, TypeScript descifra el sobre v2 (o acepta v1 legacy), valida el
  contrato y re-envuelve el snapshot como v1 para llamar a `restore_database_backup`, que valida
  el sobre y su tamaño (máximo 20M caracteres / 64 MiB decodificados), escribe un archivo
  temporal, verifica integridad (revalidando el `PRAGMA integrity_check`), las 13 tablas y al
  menos un `ADMIN` activo, rechaza la restauración si hay una sesión transaccional abierta,
  cierra el pool, limpia `-wal`/`-shm`, aparta el archivo previo (`.cajati-pre-restore.sqlite`),
  coloca el snapshot, reabre y migra, y revierte el intercambio si la apertura falla. Los
  comandos devuelven solo códigos estáticos; `TauriBackupService` los traduce a `AppError` sin
  exponer rutas ni stack.
- En web OPFS (`WebBackupService` + worker SQLite Wasm): `export` usa
  `sqlite3_js_db_export` en el worker y cifra en TypeScript el snapshot en el sobre
  `cajati-pos-sqlite-backup` v2; `import` descifra v2 (o acepta v1 legacy) en TS y valida en una
  conexión `:memory:` aislada con `sqlite3_deserialize` en modo solo lectura,
  `PRAGMA integrity_check`, las 13 tablas y un `ADMIN` activo, exporta los bytes previos, cierra
  la conexión activa, reemplaza el archivo OPFS con `OpfsDb.importDb`/`OpfsWlDb.importDb`, reabre
  y reaplica migraciones; si falla restaura los bytes previos. Las peticiones del worker se
  serializan en una cola para no intercalarse con transacciones en curso.
- Las escrituras SQLite/Drizzle usan la sesión transaccional nativa de
  `specs/001-pos-checkout.md` sobre el pool Rust único (sin `tauri-plugin-sql`), verificado
  2026-12-16 con `cargo test --lib` (14 pruebas), build Tauri debug y arranque del ejecutable.
- Actualización 2026-12-16: la UI usa persistencia SQLite Wasm/OPFS en navegador y SQLite nativo
  en Tauri mediante `bootstrapApp()`. En Tauri el composition root inyecta `TauriBackupService`
  (`backupAvailable = true`); en `?demo=1` o `forceMemory` inyecta `InMemoryBackupService`; en
  web OPFS persistente inyecta `WebBackupService` (`backupAvailable = true`); si el navegador cae
  a SQLite en memoria sin OPFS inyecta `UnavailableBackupService` (`backupAvailable = false`),
  que responde `BACKUP_NOT_AVAILABLE` y deshabilita ambos controles con un aviso. `?demo=1` pierde
  cambios al recargar.

---

## 10. Pruebas

- `src/core/use-cases/reports/reports.test.ts` (4 pruebas):
  - Agregación de ventas, IVA, IEPS, descuentos, costo, utilidad, ticket promedio, pagos por
    método (incluidos métodos en cero), top productos y stock bajo.
  - Inclusión de todas las ventas del rango, orden del top por ingreso y ticket promedio con
    redondeo.
  - Autorización `ADMIN`/`SUPERVISOR`, rechazo a cajero y usuario inactivo.
  - Rechazo de rango invertido con `INVALID_REPORT_RANGE`.
- `src/core/use-cases/settings/settings-backup.test.ts` (13 pruebas):
  - Configuración: solo administrador actualiza y audita `SETTINGS_UPDATE` (RFC normalizado);
    pie de ticket vacío conserva el anterior; RFC/nombre inválidos rechazados sin escribir.
  - Respaldos: solo administrador crea, nombre/formato/versión esperados, sobre v2 cifrado sin
    texto plano y auditoría `BACKUP_CREATE` sin contraseña; restauración reemplaza el estado
    completo, revive fechas y audita `BACKUP_RESTORE`; respaldos inválidos (incompletos, sin
    administrador activo, con entidades/fechas/importes/roles inválidos o colecciones mal
    formadas) no modifican el estado; permisos, tamaño y contraseña (Zod) se validan antes de
    reemplazar; restauración de sobre legacy v1 sin cifrar sigue funcionando.
  - Firma `.sig`: creación con `cajati-pos-backup-signature` v1, restauración con firma
    verificada (`signatureVerified: true`), rechazo de firma/respaldo/`signedAt` alterados, firma
    de otro respaldo o contraseña incorrecta/ausente con `INVALID_BACKUP_SIGNATURE`/
    `BACKUP_PASSPHRASE_REQUIRED` sin modificar el estado, y restauración sin firma permitida.
- `src/infrastructure/backup/tauri-backup-service.test.ts` (7 pruebas): creación cifrada v2 y
  restauración v2/v1 legacy con fecha/resumen, códigos nativos de validación traducidos a
  `INVALID_BACKUP`, contraseña ausente/incorrecta como `BACKUP_PASSPHRASE_REQUIRED`/
  `INVALID_BACKUP_PASSPHRASE`, base ocupada como `BACKUP_RESTORE_FAILED` con guía accionable y
  ocultamiento de errores crudos de sistema de archivos en `BACKUP_CREATE_FAILED`/
  `BACKUP_RESTORE_FAILED`.
- `src/infrastructure/backup/web-backup-service.test.ts` (9 pruebas) y
  `src/infrastructure/database/web/web-backup-validation.test.ts` (6 pruebas): sobre
  `cajati-pos-sqlite-backup` v2 cifrado y v1 legacy, parseo/límites, round-trip base64,
  contraseña ausente/incorrecta, validación SQLite Wasm real (integridad, tablas faltantes, admin
  inactivo/ausente), rollback de bytes previos y mapeo a códigos estables.
- `src/infrastructure/database/web/web-sqlite.test.ts`: RPC `exportDatabase`/`importDatabase` del
  cliente del worker; `src/ui/store/session-store.test.ts` (3 pruebas): sanitización de sesión;
  `src/ui/store/pos-store.test.ts` (4 pruebas): descuento manual por línea y descuento global con
  clamp al bruto disponible.
- Smoke E2E web OPFS automatizado (`npm run test:e2e`, `scripts/e2e-smoke.mjs`): descarga de
  respaldo v2 cifrado y `.sig` sin texto plano, rechazo de respaldo alterado, contraseña
  ausente/incorrecta y firma alterada/de otro respaldo sin modificar datos, restauración exitosa
  con `.sig` verificada que revierte un cambio posterior y persistencia del estado/turno tras
  recargar.
- Smoke Tauri de escritorio (`scripts/tauri-smoke.mjs`): flujo POS,
  venta con descuentos/PIN, cancelación con PIN y persistencia tras reiniciar el proceso sobre
  SQLite nativo; no automatiza diálogos nativos de archivo (se validaron manualmente en emulador
  Android API 37 y en revisión de escritorio). CI (`.github/workflows/ci.yml`) ejecuta
  web/unit/E2E, Rust, smoke Tauri en Windows y, manual o por tag, genera y publica instaladores
  MSI/NSIS.
- Suite completa (actualización 2026-12-17): **180 pruebas en verde** en 21 archivos
  (`npm test`), 14 pruebas Rust (`cargo test --lib`), `npx tsc --noEmit`, `npm run build`, build
  Tauri debug/release, instaladores MSI/NSIS y smoke E2E web/Tauri limpios. Las pruebas Rust
  cubren migración idempotente, pragmas WAL/foreign_keys, binding parametrizado, transacciones
  interactivas/lote con rollback y persistencia, barrido de sesiones abandonadas,
  respaldo/restauración round-trip con escrituras WAL, rechazo de sobres inválidos o corruptos,
  esquema ajeno, ausencia de administrador activo y restauración bloqueada por transacción
  abierta.

---

## 11. Riesgos

1. **Respaldo cifrado con diálogo nativo y firma `.sig` (actualizado 2026-12-17).** En Tauri se
   toma un snapshot `VACUUM INTO` verificado con `PRAGMA integrity_check`; en web OPFS se exporta
   la base SQLite Wasm con `sqlite3_js_db_export` y se restaura con validación previa en conexión
   aislada y rollback; ambos comparten el sobre JSON/base64 `cajati-pos-sqlite-backup` v2 cifrado
   (AES-256-GCM + PBKDF2-HMAC-SHA256, límite de 20M caracteres / 64 MiB decodificados) y aceptan
   al restaurar sobres legacy v1 sin cifrar. En `?demo=1` se cifra el sobre JSON
   `cajati-pos-backup` v2 del estado en memoria. El guardado y la lectura usan el diálogo nativo
   de Tauri (`plugin-dialog` + `plugin-fs`) con permisos mínimos, con fallback web de
   descarga/input de archivo; la firma `.sig` es HMAC-SHA256 simétrica derivada de la contraseña,
   no una firma de clave pública/privada, y su verificación es opcional al restaurar. No hay
   respaldos programados ni restauración selectiva. El flujo web está automatizado en
   `npm run test:e2e` y el flujo nativo de escritorio en `scripts/tauri-smoke.mjs` (que no
   automatiza el diálogo nativo de archivo); el guardado/lectura nativo Android SAF (respaldo,
   `.sig` y CSV, cancelación de diálogo y restauración con firma) se validó el 2026-12-17 en
   emulador API 37 con la APK debug, de forma manual y fuera de CI. Si el navegador cae a memoria
   sin OPFS, `UnavailableBackupService` responde `BACKUP_NOT_AVAILABLE` y deshabilita los controles.
2. **El respaldo cifrado y la contraseña (actualizado 2026-12-16).** El sobre cifrado ya no expone
   en texto plano hashes PBKDF2 de PIN, datos fiscales/contacto de clientes ni auditoría; sin
   embargo, la contraseña no se audita, no se almacena y no es recuperable: si se pierde, el
   respaldo no puede restaurarse. PBKDF2-HMAC-SHA256 con 600 000 iteraciones (WebCrypto) protege
   contra fuerza bruta offline razonable pero no impide ataques si la contraseña es débil; se
   exige mínimo 8 caracteres. Los respaldos legacy v1 sin cifrar siguen siendo legibles y
   restaurables, por lo que deben tratarse como sensibles. El AAD liga formato/contexto/fecha/
   parámetros del sobre, de modo que alterar metadatos invalida la autenticación GCM.
3. **Validación de respaldo reforzada.** En demo `inMemoryStateSchema` (Zod) valida entidad por
   entidad, importes enteros, fechas `Date` válidas, enums y al menos un administrador activo. En
   Tauri y web OPFS se valida tamaño, `PRAGMA integrity_check`, las 13 tablas requeridas y un
   `ADMIN` activo antes de reemplazar, y Tauri revalida el snapshot re-envuelto como v1 tras
   descifrar en TS; el rollback web restaura los bytes previos si falla el intercambio. Como
   límite residual, en SQLite no se hace una validación semántica de cada fila más allá de la
   integridad, el esquema esperado y el administrador activo; la firma `.sig` es HMAC-SHA256
   simétrica derivada de la contraseña (no una firma asimétrica de clave pública/privada) y la
   sanitización de datos sigue pendiente.
4. **Sesión de UI tras restaurar (actualizado 2026-12-16).** Tras la restauración la UI recarga
   configuración, limpia formulario, carrito y resumen, relee el actor restaurado y, si sigue
   activo, guarda su `SessionUser` sanitizado y recalcula su turno abierto; si no existe o está
   inactivo cierra sesión. Queda como riesgo residual que no hay notificación push ni revocación
   inmediata ante cambios hechos por otro usuario/dispositivo: el siguiente caso de uso rechaza
   con `USER_INACTIVE`/`PERMISSION_DENIED`.
5. **Persistencia por modo.** Con `?demo=1` (o fallback `:memory:` sin OPFS) la UI reinicia datos
   (ventas, respaldos, configuración, sesión) al recargar. La app web persistente usa SQLite
   Wasm/OPFS y Tauri SQLite nativo. Verificado 2026-12-16: `cargo test --lib` (14 pruebas), build
   Tauri debug y arranque del ejecutable con base nueva en WAL, `PRAGMA integrity_check = ok` y
   migración 1 aplicada; la UI ya consume el adaptador transaccional nativo de
   `specs/001-pos-checkout.md`. El flujo de respaldo/restauración OPFS en navegador real está
   automatizado desde 2026-12-16 (`npm run test:e2e`); el flujo equivalente en la app Tauri de
   escritorio se validó el 2026-12-17 vía WebView2 CDP y smoke automatizado
   (`scripts/tauri-smoke.mjs`, incluido en CI junto con web/unit/Rust). El guardado/lectura nativo
   SAF de respaldo/`.sig`/CSV se validó el 2026-12-17 en emulador Android API 37 con la APK debug
   (manual, no CI); queda pendiente generar instaladores firmados para distribución (los MSI/NSIS
   locales se generan sin firma) y APK/AAB Android de release.
6. **Reportes limitados.** No hay exportación, impresión, comparativas ni filtros por cajero o
   método. El reporte excluye ventas `CANCELLED` (ya existe `CancelSale`, que las excluye de
   métricas y de `cashSalesOf`), pero no muestra un desglose separado de cancelaciones. La
   utilidad es estimada con el costo histórico de la línea y el redondeo por línea; el stock bajo
   usa `<=` y depende de que los productos estén activos y con `trackInventory`.
7. **Configuración acotada.** No se pueden borrar el pie de ticket ni editar impuestos, moneda o
   impresoras; `SETTINGS_NOT_FOUND` no se utiliza; el RFC solo se valida por formato y no se
   integra aún con CFDI 4.0.
8. **Zona horaria del reporte.** Los presets y rangos personalizados se calculan en la zona
   horaria local del navegador y se envían como `Date`; no hay selector de zona horaria ni
   normalización a UTC del negocio.
