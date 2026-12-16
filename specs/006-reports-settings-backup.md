# 006 — Reportes, configuración del negocio y respaldos

- **Estado:** Implementado (MVP v0.2), pendiente de aprobación formal.
- **Revisión:** 2026-12-15 — nota de atomicidad SQLite actualizada a la sesión transaccional nativa (autorizada por el propietario del proyecto).
- **Revisión:** 2026-12-16 — nota de estado: persistencia SQLite Wasm/OPFS en navegador, SQLite nativo en Tauri, primer administrador y respaldo no disponible en modos persistentes; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de verificación: puente Rust compilado y probado (14 pruebas), ejecutable y migración 1 verificados; respaldo/restauración nativa Tauri implementados con validación de integridad, esquema y administrador activo; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de cierre de riesgos: respaldo SQLite verificado también en web OPFS (`WebBackupService` + worker), respaldo demo validado entidad por entidad con Zod, sesión de UI sanitizada y refrescada tras restaurar (incluido turno activo); suite 148 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de smoke real: en navegador Chromium con SQLite Wasm y OPFS se descargó un respaldo v1 íntegro (13 tablas, `ADMIN` activo), se alteró stock/precio y se creó la venta #000002, y al restaurar se revirtió a stock 23, precio $18.00 y venta #1 con cabecera POS `1 / $18.00 / $18.00` y sesión activa; un respaldo con SQLite corrupto se rechazó con mensaje seguro sin modificar datos; smoke manual no automatizado en CI; suite 148 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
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
    `src/ui/composition-root.ts`.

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
  - Descarga de un archivo JSON; en demo contiene el sobre `cajati-pos-backup` versión 1 con el
    estado completo en memoria validado por Zod; nombre `cajati-pos-YYYY-MM-DD-HH-MM-SS.json`;
    auditoría `BACKUP_CREATE`.
  - Restauración desde archivo `.json` o contenido: valida actor antes de reemplazar, valida
    sobre/colecciones, entidades, fechas y al menos un administrador activo, revive fechas,
    reemplaza el estado, devuelve resumen y audita `BACKUP_RESTORE`.
  - En Tauri (`TauriBackupService`): respaldo nativo de `cajati.sqlite` con snapshot `VACUUM
    INTO`, `PRAGMA integrity_check`, sobre JSON/base64 `cajati-pos-sqlite-backup` v1 y descarga
    del archivo; restauración con validación de formato/tamaño, integridad, 13 tablas y
    administrador activo, y rechazo si hay una transacción interactiva abierta antes de
    reemplazar el archivo de forma atómica.
  - En web OPFS (`WebBackupService`): exportación `sqlite3_js_db_export` en el worker con el mismo
    sobre `cajati-pos-sqlite-backup` v1; restauración validando en una conexión aislada
    (`sqlite3_deserialize` solo lectura, `PRAGMA integrity_check`, 13 tablas y `ADMIN` activo)
    antes de reemplazar el archivo OPFS, con rollback a los bytes previos si falla.
  - Post-restauración en UI: recarga la configuración, limpia el formulario y el carrito/resumen
    de turno, y relee el actor restaurado; si no existe o está inactivo cierra sesión; si sigue
    activo actualiza `SessionUser` (sanitizado) y recalcula su turno abierto.

### Fuera de alcance

- Respaldo nativo del archivo `cajati.sqlite` hacia USB o carpeta local mediante diálogo nativo
  de Tauri (la entrega descarga un sobre JSON/base64 con snapshot SQLite en Tauri y en web
  OPFS), cifrado o firma del respaldo, respaldos programados y restauración selectiva. La
  entrega incluye un snapshot JSON en memoria validado para demo, un snapshot SQLite verificado
  en Tauri y otro en web OPFS.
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

export interface BackupFile {
  fileName: string;
  mimeType: string; // 'application/json'
  content: string;  // JSON del sobre
}

export interface BackupRestoreResult {
  restoredAt: Date;
  summary: string; // "<n> productos, <n> clientes, <n> ventas."
}

