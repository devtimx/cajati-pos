# CajaTi POS

Punto de venta **local-first** para comercio minorista en México, hecho por **DevTiMx**.
Construido con React 19, TypeScript, Tauri v2, Drizzle ORM y SQLite bajo arquitectura hexagonal.

> **Estado:** MVP v0.2 — módulos 1 a 6 funcionales con persistencia SQLite local-first: SQLite
> Wasm + OPFS en navegador y SQLite nativo en Tauri mediante un puente Rust verificado
> (compilación, pruebas, ejecutable y migraciones comprobadas). Incluye cobro atómico e
> idempotente, descuentos manuales por línea con autorización de supervisor/administrador por PIN,
> control de caja y turnos, catálogo/inventario (Kardex y CSV), clientes con fiado/abonos,
> usuarios/roles con acceso por PIN y autorización de supervisor, reportes, configuración del
> negocio, asistente de primer administrador y respaldo/restauración cifrado (AES-256-GCM con
> contraseña; acepta respaldos legacy v1 sin cifrar) con validación de integridad, esquema y
> administrador activo en Tauri (`cajati.sqlite`), navegador (SQLite Wasm/OPFS) y demo en memoria.
> `?demo=1` conserva la demo con seed en memoria. El flujo web OPFS cuenta con smoke E2E automatizado
> (`npm run test:e2e`). Consulta [Limitaciones y bloqueos](#limitaciones-y-bloqueos-actuales).

## Stack

| Capa | Tecnología |
| --- | --- |
| UI | React 19, TypeScript estricto, Tailwind CSS v4, Zustand, lucide-react |
| Dominio | TypeScript puro (sin React, Tauri ni SQL) |
| Validación | Zod |
| Persistencia | Drizzle ORM + SQLite nativo en Tauri (puente Rust: pool único, migraciones, transacciones y respaldo), SQLite Wasm 3.55 + OPFS en navegador y adaptador en memoria para demo/pruebas |
| Seguridad | WebCrypto: PBKDF2-SHA256 para PIN y AES-256-GCM + PBKDF2-HMAC-SHA256 para respaldos; autorización por rol en casos de uso |
| Escritorio / móvil | Tauri v2 |
| Pruebas | Vitest, `cargo test` y smoke E2E web con `playwright-core` (Chrome/Edge/Chromium) |
| Build | Vite |

## Inicio rápido

Requisitos: Node.js 20+ y npm. Para la app nativa también se requiere Rust/Cargo y los
requisitos de Tauri v2 para tu sistema operativo.

```bash
npm install
npm run dev      # http://127.0.0.1:5173 — app web persistente (SQLite Wasm + OPFS)
# Demo con seed en memoria: http://127.0.0.1:5173/?demo=1
npm test         # suite de Vitest
npm run build    # typecheck + build de producción (incluye worker y wasm)
npm run test:e2e # build + preview + smoke E2E web OPFS en Chrome/Edge headless
(cd src-tauri && cargo test --lib)  # pruebas del puente SQLite Rust
npm run tauri dev   # app de escritorio (requiere Rust/Cargo)
```

`npm run test:e2e` requiere Chrome, Chromium o Edge instalado en la máquina (o `E2E_BROWSER_PATH`);
usa un perfil temporal aislado, levanta `vite preview` con COOP/COEP en `127.0.0.1:4173` y valida
el flujo completo sobre SQLite Wasm + OPFS real.

En una instalación nueva (sin usuarios) la app muestra primero **Configura tu caja** para crear
el primer administrador local. Los errores del backend persistente se muestran en una pantalla
segura y nunca hacen fallback silencioso a memoria; si el navegador no expone OPFS, la app avisa
que está operando en memoria volátil. El servidor de desarrollo define cabeceras COOP/COEP para
habilitar `SharedArrayBuffer` (VFS `opfs` de OPFS); al hospedar el build web deben enviarse las
mismas cabeceras.

### Demo local

La demo con datos precargados se abre explícitamente con `?demo=1` y pide iniciar sesión con un
usuario activo y su PIN numérico:

| Usuario | Rol | PIN | Uso principal |
| --- | --- | --- | --- |
| Ana López | Cajero (`CASHIER`) | `1234` | Vender, operar su turno abierto, abonos |
| Diego Ramírez | Administrador (`ADMIN`) | `2468` | Todo: usuarios, ajustes, inventario, reportes |
| Sofía Torres | Supervisor (`SUPERVISOR`) | `9999` | Autorizar retiros/gastos, reportes, clientes |

El seed incluye el negocio **Abarrotes La Esquina**, un turno abierto de Ana con fondo de
$500.00 MXN y movimiento `OPENING`, 12 productos con IVA/IEPS variados y la clienta
**María González** con línea de crédito de $200.00. En modo demo los datos se reinician al
recargar la página; en modo persistente los usuarios se crean desde el asistente inicial o la
sección **Usuarios**. Cada usuario nuevo o PIN restablecido se guarda hasheado con PBKDF2-SHA256;
tras 5 intentos fallidos la cuenta se bloquea 5 minutos.

### Navegación y módulos

La barra lateral separa **Caja** (venta), **Inventario**, **Turnos** (control de caja),
**Clientes**, **Reportes**, **Ajustes** y **Usuarios** (solo visible para `ADMIN`). Los módulos
restringidos muestran "Acceso restringido" cuando el rol de la sesión no tiene permiso, y cada
caso de uso vuelve a validar el rol contra la base.

- **Caja:** escaneo/búsqueda, carrito con descuento manual por línea (limitado al importe bruto de
  la línea), pago mixto, venta a crédito con cliente, ticket imprimible. Si el ticket tiene
  descuento manual, el cobro exige seleccionar un supervisor o administrador activo e ingresar su
  PIN (4–6 dígitos); un PIN incorrecto se rechaza con mensaje seguro y el intento fallido queda
  auditado. Sin turno abierto del usuario, el cobro y `F1` quedan bloqueados.
- **Turnos:** apertura con fondo, depósitos, retiros y gastos (con autorización de supervisor o
  administrador por PIN), corte X, cierre Z con conteo ciego y resumen de efectivo esperado.
- **Inventario:** alta/edición/baja lógica de productos, ajustes de Kardex (entrada, merma/ajuste,
  devolución), importación CSV atómica y exportación CSV; escritura solo `ADMIN`.
- **Clientes:** directorio con RFC/régimen/CP, límite de crédito y deuda; alta/edición/baja para
  `ADMIN`/`SUPERVISOR`; abonos para cualquier usuario activo (en efectivo requieren turno abierto
  y generan un movimiento `DEPOSIT`); historial de abonos.
- **Reportes** (`ADMIN`/`SUPERVISOR`): presets Hoy/Ayer/7 días/Este mes y rango personalizado;
  ventas brutas/netas, impuestos, costo, utilidad estimada, ticket promedio, pagos por método, top
  10 productos y stock bajo.
- **Ajustes** (`ADMIN`): datos del negocio (nombre, RFC, dirección, teléfono, pie de ticket) y
  respaldo/restauración cifrado. Al crear el respaldo se pide una contraseña (8–200 caracteres,
  con confirmación); el contenido se cifra con AES-256-GCM y clave derivada PBKDF2-HMAC-SHA256
  (600 000 iteraciones, sal de 16 bytes, IV de 12 bytes y metadatos autenticados como AAD). En
  Tauri se parte de una copia verificada de `cajati.sqlite` (`VACUUM INTO` + `PRAGMA
  integrity_check`) y se cifra en TypeScript; en web OPFS se exporta SQLite Wasm y se cifra igual;
  en `?demo=1` se cifra el JSON del estado en memoria (`cajati-pos-backup` v2). Al restaurar, la
  contraseña es opcional en el formulario: los sobres v2 la exigen
  (`BACKUP_PASSPHRASE_REQUIRED`) y los legacy v1 sin cifrar siguen siendo restaurables; antes de
  reemplazar se valida tamaño, autenticación/descifrado, integridad, las 13 tablas y un
  administrador activo (en demo, estado completo con Zod). Si el navegador cae a SQLite en memoria
  sin OPFS, los controles se deshabilitan con `BACKUP_NOT_AVAILABLE`.
- **Usuarios** (`ADMIN`): alta con PIN inicial, edición de nombre/rol/estado, desactivación y
  reactivación, restablecimiento de PIN y visualización de bloqueos por intentos fallidos.

### Atajos

| Tecla | Acción |
| --- | --- |
| `F1` | Abrir cobro del ticket actual (requiere turno abierto) |
| `F2` / `Ctrl+K` | Enfocar búsqueda de productos |
| `Enter` en búsqueda | Agregar coincidencia exacta de código/SKU (o único resultado) |
| `Esc` | Cerrar modal / limpiar búsqueda |

## Arquitectura

La regla de dependencias apunta siempre hacia `src/core`:

```
src/
├─ core/                       # 100 % agnóstico de plataforma
│  ├─ domain/                  # dinero (centavos), impuestos, carrito, entidades, errores,
│  │                           # turnos, inventario, CSV, reportes, PIN y autorización
│  ├─ ports/                   # repositorios, reloj/ID, EventBus, PinHasher, BackupService
│  ├─ events/                  # bus de eventos en memoria
│  ├─ validators/              # esquemas Zod de checkout, turnos, usuarios, inventario,
│  │                           # clientes, reportes y configuración
│  └─ use-cases/
│     ├─ checkout/             # CompleteSale (idempotencia, descuento con PIN)
│     ├─ shifts/               # apertura, movimientos, corte X y cierre Z
│     ├─ users/ y security/    # primer administrador, login PIN/bloqueo, CRUD y autorización
│     ├─ inventory/            # productos, Kardex, import/export CSV
│     ├─ customers/            # clientes, abonos y crédito
│     ├─ reports/              # reporte agregado de ventas
│     ├─ settings/             # configuración del negocio
│     └─ backup/               # crear y restaurar respaldo
├─ infrastructure/             # adaptadores que implementan los puertos
│  ├─ database/                # esquema Drizzle, migración SQL, seed demo
│  │  ├─ web/                  # SQLite Wasm en worker, OPFS/memoria, migraciones y cliente RPC
│  │  └─ (Tauri)               # comandos Rust: pool único, transacciones y respaldo
│  ├─ repositories/in-memory/  # unit of work serializado con rollback (demo y pruebas)
│  ├─ repositories/drizzle/    # repositorios SQLite + DrizzleCheckoutUnitOfWork
│  ├─ security/                # WebCryptoPinHasher (PBKDF2-SHA256)
│  ├─ backup/                  # sobre cifrado v2/v1, backup-crypto, respaldo Tauri/web OPFS/demo y no disponible
│  └─ system/                  # reloj del sistema y UUIDv7
├─ ui/                         # React: páginas, componentes, hooks, stores, composition root
│  ├─ modules/                 # auth (login/setup), pos, shifts, inventory, customers, reports, settings, users
│  ├─ components/              # Sidebar, modales, toasts
│  ├─ BootstrapScreen.tsx      # carga inicial y error seguro de backend
│  └─ store/                   # sesión, carrito POS y configuración
src-tauri/                     # shell Tauri v2, puente SQLite Rust, migraciones, capabilities, icons
scripts/e2e-smoke.mjs          # smoke E2E web OPFS automatizado con navegador real
specs/001-pos-checkout.md      # especificación del flujo de cobro
specs/002-cash-shifts.md       # especificación de control de caja y turnos
specs/003-inventory.md         # especificación de catálogo, Kardex y CSV
specs/004-customers-credit.md  # especificación de clientes, fiado y abonos
specs/005-users-pin-roles.md   # especificación de usuarios, PIN, roles y autorización
specs/006-reports-settings-backup.md # reportes, configuración y respaldos
cajati-pos-sdd-spec.md         # especificación técnica y de producto (fuente)
```

### Decisiones clave

- **Dinero en centavos enteros.** Todo importe monetario es `integer`; los impuestos usan
  aritmética entera con redondeo half-up (`divideRoundHalfUp`). Las cantidades sí admiten hasta 3
  decimales para productos a granel.
- **Tasas en basis points.** `1600` = IVA 16 %, `0` = tasa 0 %, `-1` = exento, `800` = IEPS 8 %.
  IEPS por cuota fija se configura por unidad. IEPS se calcula antes del IVA.
- **Precios con impuestos incluidos por defecto** (`pricesIncludeTax`), desglosando IVA/IEPS
  para el ticket.
- **Caso de uso `CompleteSale`.** Valida turno/usuario, stock, pagos, efectivo y crédito; exige
  autorización de supervisor/administrador por PIN si alguna línea tiene descuento manual; genera
  folio y venta; registra Kardex `OUT_SALE`; actualiza deuda; publica `sale.completed`; todo en una
  unidad de trabajo. La UI captura el descuento por línea en el carrito y lo envía en
  `discountCents` junto con `authorizerUserId`/`authorizerPin`.
- **Idempotencia.** La venta guarda `idempotencyKey`; un reintento devuelve la venta original con
  `replayed: true` sin duplicar stock ni folio.
- **EventBus interno.** Permite futuros plugins (CFDI 4.0, WhatsApp, sincronización) sin
  modificar el checkout.
- **Kardex autoritativo.** Los movimientos de inventario son inmutables; `products.stock` es una
  proyección que se actualiza en la misma transacción. Los ajustes manuales aceptan signo
  (negativo = merma) y nunca dejan stock negativo.
- **CSV RFC 4180.** Importación atómica con validación por fila y exportación reimportable del
  catálogo completo (incluidos inactivos).
- **Fiado y abonos.** El límite de crédito nunca queda por debajo de la deuda; no se da de baja a
  un cliente con adeudo. Los abonos en efectivo exigen turno abierto y generan un `DEPOSIT` con
  `referenceType = 'CUSTOMER_PAYMENT'` para conciliar la caja.
- **Acceso y autorización.** Login por usuario activo + PIN (4–6 dígitos) con PBKDF2-SHA256
  (120 000 iteraciones, sal de 16 bytes, comparación en tiempo constante), bloqueo de 5 minutos
  tras 5 fallos persistido por intento, y `assertRole` dentro de cada caso de uso. Los retiros,
  gastos y descuentos manuales exigen PIN de supervisor/administrador.
- **Turnos y cortes.** Apertura con fondo, movimientos inmutables (`OPENING`, `WITHDRAWAL`,
  `DEPOSIT`, `EXPENSE`), corte X de solo lectura y corte Z con conteo ciego. El efectivo esperado
  es `fondo + ventas en efectivo + depósitos − retiros − gastos`; la diferencia se calcula contra
  el conteo declarado.
- **Reportes y respaldos.** El reporte agrega solo ventas `COMPLETED` en rango inclusivo con
  costo histórico y utilidad estimada. La configuración y los respaldos son solo `ADMIN`. El
  respaldo se cifra con AES-256-GCM y clave derivada PBKDF2-HMAC-SHA256 (600 000 iteraciones,
  sal aleatoria de 16 bytes, IV de 12 bytes, AAD con formato/contexto/`exportedAt`/parámetros)
  usando WebCrypto en todos los modos; la contraseña (8–200 caracteres) es obligatoria al crear
  y no se guarda ni se audita. El sobre interoperable `cajati-pos-sqlite-backup` v2 (JSON con
  `encrypted`, límite de 20M caracteres / 64 MiB decodificados) se comparte entre Tauri y web;
  los sobres legacy v1 sin cifrar siguen siendo restaurables. En Tauri, `TauriBackupService`
  invoca `create_database_backup` (`VACUUM INTO` + `PRAGMA integrity_check`), cifra el snapshot
  en TS y, al restaurar, descifra y re-envuelve como v1 para que Rust revalide integridad, esquema
  y administrador activo. En web OPFS, `WebBackupService` exporta/importa mediante el worker,
  descifra en TS y valida el snapshot en una conexión `:memory:` con `sqlite3_deserialize` de
  solo lectura, `PRAGMA integrity_check`, las 13 tablas requeridas y un `ADMIN` activo. En
  `?demo=1` el respaldo `cajati-pos-backup` v2 cifra el JSON del estado en memoria y lo valida
  con un esquema Zod completo por entidad y fechas válidas. Si un navegador persistente cae a
  memoria sin OPFS se usa `UnavailableBackupService` (`BACKUP_NOT_AVAILABLE` y controles
  deshabilitados).
- **Persistencia por plataforma y bootstrap asíncrono.** `bootstrapApp()` en
  `src/ui/composition-root.ts` elige el backend: en Tauri `openTauriDatabase()` sobre
  `cajati.sqlite`; en navegador `openWebDatabase()` con SQLite Wasm en un worker que usa
  `OpfsDb` (si hay `SharedArrayBuffer`), `OpfsWlDb` (si hay `Atomics.waitAsync`) o `:memory:` con
  aviso visible; `?demo=1` o `forceMemory` usa el seed demo en memoria. `appContainer` es un Proxy
  perezoso para conservar los imports existentes sin tocar cada llamada. Los fallos del backend
  persistente se propagan a la pantalla de error segura y nunca caen en silencio a memoria.
- **Sesión de UI sanitizada.** `AuthenticateUser`/`CreateFirstAdmin` conservan el contrato de
  dominio (`User`), pero la frontera de UI mapea con `toSessionUser` a `SessionUser`
  (`id`, `name`, `role`, `active`) y `useSessionStore` guarda solo esa vista, sin `pinHash`,
  intentos fallidos ni bloqueo. Tras restaurar un respaldo, `SettingsPage` recarga la
  configuración, limpia el formulario y el carrito/resumen, relee el actor y su rol; si ya no
  existe o está inactivo cierra sesión, y si sigue activo actualiza la sesión y recalcula el
  turno abierto. La cabecera POS rehidrata los contadores del turno (`VENTAS`, `VENDIDO`,
  `PROMEDIO`) desde `GetShiftSummary` mediante `refreshActiveShift` al iniciar sesión, recargar
  y restaurar respaldo, y los reinicia con `resetShiftSummary` al abrir turno o cerrar sesión.
- **Primer administrador.** `CreateFirstAdmin` solo se permite cuando no existe ningún usuario
  (guardia dentro de la unidad de trabajo), valida nombre y PIN con Zod, hashea con
  PBKDF2-SHA256 y audita `USER_CREATE` con `bootstrap: true`. La UI muestra `SetupScreen` antes
  del login cuando `setupRequired` es verdadero; no depende de un rol previo.

### Base de datos

- Esquema Drizzle: `src/infrastructure/database/schema.ts` (13 tablas: usuarios, categorías,
  productos, clientes, pagos de clientes, turnos, ventas, líneas, pagos de venta, movimientos de
  inventario, movimientos de caja, configuración y auditoría).
- Migración generada: `src/infrastructure/database/migrations/0000_great_blockbuster.sql`
  (copia para Tauri en `src-tauri/migrations/0000_initial.sql`, ejecutada por
  `src-tauri/src/db/migrations.rs` al abrir el pool o reconocida como línea base si la base ya
  tiene las tablas y la fila de migración).
- Cambios de esquema: `npm run db:generate` (nunca editar migraciones ya liberadas).
- **Navegador (SQLite Wasm):** `src/infrastructure/database/web/sqlite-worker.ts` usa la API OO1
  de `@sqlite.org/sqlite-wasm@3.55.0-build1` dentro de un Web Worker sobre `/cajati.sqlite` en
  OPFS. Todas las sentencias de la app pasan por la misma conexión del worker, así el
  `BEGIN IMMEDIATE`/`COMMIT` de `DrizzleCheckoutUnitOfWork` es atómico. No se usa WAL porque el
  VFS de OPFS no lo soporta. Las migraciones se aplican en el worker desde el SQL importado con
  `?raw`, separando por `--> statement-breakpoint`, y se registran con `PRAGMA user_version`; una
  base preexistente con tablas y versión 0 se marca como línea base aplicada. Si el worker cae a
  `:memory:`, `bootstrapApp()` marca `volatile: true` y muestra un aviso; un fallo de apertura se
  propaga a la UI.
- `vite.config.ts` define `Cross-Origin-Opener-Policy` y `Cross-Origin-Embedder-Policy` para
  habilitar `SharedArrayBuffer`, excluye `@sqlite.org/sqlite-wasm` de `optimizeDeps` y emite el
  worker en formato ES junto con el `.wasm` y el proxy OPFS.
- El adaptador `src/infrastructure/database/client.ts` traduce las filas-objeto devueltas por
  los comandos Rust (`execute_statement` y la sesión transaccional) a arreglos posicionales para
  `drizzle-orm/sqlite-proxy` (y expone `createDrizzleProxy` para el worker web).
- En `DrizzleProductRepository` la columna `categories.name` del join se aliasa como
  `category_name` en las cuatro consultas de producto: ambos adaptadores SQLite devuelven filas
  como objetos y sin el alias `products.name` y `categories.name` colisionaban, haciendo que la
  UI mostrara el nombre de la categoría como nombre del producto.
- Transacciones nativas: `src-tauri/src/db.rs` abre `cajati.sqlite` en `<app_config_dir>` con
  `PRAGMA journal_mode = WAL`, `foreign_keys = ON` y `busy_timeout`, ejecuta migraciones y es el
  único pool SQLite de la app (se eliminó `tauri-plugin-sql`). Expone `execute_statement`
  (autocommit), `execute_transaction` (lote) y una sesión interactiva (`begin_transaction`,
  `execute_transaction_statement`, `commit_transaction`, `rollback_transaction`) que mantiene una
  sola conexión con `BEGIN IMMEDIATE`. `TauriTransactionRunner`
  (`src/infrastructure/database/transactions.ts`) conecta esa sesión al proxy de Drizzle, por lo
  que las lecturas dentro del unit of work ven sus propias escrituras sin confirmar.
- Respaldo nativo: `create_database_backup` toma un snapshot consistente con `VACUUM INTO`
  (incluye WAL), verifica integridad y devuelve un sobre JSON/base64 v1 en memoria;
  `TauriBackupService` lo cifra a v2 antes de descargarlo. `restore_database_backup` recibe el
  sobre v1 re-envuelto por TypeScript tras descifrar el v2 (o el v1 legacy tal cual), valida el
  sobre, escribe el archivo temporal, ejecuta `PRAGMA integrity_check`, exige las 13 tablas y al
  menos un `ADMIN` activo, rechaza si hay una transacción interactiva abierta, cierra el pool,
  aparta el archivo previo, limpia `-wal`/`-shm`, coloca el snapshot, reabre y revierte el
  intercambio si la apertura falla. Los errores devueltos a la UI son códigos estáticos sin rutas
  ni stack; `TauriBackupService` los traduce a `AppError`.
- Respaldo web OPFS: las peticiones `export`/`import` del worker se encolan en una cola
  serializada para no intercalarse con transacciones en curso. La exportación usa
  `sqlite3_js_db_export` y `WebBackupService` cifra los bytes en v2; la importación descifra v2
  (o acepta v1) en TS y valida los bytes en una conexión `:memory:` aislada (`sqlite3_deserialize`
  en modo solo lectura, `PRAGMA integrity_check`, 13 tablas de la app y `ADMIN` activo), exporta
  los bytes previos, cierra la conexión activa, reemplaza el archivo OPFS con
  `OpfsDb.importDb`/`OpfsWlDb.importDb`, reabre y reaplica migraciones; si algo falla restaura los
  bytes previos y devuelve un código estático. La criptografía está en
  `src/infrastructure/backup/backup-crypto.ts`; el sobre v2/v1 y su parseo en
  `src/infrastructure/backup/sqlite-backup-envelope.ts`; el servicio en
  `src/infrastructure/backup/web-backup-service.ts`; la validación en
  `src/infrastructure/database/web/web-backup-validation.ts`.

### Seguridad

- Validación Zod en todos los límites de entrada de los casos de uso.
- Autorización por rol y estado activo dentro de los casos de uso (no solo en la UI); los roles se
  releen desde la base en cada operación. `CompleteSale` exige autorización de
  supervisor/administrador con PIN si hay descuento manual en alguna línea y audita
  `SALE_DISCOUNT_AUTHORIZED`; `ListCustomerPayments` exige `actorUserId` y autoriza solo a
  usuarios activos de cualquier rol (`ALL_ROLES`); `CompleteSale` rechaza con `CUSTOMER_INACTIVE`
  toda venta con porción a crédito sobre un cliente inactivo.
- Respaldo cifrado: la contraseña (8–200 caracteres) no se persiste ni aparece en auditoría; AES-
  256-GCM autentica los metadatos del sobre como AAD, se rechazan algoritmos/iteraciones no
  soportados y entradas base64 fuera de límites, y un descifrado fallido no distingue entre
  contraseña incorrecta y archivo alterado. Los respaldos legacy v1 sin cifrar siguen siendo
  restaurables y deben tratarse como material sensible.
- La sesión de UI se sanitiza en la frontera (`SessionUser`, sin hashes de PIN) y se refresca tras
  restaurar un respaldo, recalculando turno activo o cerrando sesión si el actor restaurado ya no
  existe o está inactivo.
- PIN nunca almacenado en claro: hash PBKDF2-SHA256 con sal aleatoria y verificación en tiempo
  constante; intentos fallidos y bloqueos auditados sin incluir el PIN.
- Auditoría de accesos, autorizaciones, altas/ediciones de usuarios, inventario, clientes,
  abonos, configuración, respaldos y operaciones de caja/venta.
- Sin SQL concatenado, sin secretos en el repositorio y con CSP definida en `tauri.conf.json`.
- Capabilities de Tauri limitadas a `core:default` (`src-tauri/capabilities/default.json`); los
  comandos SQL propios de la app se registran en el binario y no requieren permisos de plugin.
- Primer administrador protegido por la guardia de cero usuarios dentro de la transacción y
  auditado una sola vez; la UI de configuración inicial no está disponible una vez creado un
  usuario.
- Los errores de negocio usan códigos estables (`AppErrorCode`) y no exponen rutas ni stack. Los
  fallos del backend persistente tampoco caen silenciosamente a memoria: la pantalla de error
  muestra un mensaje seguro y el detalle queda en consola.
- En web, COOP/COEP aíslan el contexto para `SharedArrayBuffer`; OPFS requiere contexto seguro.

## Pruebas

```bash
npm test
```

Estado actual: **158 pruebas en verde** en 20 archivos (`npm test`), más **14 pruebas Rust** en
verde (`cargo test --lib`) y el smoke E2E web OPFS automatizado (`npm run test:e2e`). Cubren:

- IVA 16 %, tasa 0 %, exento, precios con y sin impuestos incluidos.
- IEPS porcentual y por cuota fija, calculado antes del IVA.
- Granel (`0.250 kg`), descuentos y cuadratura de centavos.
- Venta en efectivo con cambio, pago mixto y crédito con actualización/rollback de deuda.
- Stock insuficiente, turno cerrado, turno ajeno, usuario inactivo e idempotencia.
- Apertura de turno, turno duplicado, retiros/depósitos/gastos, autorización de supervisor por
  PIN, efectivo insuficiente y motivo obligatorio en gastos; cortes X/Z.
- Usuarios: login PIN, bloqueo tras 5 fallos, permisos de administrador, unicidad de nombres,
  autodesactivación, último administrador, restablecimiento de PIN y autorización de supervisor.
- Primer administrador: alta permitida solo en instalación sin usuarios, hash PBKDF2, auditoría
  `USER_CREATE` con `bootstrap: true`, rechazo cuando ya existen usuarios y validación de PIN.
- Inventario: permisos, categorías reutilizadas, identidades únicas, Kardex, mermas, stock
  negativo, granel, CSV atómico y round-trip.
- Clientes: validación fiscal, límite contra deuda, baja con adeudo, abonos en efectivo con
  `DEPOSIT`, abonos sin turno, historial ordenado y venta a crédito; historial autorizado para
  cualquier rol activo y rechazo de actores inexistentes/inactivos/rol inválido; venta a crédito
  con cliente inactivo rechazada con `CUSTOMER_INACTIVE` (efectivo permitido).
- Reportes: agregados, impuestos, utilidad, pagos, top productos, stock bajo, roles y rango.
- Configuración y respaldos: permisos, normalización de RFC, conservación de pie de ticket,
  sobre/versión, validación de contraseña (8–200 caracteres), restauración con fechas revividas,
  rechazo de respaldos inválidos (incluido respaldo sin administrador activo, entidades con
  importes/fechas/roles inválidos y colecciones mal formadas) sin modificar el estado y
  auditoría; respaldo nativo Tauri con mapeo de errores estáticos sin filtrar rutas; cifrado
  AES-256-GCM/PBKDF2-HMAC-SHA256 con sal/IV aleatorios y round-trip; rechazo de contraseña
  ausente (`BACKUP_PASSPHRASE_REQUIRED`), incorrecta o contenido alterado
  (`INVALID_BACKUP_PASSPHRASE`) y lectura de sobres legacy v1 sin cifrar.
- Respaldo web OPFS: sobre JSON/base64 v2 cifrado y legacy v1, parseo estricto y límites de
  tamaño, validación SQLite Wasm real de integridad/esquema/administrador activo, mapeo a
  `INVALID_BACKUP`/`BACKUP_RESTORE_FAILED`/`BACKUP_NOT_AVAILABLE`/`BACKUP_CREATE_FAILED`/
  `BACKUP_PASSPHRASE_REQUIRED`/`INVALID_BACKUP_PASSPHRASE` y round-trip del cliente RPC
  `exportDatabase`/`importDatabase`.
- Sesión UI: `toSessionUser` elimina `pinHash` y campos de bloqueo, `setUser` sanitiza aunque
  llegue un objeto con campos extra y limpia el turno al iniciar/cerrar sesión.
- Repositorios Drizzle con SQLite real (`node:sqlite`): regresión del join de producto que
  verifica que `products.name` no se sobrescribe con `categories.name` aliasado como
  `category_name`.
- Resumen de cabecera POS y descuentos (`src/ui/store/pos-store.test.ts`): hidratación de contadores
  desde `GetShiftSummary`, acumulación tras cobrar y reinicio al abrir turno o cerrar sesión;
  descuento manual por línea con clamp al bruto de la línea y ajuste al cambiar cantidad.
- SQLite Wasm web: plan de migraciones (base nueva, base existente, versión aplicada, separación
  por `--> statement-breakpoint`) y cliente RPC del worker (apertura, consultas, errores, cierre,
  exportación e importación).
- Adaptador transaccional nativo: lote atómico, sesión interactiva, enrutamiento de lecturas y
  escrituras por la misma conexión, rollback ante fallo, serialización de units of work y
  fallback del proxy; comando `execute_statement` de autocommit.
- Puente Rust (`cargo test --lib`): migración idempotente, pragmas WAL/foreign_keys, binding
  parametrizado sin inyección SQL, decodificación tipada y NULL, transacción interactiva con
  rollback y persistencia al reabrir, barrido de sesiones abandonadas, respaldo/restauración
  round-trip incluyendo escrituras WAL, rechazo de sobres inválidos/corruptos/esquema ajeno/sin
  administrador activo y bloqueo de restauración con transacción abierta.
- Smoke E2E web OPFS automatizado (`scripts/e2e-smoke.mjs`, `npm run test:e2e`): en Chrome/Edge
  headless real con `SharedArrayBuffer`/WebCrypto valida el archivo `cajati.sqlite` en OPFS,
  primer administrador, supervisor, producto con stock vía Kardex, apertura de turno, venta con
  descuento manual (rechazo de PIN incorrecto y éxito con PIN correcto, ticket con descuento y
  total $17.50), descarga de respaldo v2 cifrado sin texto plano sensible, rechazo de respaldo
  alterado/sin contraseña/contraseña incorrecta sin tocar el estado, restauración que elimina un
  producto temporal, y persistencia tras recarga (login, turno abierto, catálogo restaurado y
  resumen del turno). No forma parte de `npm test` porque requiere build web y navegador local.

Las especificaciones de aceptación están en [`specs/`](specs/).

## Limitaciones y bloqueos actuales

1. **Persistencia y demo.** La app web es persistente por defecto (SQLite Wasm + OPFS) y la
   app Tauri usa SQLite nativo. Solo `?demo=1` (o `forceMemory`) usa el seed en memoria y
   reinicia ventas, usuarios, configuración y bloqueos al recargar. Si el navegador no expone
   OPFS, el worker usa SQLite en `:memory:` y la UI muestra un aviso de volatilidad; sin cabeceras
   COOP/COEP el VFS puede ser `opfs-wl` (requiere `Atomics.waitAsync`) o memoria.
2. **Bridge nativo verificado localmente.** El bridge Rust compila y pasa `cargo test --lib` (14
   pruebas), `npm run tauri build -- --debug --no-bundle` y el arranque del ejecutable crea
   `cajati.sqlite` en WAL con `PRAGMA integrity_check = ok` y la migración versión 1 aplicada.
   El flujo web OPFS ya cuenta con smoke E2E automatizado; queda validar el flujo completo de UI
   en la app Tauri de escritorio/móvil (incluido empaquetado/instalador) y envolver en la unidad
   de trabajo cualquier escritura que aún ocurra fuera de ella.
3. **Respaldo cifrado v2 (sin firma separada ni copia directa).** Tauri, web OPFS y demo generan
   sobres JSON `cajati-pos-sqlite-backup`/`cajati-pos-backup` v2 cifrados con AES-256-GCM y clave
   PBKDF2-HMAC-SHA256 (600 000 iteraciones, sal 16 B, IV 12 B, AAD de metadatos) con contraseña
   obligatoria de 8–200 caracteres; los legacy v1 sin cifrar siguen siendo restaurables. Antes de
   reemplazar se valida formato/tamaño, descifrado autenticado, integridad, las 13 tablas y un
   administrador activo (en demo, Zod completo). La contraseña no se guarda ni se audita y no hay
   recuperación si se olvida; no hay firma digital separada, copia directa a USB, diálogo nativo,
   respaldos programados ni restauración selectiva. En web el snapshot OPFS se valida en memoria y
   el rollback restaura los bytes previos si falla el intercambio; el flujo real en navegador con
   OPFS quedó automatizado en `npm run test:e2e` (Chrome/Edge headless), fuera de `npm test` por
   requerir navegador/build. En `?demo=1` el respaldo se pierde al recargar.
4. **Ingreso solo con PIN.** No hay inicio de sesión con contraseña (la columna `password_hash`
   existe sin uso), autocambio de PIN, bloqueo por inactividad ni revocación en tiempo real de la
   sesión de UI: un cambio de rol/desactivación se rechaza en el siguiente caso de uso, y la UI
   conserva un `SessionUser` sanitizado que solo se refresca al iniciar sesión o tras restaurar
   un respaldo, no ante cambios hechos por otro usuario/dispositivo. La sesión de UI tampoco se
   persiste al recargar.
5. **Descuentos manuales y cancelación (actualizado 2026-12-16).** La UI de cobro captura
   descuentos manuales por línea en `CartPanel` (con clamp al bruto de la línea) y `PaymentModal`
   exige seleccionar un supervisor/administrador activo e ingresar PIN 4–6 dígitos; `CompleteSale`
   autoriza, audita y valida en servidor. No hay cancelación/anulación de ventas (`CancelSale`) ni
   devolución de ítems; dar de baja productos o clientes no se puede revertir desde la UI; no hay
   comprobante impreso de abono; la importación/exportación es CSV (sin `.xlsx`).
6. **Ticket e impresión.** La impresión usa `window.print()` (58/80 mm vía CSS); no hay ESC/POS
   nativo ni PDF/WhatsApp. Las líneas de venta no guardan la unidad del producto; el recibo la
   consulta del catálogo. Los cortes X/Z reutilizan el mismo mecanismo.
7. **Fuera de este MVP:** tickets pausados, cancelaciones/devoluciones, arqueo por denominaciones,
   exportación de reportes/cortes, facturación CFDI 4.0, terminales de pago, impuestos
   configurables desde UI y sincronización remota/multisucursal.

## Documentación

- [`cajati-pos-sdd-spec.md`](cajati-pos-sdd-spec.md) — especificación SDD del producto.
- [`specs/001-pos-checkout.md`](specs/001-pos-checkout.md) — spec del flujo de cobro.
- [`specs/002-cash-shifts.md`](specs/002-cash-shifts.md) — spec de control de caja y turnos.
- [`specs/003-inventory.md`](specs/003-inventory.md) — spec de catálogo, Kardex y CSV.
- [`specs/004-customers-credit.md`](specs/004-customers-credit.md) — spec de clientes, fiado y abonos.
- [`specs/005-users-pin-roles.md`](specs/005-users-pin-roles.md) — spec de usuarios, PIN, roles y autorización.
- [`specs/006-reports-settings-backup.md`](specs/006-reports-settings-backup.md) — spec de reportes, configuración y respaldos.
- [`AGENTS.md`](AGENTS.md) — estándares de ingeniería para agentes.