export interface BackupService {
  describe(): string;
  create(): Promise<BackupFile>;
  restore(fileName: string, content: string): Promise<BackupRestoreResult>;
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
});

export const restoreBackupSchema = z.object({
  actorUserId: z.string().trim().min(1).max(64),
  fileName: z.string().trim().min(1).max(200),
  content: z.string().min(2).max(20_000_000),
});
```

### 4.3 Sobre de respaldo (demo en memoria)

```json
{
  "format": "cajati-pos-backup",
  "version": 1,
  "exportedAt": "2026-12-15T12:00:00.000Z",
  "state": {
    "users": [],
    "categories": [],
    "products": [],
    "customers": [],
    "customerPayments": [],
    "shifts": [],
    "sales": [],
    "inventoryMovements": [],
    "cashMovements": [],
    "auditLogs": [],
    "settings": { "businessName": "…", "rfc": "…", "address": "…", "phone": "…", "ticketFooter": "…" },
    "nextFolio": 1
  }
}
```

`summary` del resultado de restauración:
`${state.products.length} productos, ${state.customers.length} clientes, ${state.sales.length} ventas.`

En Tauri y en web OPFS el respaldo usa el sobre interoperable `cajati-pos-sqlite-backup` versión
1 con `encoding: "base64"` y el archivo SQLite codificado en `database` (límite de 20 000 000
caracteres / 64 MiB decodificados); el resumen de restauración cuenta productos, clientes y
ventas de la base restaurada. El sobre se parsea y valida en `sqlite-backup-envelope.ts` antes de
llegar a SQLite.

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
  1. Valida con Zod y comprueba rol `ADMIN` dentro de una unidad de trabajo.
  2. Llama a `BackupService.create()`. El servicio demo arma el sobre:
     `format: 'cajati-pos-backup'`, `version: 1`, `exportedAt` en ISO y `state` con el estado
     completo en memoria; `content` es `JSON.stringify(envelope, null, 2)` y `mimeType` es
     `application/json`.
  3. `fileName` se deriva de `exportedAt.toISOString().slice(0, 19)` reemplazando `:` y `T` por
     `-`, resultando `cajati-pos-YYYY-MM-DD-HH-MM-SS.json` (UTC).
  4. Audita `BACKUP_CREATE` con `fileName` y `sizeBytes = content.length`.
  5. La UI descarga el archivo con `downloadTextFile(fileName, content, mimeType)`.
- **Restaurar (`RestoreBackup`)**:
  1. Valida con Zod (`content` entre 2 y 20 000 000 caracteres); el archivo debe ser `.json`
    según el input de la UI.
  2. **Antes de reemplazar**, verifica en la base actual que el actor exista, esté activo y tenga
    rol `ADMIN` (`USER_NOT_FOUND`, `USER_INACTIVE`, `PERMISSION_DENIED`).
  3. `InMemoryBackupService.restore` parsea el JSON con reviver de fechas; si el parseo falla,
     `INVALID_BACKUP`.
  4. Exige sobre con `format === 'cajati-pos-backup'` y `version === 1`; si no, `INVALID_BACKUP`.
  5. `parseState` valida el estado completo con `inMemoryStateSchema` (Zod): todas las
     colecciones como arreglos, cada entidad con sus campos, importes enteros en centavos, fechas
     `Date` válidas, estados/roles/métodos en sus enums y al menos un usuario `ADMIN` activo; si
     no, `INVALID_BACKUP` sin modificar el estado. En Tauri y web OPFS,
     `restore_database_backup`/`validateSqliteSnapshot` aplican las validaciones equivalentes de
     tamaño, integridad, 13 tablas y administrador activo antes de reemplazar el archivo.
  6. Reemplaza el estado con `database.replaceState`; si falla, `BACKUP_RESTORE_FAILED`. Las
     fechas se reviven para las claves `createdAt`, `updatedAt`, `openedAt`, `closedAt` y
     `lockedUntil` cuando son cadenas de fecha válidas.
  7. Devuelve `restoredAt = clock.now()` y `summary` con conteos de productos, clientes y ventas.
  8. Audita `BACKUP_RESTORE` **después** del reemplazo: busca de nuevo al actor en el estado
     restaurado y usa `userId = actor?.id ?? null` (puede ser `null` si el actor no existía en el
     respaldo); `detailsJson` incluye `fileName`, `restoredAt` y `summary`.
- **UI de respaldo en Ajustes**:
  - Muestra `backupService.describe()`: en demo, "Respaldo JSON del estado en memoria
    (demostración web)."; en Tauri, "Respaldo nativo verificado de cajati.sqlite (copia SQLite en
    sobre JSON)."; en web OPFS, "Respaldo verificado de la base SQLite OPFS (copia SQLite en sobre
    JSON).".
  - **Descargar respaldo** ejecuta `CreateBackup` y descarga el JSON generado por el adaptador
    activo (estado en memoria en demo, snapshot SQLite verificado en Tauri y en web OPFS).
  - **Seleccionar archivo** acepta `application/json,.json`, pide confirmación
    (`window.confirm`) advirtiendo que reemplazará los datos, lee el texto y ejecuta
    `RestoreBackup`.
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

1. Un administrador entra a **Ajustes** → **Respaldos** y pulsa **Descargar respaldo**; se genera
   el JSON y se dispara la descarga en el navegador.
2. Para restaurar, selecciona un `.json`, confirma el reemplazo y espera el resumen.
3. Si el respaldo es inválido o el actor ya no es administrador activo en el estado actual, se
   muestra el error y no se reemplaza nada.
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
Dado un administrador activo
Cuando crea un respaldo
Entonces obtiene un archivo cajati-pos-YYYY-MM-DD-HH-MM-SS.json con mimeType application/json
Y su contenido es un JSON de respaldo versión 1 de CajaTi POS (sobre del estado en demo; sobre SQLite en Tauri y web OPFS)
Y se audita BACKUP_CREATE con el nombre del archivo
Dado un supervisor o cajero
Cuando intenta crear un respaldo
Entonces se rechaza con PERMISSION_DENIED
```

### CA-09 — Restaurar respaldo

```gherkin
Dado un administrador activo y un respaldo válido tomado antes de nuevos cambios
Cuando restaura el respaldo
Entonces el estado completo se reemplaza por el del respaldo, con fechas revividas como Date
Y se devuelve un resumen con productos, clientes y ventas y se audita BACKUP_RESTORE
Y los cambios posteriores al respaldo dejan de existir
```

### CA-10 — Respaldos inválidos y permisos

```gherkin
Cuando se intenta restaurar contenido que no es JSON, con formato/versión incorrectos, colecciones faltantes o entidades/importes/fechas inválidas
Entonces se rechaza con INVALID_BACKUP sin modificar el estado actual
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

> La verificación en navegador de estos flujos de UI queda registrada en el Completion Report de
> la tarea.

---

## 8. Errores

| Código | Causa |
| --- | --- |
| `INVALID_REPORT_RANGE` | `from` posterior a `to` |
| `PERMISSION_DENIED` | Actor sin rol `ADMIN`/`SUPERVISOR` en reportes o sin rol `ADMIN` en ajustes/respaldos |
| `USER_NOT_FOUND` / `USER_INACTIVE` | Actor inexistente o inactivo |
| `INVALID_BACKUP` | JSON inválido, formato/versión incorrectos, colecciones faltantes, entidades/importes/fechas inválidas, settings sin `businessName`, `nextFolio` inválido o respaldo sin administrador activo; en Tauri y web OPFS también integridad, tamaño o esquema SQLite inválidos |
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
- Respaldo demo: serializa el estado en memoria (`InMemoryState`) como JSON; no lee ni escribe
  `cajati.sqlite`, no usa el sistema de archivos nativo y no ejecuta `PRAGMA integrity_check`.
  La restauración valida el estado completo con `inMemoryStateSchema` (Zod por entidad, importes
  enteros y fechas `Date` válidas) y exige un `ADMIN` activo antes de reemplazar.
- Auditoría: `audit_logs` es solo inserción; `BACKUP_CREATE` y `BACKUP_RESTORE` se agregan al
  estado vigente (tras una restauración, la auditoría previa del respaldo reemplaza a la actual y
  luego se añade el evento de restauración).
- En SQLite/Tauri el respaldo nativo está implementado en `src-tauri/src/db.rs` y expuesto por
  `TauriBackupService`. `create_database_backup` ejecuta `VACUUM INTO` sobre un archivo temporal
  (incluye páginas confirmadas aún en WAL), verifica `PRAGMA integrity_check` y devuelve un sobre
  JSON/base64 `cajati-pos-sqlite-backup` v1. `restore_database_backup` valida el sobre y su
  tamaño (máximo 20M caracteres / 64 MiB decodificados), escribe un archivo temporal, verifica
  integridad, las 13 tablas y al menos un `ADMIN` activo, rechaza la restauración si hay una
  sesión transaccional abierta, cierra el pool, limpia `-wal`/`-shm`, aparta el archivo previo
  (`.cajati-pre-restore.sqlite`), coloca el snapshot, reabre y migra, y revierte el intercambio si
  la apertura falla. Los comandos devuelven solo códigos estáticos; `TauriBackupService` los
  traduce a `AppError` sin exponer rutas ni stack.
- En web OPFS (`WebBackupService` + worker SQLite Wasm): `export` usa
  `sqlite3_js_db_export` y arma el mismo sobre `cajati-pos-sqlite-backup` v1; `import` valida en
  una conexión `:memory:` aislada con `sqlite3_deserialize` en modo solo lectura,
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
- `src/core/use-cases/settings/settings-backup.test.ts` (8 pruebas):
  - Configuración: solo administrador actualiza y audita `SETTINGS_UPDATE` (RFC normalizado);
    pie de ticket vacío conserva el anterior; RFC/nombre inválidos rechazados sin escribir.
  - Respaldos: solo administrador crea, nombre/formato/versión esperados y auditoría
    `BACKUP_CREATE`; restauración reemplaza el estado completo, revive fechas y audita
    `BACKUP_RESTORE`; respaldos inválidos (incompletos, sin administrador activo, con entidades/
    fechas/importes/roles inválidos o colecciones mal formadas) no modifican el estado; permisos y
    tamaño se validan antes de reemplazar.
- `src/infrastructure/backup/tauri-backup-service.test.ts` (5 pruebas): creación nativa mapeada a
  `BackupFile`, restauración con fecha/resumen, códigos nativos de validación traducidos a
  `INVALID_BACKUP`, base ocupada como `BACKUP_RESTORE_FAILED` con guía accionable y ocultamiento
  de errores crudos de sistema de archivos en `BACKUP_CREATE_FAILED`/`BACKUP_RESTORE_FAILED`.
- `src/infrastructure/backup/web-backup-service.test.ts` (5 pruebas) y
  `src/infrastructure/database/web/web-backup-validation.test.ts` (6 pruebas): sobre
  `cajati-pos-sqlite-backup`, parseo/límites, round-trip base64, validación SQLite Wasm real
  (integridad, tablas faltantes, admin inactivo/ausente) y mapeo a códigos estables.
- `src/infrastructure/database/web/web-sqlite.test.ts`: RPC `exportDatabase`/`importDatabase` del
  cliente del worker; `src/ui/store/session-store.test.ts` (3 pruebas): sanitización de sesión.
- Suite completa (actualización 2026-12-16): **148 pruebas en verde** en 20 archivos
  (`npm test`), 14 pruebas Rust (`cargo test --lib`), `npx tsc --noEmit` y `npm run build`
  limpios. Las pruebas Rust cubren migración idempotente, pragmas WAL/foreign_keys, binding
  parametrizado, transacciones interactivas/lote con rollback y persistencia, barrido de sesiones
  abandonadas, respaldo/restauración round-trip con escrituras WAL, rechazo de sobres inválidos o
  corruptos, esquema ajeno, ausencia de administrador activo y restauración bloqueada por
  transacción abierta.

---

## 11. Riesgos

1. **Respaldo implementado en Tauri y web OPFS, sin cifrado ni copia directa.** RF-06.2 pide
   respaldo/restauración del archivo `cajati.sqlite` en un clic hacia USB, carpeta local o
   descarga. En Tauri se implementó un snapshot `VACUUM INTO` verificado con `PRAGMA
   integrity_check`; en web OPFS se exporta la base SQLite Wasm con `sqlite3_js_db_export` y se
   restaura con validación previa en conexión aislada y rollback; ambos comparten el sobre
   JSON/base64 `cajati-pos-sqlite-backup` v1 (límite de 20M caracteres / 64 MiB decodificados).
   En `?demo=1` se conserva el respaldo JSON `cajati-pos-backup` v1 del estado en memoria. Se
   descarga como JSON; no se copia a USB ni usa diálogo nativo, cifrado, firma, respaldos
   programados ni restauración selectiva. En web, el flujo real en navegador con OPFS no se
   automatiza en Vitest (se prueba la validación con SQLite Wasm en Node y un cliente RPC
   simulado); sin embargo, se verificó en smoke manual el 2026-12-16 (respaldo descargado,
   mutación de datos, restauración y rechazo de respaldo corrupto sin modificar los datos). Si el
   navegador cae a memoria sin OPFS, `UnavailableBackupService` responde `BACKUP_NOT_AVAILABLE` y
   deshabilita los controles.
2. **El respaldo contiene datos sensibles.** El sobre JSON de demo, el snapshot SQLite en base64
   de Tauri y el de web OPFS incluyen hashes PBKDF2 de PIN de todos los usuarios, datos
   fiscales/contacto de clientes y bitácora de auditoría sin cifrar. Debe resguardarse como
   información sensible; conviene cifrado o sanitización en una tarea futura.
3. **Validación de respaldo reforzada.** En demo `inMemoryStateSchema` (Zod) valida entidad por
   entidad, importes enteros, fechas `Date` válidas, enums y al menos un administrador activo. En
   Tauri y web OPFS se valida tamaño, `PRAGMA integrity_check`, las 13 tablas requeridas y un
   `ADMIN` activo antes de reemplazar; el rollback web restaura los bytes previos si falla el
   intercambio. Como límite residual, en SQLite no se hace una validación semántica de cada fila
   más allá de la integridad, el esquema esperado y el administrador activo; añadir cifrado o
   firma queda en una tarea futura.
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
   `specs/001-pos-checkout.md`. Queda pendiente validar el flujo completo de UI en escritorio y
   móvil; el smoke manual de respaldo/restauración OPFS en navegador real ya se realizó el
   2026-12-16, pero sigue sin automatización en CI.
6. **Reportes limitados.** No hay exportación, impresión, comparativas, filtros por cajero o
   método, ni desglose de cancelaciones (solo se excluyen ventas no `COMPLETED`, pero no existe
   caso de uso de cancelación). La utilidad es estimada con el costo histórico de la línea y el
   redondeo por línea; el stock bajo usa `<=` y depende de que los productos estén activos y con
   `trackInventory`.
7. **Configuración acotada.** No se pueden borrar el pie de ticket ni editar impuestos, moneda o
   impresoras; `SETTINGS_NOT_FOUND` no se utiliza; el RFC solo se valida por formato y no se
   integra aún con CFDI 4.0.
8. **Zona horaria del reporte.** Los presets y rangos personalizados se calculan en la zona
   horaria local del navegador y se envían como `Date`; no hay selector de zona horaria ni
   normalización a UTC del negocio.
