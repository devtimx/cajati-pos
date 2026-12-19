# CajaTi POS

> Documentación técnica detallada. Para la vista general del proyecto, consulta [README.md](README.md).

Punto de venta **local-first** para comercio minorista en México, hecho por **DevTiMx**.
Construido con React 19, TypeScript, Tauri v2, Drizzle ORM y SQLite bajo arquitectura hexagonal.

> **Estado:** MVP v0.2 cerrado — módulos 1 a 6 funcionales y specs `001`–`006` cerradas y
> aprobadas. Persistencia SQLite local-first: SQLite Wasm + OPFS en navegador y SQLite nativo en
> Tauri mediante un puente Rust verificado (compilación, pruebas, ejecutable y migraciones). Incluye
> cobro atómico e idempotente, descuentos manuales por línea y globales del ticket con autorización
> por PIN, cancelación total de ventas (incluidos turnos cerrados/ajenos desde el turno abierto
> propio) y devoluciones parciales con Kardex, reversión de deuda y reembolsos por método; control
> de caja y turnos conciliados; catálogo/inventario (Kardex y CSV) con reactivación; clientes con
> fiado/abonos, reactivación y comprobante de abono; usuarios/roles con PIN o contraseña opcional,
> bloqueo compartido, cambio propio y auto-bloqueo; reportes con CSV; configuración del negocio;
> asistente de primer administrador; y respaldo/restauración cifrado v3 (AES-256-GCM con llave
> envuelta por contraseña y código de recuperación; lee v2 con contraseña y v1 sin cifrar) con firma
> separada `.sig` v2 Ed25519 y recordatorio local. El guardado/lectura usa diálogo nativo en Tauri
> (escritorio y Android SAF) y descarga/input en navegador. `?demo=1` conserva la demo con seed en
> memoria. El CI (`.github/workflows/ci.yml`) es **opcional y no bloqueante**; su ejecución en
> GitHub Actions se da por cerrada. Validaciones locales: `npm test` (214 pruebas/23 archivos),
> `cargo test --lib` (14), smoke E2E web OPFS (`npm run test:e2e`), smoke Tauri de escritorio
> (`scripts/tauri-smoke.mjs`) y revalidación nativa de escritorio del respaldo v3/Ed25519
> (2026-12-19, 73 aserciones). Consulta
> [Limitaciones y bloqueos](#limitaciones-y-bloqueos-actuales) y
> [Fases futuras](#fases-futuras-pendiente-de-decisión).

## Stack

| Capa | Tecnología |
| --- | --- |
| UI | React 19, TypeScript estricto, Tailwind CSS v4, Zustand, lucide-react |
| Dominio | TypeScript puro (sin React, Tauri ni SQL) |
| Validación | Zod |
| Persistencia | Drizzle ORM + SQLite nativo en Tauri (puente Rust: pool único, migraciones, transacciones y respaldo), SQLite Wasm 3.55 + OPFS en navegador y adaptador en memoria para demo/pruebas |
| Seguridad | WebCrypto: PBKDF2-SHA256 para PIN y contraseña, AES-256-GCM con DEK envuelta por contraseña/código de recuperación (PBKDF2-HMAC-SHA256) para respaldos v3 y firma separada `.sig` v2 Ed25519 (compatible con `.sig` v1 HMAC-SHA256); autorización por rol en casos de uso |
| Escritorio / móvil | Tauri v2 con `plugin-dialog` y `plugin-fs` para guardado/lectura nativa; empaquetado MSI/NSIS en Windows y APK debug Android v3/Ed25519 compilada el 2026-12-19 (validación SAF manual previa en emulador API 37 con el build v2/HMAC; repetición con v3/Ed25519 como verificación manual opcional) |
| Pruebas | Vitest, `cargo test`, smoke E2E web con `playwright-core` (Chrome/Edge/Chromium) y smoke Tauri de escritorio vía WebView2 CDP |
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
npm run tauri -- build --debug --no-bundle  # ejecutable debug para smoke Tauri
node scripts/tauri-smoke.mjs               # requiere el ejecutable debug; TAURI_SMOKE_ALLOW_RESET=1 para reiniciar datos de prueba
npm run tauri -- build                     # instaladores MSI/NSIS en src-tauri/target/release/bundle/
```

El smoke Tauri de escritorio (`scripts/tauri-smoke.mjs`) lanza el ejecutable con depuración remota
de WebView2, recorre configuración inicial, supervisor, producto/Kardex, turno, venta con
descuento manual/global y PIN, cancelación total con PIN, y reinicia el proceso para verificar la
persistencia en SQLite nativo; se re-ejecutó en verde el 2026-12-19 sobre el build actual. La
revalidación nativa de escritorio del respaldo v3/Ed25519 (2026-12-19, 73 aserciones) cubrió el
sobre v3, `.sig` v2 Ed25519, código de recuperación, rechazos sin alterar estado, restauración con
código normalizado + `.sig` y con contraseña, e inspección final de SQLite nativo (16 tablas de app
+ `_sqlx_migrations`, integridad y llaves foráneas). La validación manual Android SAF documentada
(2026-12-17) corresponde al build v2/HMAC previo; repetirla con el build v3/Ed25519 no está
automatizada y es una verificación manual opcional. El CI (`.github/workflows/ci.yml`) es opcional
y no bloqueante, con su ejecución en GitHub Actions dada por cerrada; las pruebas y builds pueden
ejecutarse localmente con los comandos anteriores.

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
tras 5 intentos fallidos la cuenta se bloquea 5 minutos. La contraseña es opcional (se guarda
hasheada con el mismo `PinHasher`, nunca en claro) y comparte el contador de bloqueo con el PIN.

### Navegación y módulos

La barra lateral separa **Caja** (venta), **Inventario**, **Turnos** (control de caja),
**Clientes**, **Reportes**, **Ajustes** y **Usuarios** (solo visible para `ADMIN`). Los módulos
restringidos muestran "Acceso restringido" cuando el rol de la sesión no tiene permiso, y cada
caso de uso vuelve a validar el rol contra la base.

- **Caja:** escaneo/búsqueda, carrito con descuento manual por línea (limitado al importe bruto de
  la línea) y descuento global del ticket con atajos predefinidos de 5 %, 10 %, 15 % y 20 % o
  importe manual (limitado al bruto menos descuentos manuales); el reparto global se hace por
  mayor residuo con aritmética entera antes de impuestos. Pago mixto, venta a crédito con cliente
  y ticket imprimible (la unidad de cada línea se guarda en `sale_items`). Si el ticket tiene
  descuento manual o global, el cobro exige seleccionar un supervisor o administrador activo e
  ingresar su PIN (4–6 dígitos); un PIN incorrecto se rechaza con mensaje seguro y el intento
  fallido queda auditado. Sin turno abierto del usuario, el cobro y `F1` quedan bloqueados.
- **Turnos:** apertura con fondo, depósitos, retiros y gastos (con autorización de supervisor o
  administrador por PIN), corte X, cierre Z con conteo ciego, resumen de efectivo esperado y
  **Ventas del turno**: lista las ventas del turno (más reciente primero), permite buscar por
  folio cualquier venta completada (incluidos turnos cerrados/ajenos) y abrir su detalle para
  **Cancelar venta** totalmente o **Devolver productos** parcialmente (motivo ≥3 caracteres y PIN
  de supervisor/administrador; cantidades limitadas a lo aún no devuelto). La devolución parcial
  (`ReturnSale`) guarda `sale_returns`/`sale_return_items`/`sale_return_payments`, prorratea
  importes e impuestos por cantidad acumulada con enteros, asigna el reembolso proporcionalmente
  por método (mayor residuo), devuelve stock inventariable con Kardex `RETURN`
  (`referenceType = 'SALE_RETURN'`), reduce la deuda por la porción `CREDIT` con piso 0, valida el
  efectivo disponible para la porción `CASH`, registra un movimiento `SALE_REFUND` si hubo
  efectivo y audita `SALE_RETURNED`. La cancelación total (`CancelSale`) devuelve stock, revierte
  deuda y reembolsa efectivo validado; si la venta pertenece al turno actual agrega un movimiento
  informativo `SALE_CANCEL` (la venta `CANCELLED` ya no suma en caja, así que no se resta dos
  veces), y si pertenece a otro turno cerrado/ajeno registra `SALE_REFUND` y
  `cancelledInShiftId` en el turno abierto propio. Una venta con devoluciones parciales ya no se
  puede cancelar totalmente (`SALE_NOT_CANCELLABLE`); cualquier operación exige turno abierto
  propio. El resumen de turno y el corte X separan devoluciones netas y reembolsos de efectivo, y
  el corte X exporta CSV (`shiftSummaryToCsv`). El efectivo esperado es
  `fondo + ventas en efectivo netas + depósitos − retiros − gastos − SALE_REFUND`.
- **Inventario:** alta/edición/baja lógica y **reactivación** (solo `ADMIN`, auditoría
  `PRODUCT_REACTIVATE`, marca `syncStatus = 'PENDING'`) de productos, ajustes de Kardex (entrada,
  merma/ajuste, devolución), importación CSV atómica y exportación CSV con diálogo nativo de
  guardado en Tauri o descarga en navegador; si se cancela el diálogo se avisa sin mostrar éxito
  falso; escritura solo `ADMIN`.
- **Clientes:** directorio con RFC/régimen/CP, límite de crédito y deuda; alta/edición/baja
  (`ADMIN`/`SUPERVISOR`) y reactivación (`ADMIN`/`SUPERVISOR`, auditoría `CUSTOMER_REACTIVATE`);
  abonos para cualquier usuario activo (en efectivo requieren turno abierto y generan un
  movimiento `DEPOSIT`) con historial de abonos y comprobante imprimible de abono.
- **Reportes** (`ADMIN`/`SUPERVISOR`): presets Hoy/Ayer/7 días/Este mes y rango personalizado;
  ventas brutas/netas (descontando devoluciones), impuestos, costo, utilidad estimada, ticket
  promedio, pagos por método, devoluciones, top 10 productos, stock bajo y exportación CSV
  (`salesReportToCsv`) con el mismo manejo honesto de cancelación/error.
- **Ajustes** (`ADMIN`): datos del negocio (nombre, RFC, dirección, teléfono, pie de ticket) y
  respaldo/restauración cifrado v3 con firma separada `.sig` v2 Ed25519. Al crear el respaldo se
  pide una contraseña (8–200 caracteres, con confirmación); se genera una DEK aleatoria de 32
  bytes que cifra el contenido con AES-256-GCM y se envuelve por separado con una KEK derivada de
  la contraseña y otra derivada de un código de recuperación de 32 símbolos mostrado una sola vez
  (PBKDF2-HMAC-SHA256, 600 000 iteraciones, sal/IV propios y AAD de contexto). En Tauri se parte de
  una copia verificada de `cajati.sqlite` (`VACUUM INTO` + `PRAGMA integrity_check`), en web OPFS
  se exporta SQLite Wasm y en `?demo=1` se cifra el JSON del estado en memoria
  (`cajati-pos-backup` v3). El archivo `.sig` v2 (`cajati-pos-backup-signature`) usa un par
  Ed25519 efímero: incrusta `publicKey` (32 B), `fingerprint` SHA-256, `contentSha256` y la firma
  sobre `${contexto}|${signedAt}|${contenido}`; se verifica sin contraseña antes de descifrar o
  reemplazar, y rechaza alteraciones con `INVALID_BACKUP_SIGNATURE`. Siguen siendo legibles los
  respaldos v2 (contraseña) y v1 (sin cifrar), y las firmas `.sig` v1 HMAC-SHA256. En la
  restauración se captura contraseña **o** código de recuperación (se normalizan espacios,
  guiones y mayúsculas; formato inválido → `INVALID_BACKUP_RECOVERY_CODE`); la UI conserva los
  labels existentes y nunca registra la contraseña ni el código. El código de recuperación se
  muestra una sola vez con botón de copiar/ocultar y no se guarda en el dispositivo. Un panel de
  **Respaldo programado** guarda solo la frecuencia (Desactivado/Diario/Semanal/Mensual) y la
  fecha del último respaldo en `localStorage`; cuando vence muestra un recordatorio y el
  administrador descarga el respaldo capturando la contraseña en ese momento (decisión deliberada
  para no almacenar secretos ni escribir archivos sin diálogo). Antes de reemplazar se valida
  tamaño, autenticación/descifrado, integridad, las 16 tablas y un administrador activo (en demo,
  estado completo con Zod). Si el navegador cae a SQLite en memoria sin OPFS, los controles se
  deshabilitan con `BACKUP_NOT_AVAILABLE`.
- **Usuarios** (`ADMIN`): alta con PIN inicial y contraseña opcional (con confirmación y política
  de 8–128 caracteres, al menos una letra y un número), edición de nombre/rol/estado,
  desactivación y reactivación, restablecimiento de PIN y de contraseña (limpia bloqueos) y
  visualización de bloqueos por intentos fallidos.
- **Sesión y cuenta propia:** login por defecto con PIN; los usuarios con contraseña pueden
  alternar a “Usar contraseña”, que comparte el contador de bloqueo con el PIN. “Mi cuenta” en la
  barra lateral permite cambiar el PIN propio (verificando el PIN actual), crear/cambiar la
  contraseña propia (misma verificación) y muestra si existe contraseña. La sesión se bloquea
  automáticamente tras 15 minutos de inactividad, se revalida cada 60 s y al recuperar foco o
  visibilidad (si el usuario fue desactivado/eliminado cierra sesión y avisa en login), sin perder
  el turno activo mientras siga siendo válido.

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
│  │                           # turnos, inventario, devoluciones, reportes, PIN, contraseña y autorización
│  ├─ ports/                   # repositorios, reloj/ID, EventBus, PinHasher, BackupService
│  ├─ events/                  # bus de eventos en memoria
│  ├─ validators/              # esquemas Zod de checkout, turnos, usuarios, inventario,
│  │                           # clientes, reportes y configuración
│  └─ use-cases/
│     ├─ checkout/             # CompleteSale (idempotencia, descuentos con PIN), CancelSale/ReturnSale/LookupSale/ListShiftSales
│     ├─ shifts/               # apertura, movimientos, corte X y cierre Z
│     ├─ users/ y security/    # primer administrador, login PIN/contraseña/bloqueo, cambio propio, reset y autorización
│     ├─ inventory/            # productos, reactivación, Kardex, import/export CSV
│     ├─ customers/            # clientes, reactivación, abonos y crédito
│     ├─ reports/              # reporte agregado de ventas (neto de devoluciones)
│     ├─ settings/             # configuración del negocio
│     └─ backup/               # crear y restaurar respaldo v3/v2/v1 con recuperación
├─ infrastructure/             # adaptadores que implementan los puertos
│  ├─ database/                # esquema Drizzle, migraciones SQL, seed demo
│  │  ├─ web/                  # SQLite Wasm en worker, OPFS/memoria, migraciones y cliente RPC
│  │  └─ (Tauri)               # comandos Rust: pool único, transacciones y respaldo
│  ├─ repositories/in-memory/  # unit of work serializado con rollback (demo y pruebas)
│  ├─ repositories/drizzle/    # repositorios SQLite + DrizzleCheckoutUnitOfWork
│  ├─ security/                # WebCryptoPinHasher (PBKDF2-SHA256 para PIN y contraseña)
│  ├─ backup/                  # sobre v3/v2/v1, backup-crypto (DEK+wrap), backup-signature (Ed25519 v2/HMAC v1), respaldo Tauri/web OPFS/demo y no disponible
│  └─ system/                  # reloj del sistema y UUIDv7
├─ ui/                         # React: páginas, componentes, hooks, stores, composition root
│  ├─ modules/                 # auth (login/setup/AccountModal), pos, shifts (incl. ShiftSalesModal/CutXModal), inventory, customers, reports, settings, users
│  ├─ components/              # Sidebar, modales, PaymentReceiptModal, toasts
│  ├─ lib/download.ts          # guardado/lectura nativa Tauri (dialog+fs) y fallback web
│  ├─ BootstrapScreen.tsx      # carga inicial y error seguro de backend
│  ├─ store/                   # sesión (inactividad/revalidación), carrito POS y configuración
src-tauri/                     # shell Tauri v2, puente SQLite Rust, plugins dialog/fs, migraciones, capabilities, icons
scripts/e2e-smoke.mjs          # smoke E2E web OPFS automatizado con navegador real
scripts/tauri-smoke.mjs        # smoke Tauri de escritorio (WebView2 CDP + reinicio/persistencia)
.github/workflows/ci.yml       # CI opcional (no bloqueante; ejecución en GitHub Actions dada por cerrada)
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
  autorización de supervisor/administrador por PIN si hay descuento manual por línea o descuento
  global del ticket (`globalDiscountCents`); genera folio y venta; registra Kardex `OUT_SALE`;
  actualiza deuda; publica `sale.completed`; todo en una unidad de trabajo. El descuento global se
  reparte por línea antes de impuestos con aritmética BigInt y mayor residuo (desempate por orden
  de línea), y `CartTotals` separa descuento manual, global y descuento efectivo. La UI captura
  ambos descuentos y los envía junto con `authorizerUserId`/`authorizerPin`.
- **Cancelación total y devoluciones parciales (`CancelSale`, `ReturnSale`, `LookupSale`).** Toda
  operación exige turno `OPEN` propio, motivo (3–300 caracteres) y PIN de
  supervisor/administrador; la autorización corre en su propia transacción para persistir
  intentos fallidos. `ReturnSale` acepta ventas `COMPLETED` de cualquier turno (incluidos cerrados
  o ajenos) y devuelve cantidades por línea limitadas a lo aún no devuelto; el dominio
  (`src/core/domain/returns.ts`) prorratea subtotal/IVA/IEPS/descuento por cantidad acumulada
  usando milésimas y BigInt con redondeo mitad hacia arriba, y reparte el reembolso por método
  proporcionalmente con mayor residuo. Devuelve stock inventariable con Kardex `RETURN`
  (`referenceType = 'SALE_RETURN'`), reduce deuda de la porción `CREDIT` con piso 0, valida
  efectivo disponible para la porción `CASH`, registra `SALE_REFUND` si hubo efectivo, guarda
  `sale_returns`/`sale_return_items`/`sale_return_payments` y audita `SALE_RETURNED`/`sale.returned`.
  `CancelSale` ya no se limita al turno original: si la venta es del turno actual deja
  `cancelledInShiftId = null` y `SALE_CANCEL` informativo; si es de otro turno registra
  `SALE_REFUND`, `cancelledInShiftId = currentShift.id` y conserva `sale.shiftId` original.
  Bloquea la cancelación total si la venta ya tiene devoluciones parciales
  (`SALE_NOT_CANCELLABLE`). `LookupSale` busca por folio con turno propio abierto y devuelve la
  venta con sus devoluciones para que la UI calcule pendientes. `ListShiftSales` conserva el
  contrato `Sale[]` del turno propio (más reciente primero).
- **Reparto de descuento global.** `PREDEFINED_DISCOUNT_BASIS_POINTS = [500, 1000, 1500, 2000]`
  (5 %, 10 %, 15 %, 20 %). El descuento se aplica sobre `gross - manualDiscount` y nunca excede el
  bruto disponible; la suma de cuotas por línea es exactamente el descuento global solicitado.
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
  `referenceType = 'CUSTOMER_PAYMENT'` para conciliar la caja; la UI abre un comprobante
  imprimible con saldo anterior, abono y saldo restante. Las devoluciones parciales reducen la
  deuda del cliente solo por la porción `CREDIT` del reembolso.
- **Acceso y autorización.** Login por usuario activo + PIN (4–6 dígitos) con PBKDF2-SHA256
  (120 000 iteraciones, sal de 16 bytes, comparación en tiempo constante), bloqueo de 5 minutos
  tras 5 fallos persistido por intento, y `assertRole` dentro de cada caso de uso. La contraseña
  opcional (8–128 caracteres, al menos una letra y un número, sin `trim`) se hashea con el mismo
  `PinHasher` y comparte `failedPinAttempts`/`lockedUntil`; el error de política es
  `INVALID_PASSWORD_FORMAT`. `ChangeOwnPin`/`ChangeOwnPassword` exigen el PIN actual,
  `ResetUserPassword` es solo `ADMIN`, y todos auditan sin guardar secretos. Retiros, gastos,
  descuentos manuales/globales, cancelaciones y devoluciones exigen PIN de
  supervisor/administrador.
- **Turnos y cortes.** Apertura con fondo, movimientos inmutables (`OPENING`, `SALE_CANCEL`,
  `SALE_REFUND`, `WITHDRAWAL`, `DEPOSIT`, `EXPENSE`), corte X de solo lectura y corte Z con conteo
  ciego. El efectivo esperado es
  `fondo + ventas en efectivo netas + depósitos − retiros − gastos − SALE_REFUND`; las ventas
  `CANCELLED` se excluyen de `cashSalesOf` y `SALE_CANCEL` es informativo para no restar el
  reembolso dos veces, mientras `SALE_REFUND` sí resta (devoluciones parciales y cancelaciones de
  otros turnos). `ShiftSummary` incluye `returnsCents`/`refundCashCents` informativos y
  `summarizeShift` netea devoluciones; la UI muestra ventas en efectivo brutas y reembolsos como
  resta separada para conciliar visualmente. La diferencia se calcula contra el conteo declarado.
- **Reportes y respaldos.** El reporte agrega solo ventas `COMPLETED` en rango inclusivo con
  costo histórico y utilidad estimada; las canceladas quedan excluidas y las devoluciones
  (`saleReturns.listBetween`) se netean de ventas/impuestos/pagos con `returnsCents` informativo.
  `GetSalesReport` + `buildSalesReport` y `summarizeShift` comparten fórmulas enteras;
  `salesReportToCsv`/`shiftSummaryToCsv` generan CSV RFC 4180 exportable. La configuración y los
  respaldos son solo `ADMIN`. El respaldo v3 (`cajati-pos-sqlite-backup` / `cajati-pos-backup`)
  usa una DEK aleatoria de 32 bytes que cifra el payload con AES-256-GCM y AAD de contexto; la DEK
  se envuelve por separado con la contraseña (`passphraseWrap`) y con un código de recuperación
  generado (`recoveryWrap`), cada uno con KEK PBKDF2-HMAC-SHA256 (600 000 iteraciones, sal de 16 B,
  IV de 12 B y AAD propio). La contraseña (8–200 caracteres) es obligatoria al crear y no se
  guarda ni audita; el código de recuperación (32 símbolos `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, se
  muestra como 8 grupos de 4 con guiones, se normaliza sin guiones/espacios y en mayúsculas) se
  muestra una sola vez y tampoco se guarda ni audita. Se emite además una firma separada `.sig` v2
  (`cajati-pos-backup-signature`, `Ed25519`): un par efímero firma
  `cajati-pos-backup-signature-v2|signedAt|content` e incrusta `publicKey` raw de 32 B,
  `fingerprint` SHA-256, `contentSha256` y la firma; se verifica sin contraseña y rechaza
  alteraciones con `INVALID_BACKUP_SIGNATURE`. Las firmas `.sig` v1 HMAC-SHA256 siguen siendo
  verificables con la contraseña heredada. Son legibles los sobres v2 con contraseña y v1 sin
  cifrar; límite de 20M caracteres / 64 MiB decodificados. En Tauri, `TauriBackupService` invoca
  `create_database_backup` (`VACUUM INTO` + `PRAGMA integrity_check`), cifra el snapshot en TS y
  genera la firma; al restaurar, verifica la firma si se envió, descifra con contraseña o código
  de recuperación y re-envuelve como v1 para que Rust revalide integridad, esquema (16 tablas) y
  administrador activo. En web OPFS, `WebBackupService` exporta/importa mediante el worker,
  descifra en TS y valida el snapshot en una conexión `:memory:` con `sqlite3_deserialize` de solo
  lectura, `PRAGMA integrity_check`, las 16 tablas requeridas y un `ADMIN` activo. En `?demo=1` el
  respaldo `cajati-pos-backup` v3 cifra el JSON del estado en memoria y lo valida con un esquema
  Zod completo por entidad y fechas válidas (campos nuevos con defaults para retrocompatibilidad).
  Si un navegador persistente cae a memoria sin OPFS se usa `UnavailableBackupService`
  (`BACKUP_NOT_AVAILABLE` y controles deshabilitados). Decisión de respaldo programado/selectivo:
  no se guardan secretos ni se escriben archivos sin diálogo, por lo que “programado” es un
  recordatorio local configurable que muestra cuándo toca y pide la contraseña al descargar; no
  se ofrece restauración selectiva porque rompería integridad referencial y la validación de
  administrador activo.
- **Guardado/lectura de archivos.** `saveTextFile`/`pickTextFile` (`src/ui/lib/download.ts`) usan
  `@tauri-apps/plugin-dialog` (`save`/`open`) + `@tauri-apps/plugin-fs`
  (`writeTextFile`/`readTextFile`) en Tauri (escritorio y Android SAF) y anchor/`input[type=file]`
  en navegador. El resultado distingue `saved` de `cancelled` y los errores de escritura se
  propagan para que la UI nunca muestre un éxito falso al cancelar o fallar el guardado.
- **Persistencia por plataforma y bootstrap asíncrono.** `bootstrapApp()` en
  `src/ui/composition-root.ts` elige el backend: en Tauri `openTauriDatabase()` sobre
  `cajati.sqlite`; en navegador `openWebDatabase()` con SQLite Wasm en un worker que usa
  `OpfsDb` (si hay `SharedArrayBuffer`), `OpfsWlDb` (si hay `Atomics.waitAsync`) o `:memory:` con
  aviso visible; `?demo=1` o `forceMemory` usa el seed demo en memoria. `appContainer` es un Proxy
  perezoso para conservar los imports existentes sin tocar cada llamada. Los fallos del backend
  persistente se propagan a la pantalla de error segura y nunca caen en silencio a memoria.
- **Sesión de UI sanitizada e inactividad.** `AuthenticateUser`/`CreateFirstAdmin` conservan el
  contrato de dominio (`User`), pero la frontera de UI mapea con `toSessionUser` a `SessionUser`
  (`id`, `name`, `role`, `active`) y `useSessionStore` guarda solo esa vista, sin `pinHash`,
  `passwordHash`, intentos fallidos ni bloqueo. El store registra `lastActivityAt` y
  `SESSION_INACTIVITY_LIMIT_MS = 15 min`; `pointerdown`/`keydown`/`touchstart` renuevan actividad
  y un temporizador (15 s) bloquea la sesión al vencer, sin cerrar el turno. `App` revalida el
  usuario cada 60 s y al recuperar foco/visibilidad con `users.findById`; si ya no existe o está
  inactivo cierra sesión y muestra un aviso en `LoginScreen`, si sigue activo actualiza
  identidad/rol con `refreshUser` conservando el turno. Tras restaurar un respaldo,
  `SettingsPage` recarga la configuración, limpia el formulario y el carrito/resumen, relee el
  actor y su rol; si ya no existe o está inactivo cierra sesión, y si sigue activo actualiza la
  sesión y recalcula el turno abierto. La cabecera POS rehidrata los contadores del turno
  (`VENTAS`, `VENDIDO`, `PROMEDIO`) desde `GetShiftSummary` mediante `refreshActiveShift` al
  iniciar sesión, recargar y restaurar respaldo, y los reinicia con `resetShiftSummary` al abrir
  turno o cerrar sesión.
- **Primer administrador.** `CreateFirstAdmin` solo se permite cuando no existe ningún usuario
  (guardia dentro de la unidad de trabajo), valida nombre y PIN con Zod, hashea con
  PBKDF2-SHA256 y audita `USER_CREATE` con `bootstrap: true`. La UI muestra `SetupScreen` antes
  del login cuando `setupRequired` es verdadero; no depende de un rol previo.

### Base de datos

- Esquema Drizzle: `src/infrastructure/database/schema.ts` (16 tablas: usuarios, categorías,
  productos, clientes, pagos de clientes, turnos, ventas, líneas, pagos de venta, devoluciones
  `sale_returns`/`sale_return_items`/`sale_return_payments`, movimientos de inventario,
  movimientos de caja, configuración y auditoría). La migración v2 agrega
  `sales.cancelled_in_shift_id`, `sale_items.unit`, `users.password_hash` y las tres tablas de
  devoluciones; el enum de movimientos de caja incluye `SALE_REFUND`.
- Migraciones generadas: `src/infrastructure/database/migrations/0000_great_blockbuster.sql` y
  `0001_deep_scarecrow.sql` (copias para Tauri en `src-tauri/migrations/0000_initial.sql` y
  `0001_sale_returns.sql`). El worker web y `src-tauri/src/db/migrations.rs` aplican ambas de
  forma incremental e idempotente (v1 y v2), reconociendo una base preexistente como línea base.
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
  que las lecturas dentro del unit of work ven sus propias escrituras sin confirmar. Los
  repositorios Drizzle que escriben timestamps reciben un `Clock` inyectado (`SystemClock` en el
  composition root; `DrizzleCheckoutUnitOfWork(db, transactions?, clock?)` lo propaga) y ya no
  crean fechas con `new Date()` directamente.
- Respaldo nativo: `create_database_backup` toma un snapshot consistente con `VACUUM INTO`
  (incluye WAL), verifica integridad y devuelve un sobre JSON/base64 v1 en memoria;
  `TauriBackupService` lo cifra a v3 y genera la firma separada `.sig` Ed25519 antes de que la UI
  guarde ambos archivos. `restore_database_backup` recibe el sobre v1 re-envuelto por TypeScript
  tras verificar la firma opcional y descifrar v3/v2 con contraseña o código de recuperación (o el
  v1 legacy tal cual), valida el sobre, escribe el archivo temporal, ejecuta
  `PRAGMA integrity_check`, exige las 16 tablas y al menos un `ADMIN` activo, rechaza si hay una
  transacción interactiva abierta, cierra el pool, aparta el archivo previo, limpia
  `-wal`/`-shm`, coloca el snapshot, reabre y revierte el intercambio si la apertura falla. Los
  errores devueltos a la UI son códigos estáticos sin rutas ni stack; `TauriBackupService` los
  traduce a `AppError`.
- Respaldo web OPFS: las peticiones `export`/`import` del worker se encolan en una cola
  serializada para no intercalarse con transacciones en curso. La exportación usa
  `sqlite3_js_db_export` y `WebBackupService` cifra los bytes en v3 y firma; la importación
  verifica la firma `.sig` opcional, descifra v3 (contraseña o código de recuperación) o v2 (o
  acepta v1) en TS y valida los bytes en una conexión `:memory:` aislada (`sqlite3_deserialize` en
  modo solo lectura, `PRAGMA integrity_check`, 16 tablas de la app y `ADMIN` activo), exporta los
  bytes previos, cierra la conexión activa, reemplaza el archivo OPFS con
  `OpfsDb.importDb`/`OpfsWlDb.importDb`, reabre y reaplica migraciones; si algo falla restaura los
  bytes previos y devuelve un código estático. La criptografía v3/v2 está en
  `src/infrastructure/backup/backup-crypto.ts`; las firmas `.sig` v2 Ed25519 y v1 HMAC-SHA256 en
  `src/infrastructure/backup/backup-signature.ts`; los sobres v3/v2/v1 y su parseo en
  `src/infrastructure/backup/sqlite-backup-envelope.ts`; el servicio en
  `src/infrastructure/backup/web-backup-service.ts`; la validación en
  `src/infrastructure/database/web/web-backup-validation.ts`.
- La tabla `sales` ya tenía `cancelled_at`, `cancelled_by_user_id` y `cancellation_reason` desde la
  migración inicial; la v2 añade `cancelled_in_shift_id` para distinguir cancelaciones de ventas
  de otros turnos. El esquema Zod del respaldo demo y los mapeos de repositorios usan defaults
  (`cancelledInShiftId: null`, `unit: 'PIECE'`, `passwordHash: null`, `saleReturns: []`) para
  restaurar respaldos v1/v2 y leer datos previos.
- Guardado/lectura nativa: los plugins `tauri-plugin-dialog` y `tauri-plugin-fs` se registran en
  `src-tauri/src/lib.rs` y `src/ui/lib/download.ts` los usa con permisos mínimos
  (`dialog:allow-save`, `dialog:allow-open`, `fs:allow-write-text-file`,
  `fs:allow-read-text-file`) en `src-tauri/capabilities/default.json`. En escritorio abre el
  diálogo del sistema; en Android usa SAF (Content URIs) con permisos de almacenamiento acotados
  por el propio diálogo. `src-tauri/tauri.conf.json` define publisher/copyright/categoría y
  targets `"all"` para generar MSI y NSIS en Windows.

### Seguridad

- Validación Zod en todos los límites de entrada de los casos de uso.
- Autorización por rol y estado activo dentro de los casos de uso (no solo en la UI); los roles se
  releen desde la base en cada operación. `CompleteSale` exige autorización de
  supervisor/administrador con PIN si hay descuento manual en alguna línea o descuento global del
  ticket y audita `SALE_DISCOUNT_AUTHORIZED`. `CancelSale` y `ReturnSale` exigen turno `OPEN`
  propio, motivo de 3–300 caracteres y PIN de supervisor/administrador; la autorización corre en
  su propia transacción para persistir intentos fallidos. `ReturnSale` acepta ventas `COMPLETED`
  de cualquier turno con cantidades limitadas a lo pendiente por línea, rechaza líneas repetidas y
  valida el efectivo disponible para la porción `CASH`; ambas devuelven stock, reducen deuda de
  crédito con piso 0, auditan (`SALE_CANCELLED`/`SALE_RETURNED`) y publican eventos. `CancelSale`
  bloquea ventas con devoluciones parciales (`SALE_NOT_CANCELLABLE`). `ReactivateProduct` es solo
  `ADMIN`; `ReactivateCustomer` es `ADMIN`/`SUPERVISOR`; ambos auditan. `ListCustomerPayments`
  exige `actorUserId` y autoriza solo a usuarios activos de cualquier rol (`ALL_ROLES`);
  `CompleteSale` rechaza con `CUSTOMER_INACTIVE` toda venta con porción a crédito sobre un cliente
  inactivo.
- Respaldo cifrado v3 y firma asimétrica v2: la contraseña (8–200 caracteres) y el código de
  recuperación no se persisten ni aparecen en auditoría; AES-256-GCM autentica el payload y los
  metadatos de cada wrap como AAD, se rechazan algoritmos/iteraciones no soportados y entradas
  base64 fuera de límites. Contraseña incorrecta produce `INVALID_BACKUP_PASSPHRASE` y código
  incorrecto/inválido `INVALID_BACKUP_RECOVERY_CODE`, sin distinguir alteración del archivo. La
  firma `.sig` v2 Ed25519 verifica `publicKey`, `fingerprint` SHA-256, `contentSha256`, firma y
  `signedAt` **sin contraseña** antes de descifrar o reemplazar; alterar respaldo, firma o
  `signedAt`, o usar la firma de otro respaldo, falla con `INVALID_BACKUP_SIGNATURE`. La firma
  `.sig` v1 heredada HMAC-SHA256 sigue verificándose con la contraseña y dominio separado del
  cifrado. La firma es opcional al restaurar; los respaldos v2/v1 legacy siguen siendo
  restaurables y deben tratarse como material sensible. Los mensajes de guardado/lectura
  distinguen éxito de cancelación o error de escritura y nunca muestran éxito falso si el diálogo
  nativo se cancela o falla; el código de recuperación se muestra una sola vez y nunca se loggea.
- La sesión de UI se sanitiza en la frontera (`SessionUser`, sin `pinHash` ni `passwordHash`) y se
  refresca tras restaurar un respaldo, recalculando turno activo o cerrando sesión si el actor
  restaurado ya no existe o está inactivo. Se bloquea automáticamente tras 15 minutos de
  inactividad y revalida usuario/rol cada 60 s y al recuperar foco/visibilidad; una cuenta
  desactivada cierra sesión y muestra aviso en login, sin afectar a otros cajeros activos.
- PIN y contraseña nunca almacenados en claro: hash PBKDF2-SHA256 con sal aleatoria y verificación
  en tiempo constante; la contraseña opcional cumple política de 8–128 caracteres con al menos una
  letra y un número y comparte el bloqueo de 5 minutos/5 intentos con el PIN. Cambios propios de
  PIN/contraseña exigen el PIN actual y verifican en su propia transacción; intentos fallidos,
  bloqueos y cambios se auditan sin incluir secretos (`USER_LOGIN_FAILED`, `USER_LOGIN` con
  `method`, `USER_CREDENTIAL_CHANGE_FAILED`, `USER_PIN_CHANGED`, `USER_PASSWORD_CHANGED`,
  `USER_PASSWORD_RESET`).
- Auditoría de accesos, autorizaciones, altas/ediciones/reactivaciones de usuarios, inventario,
  clientes, abonos, configuración, respaldos, devoluciones y operaciones de caja/venta; la
  restauración registra `usedRecoveryCode` sin guardar el código.
- Sin SQL concatenado, sin secretos en el repositorio y con CSP definida en `tauri.conf.json`.
- Capabilities de Tauri con privilegio mínimo (`src-tauri/capabilities/default.json`):
  `core:default`, `dialog:allow-save`, `dialog:allow-open`, `fs:allow-write-text-file` y
  `fs:allow-read-text-file`; no se concede lectura/escritura arbitraria del sistema de archivos
  fuera de las rutas/URIs elegidas por el usuario en el diálogo nativo. Los comandos SQL propios
  de la app se registran en el binario y no requieren permisos de plugin.
- El guardado de respaldo/CSV y la lectura de archivos para restaurar ocurren tras el diálogo
  nativo (o selector de archivo web) y validan el contenido antes de usarlo; los errores de
  escritura/lectura se propagan como mensajes seguros sin rutas internas ni stack.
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

Estado actual (2026-12-19): **214 pruebas en verde** en 23 archivos (`npm test`), más **14 pruebas
Rust** en verde (`cargo test --lib`), smoke E2E web OPFS automatizado (`npm run test:e2e`),
build Tauri debug (`npm run tauri -- build --debug --no-bundle`), smoke Tauri de escritorio con
reinicio (`scripts/tauri-smoke.mjs`) y revalidación nativa de escritorio del respaldo v3/Ed25519
(73 aserciones) ejecutados sobre el build actual. Los instaladores MSI/NSIS se generaron
localmente el 2026-12-17 (`npm run tauri -- build`). Cubren:

- IVA 16 %, tasa 0 %, exento, precios con y sin impuestos incluidos.
- IEPS porcentual y por cuota fija, calculado antes del IVA.
- Granel (`0.250 kg`), descuento manual por línea y descuento global del ticket, reparto exacto
  por mayor residuo con BigInt antes de impuestos y cuadratura de centavos
  (`src/core/domain/cart.test.ts`, 10 pruebas).
- Venta en efectivo con cambio, pago mixto y crédito con actualización/rollback de deuda.
- Stock insuficiente, turno cerrado, turno ajeno, usuario inactivo e idempotencia.
- Apertura de turno, turno duplicado, retiros/depósitos/gastos, autorización de supervisor por
  PIN, efectivo insuficiente y motivo obligatorio en gastos; cortes X/Z.
- Cancelación total de ventas (`src/core/use-cases/checkout/cancel-sale.test.ts`): devolución de
  stock inventariable con Kardex `RETURN`, reversión de deuda de crédito con piso 0, validación de
  efectivo para la porción `CASH` (`INSUFFICIENT_CASH`), movimiento informativo `SALE_CANCEL` en
  el turno actual o `SALE_REFUND` + `cancelledInShiftId` al cancelar ventas de turnos cerrados o
  ajenos desde el turno abierto propio, bloqueo por devoluciones parciales
  (`SALE_NOT_CANCELLABLE`), auditoría `SALE_CANCELLED`, evento `sale.cancelled`, autorización por
  PIN de supervisor/administrador (incluidos intentos fallidos persistidos), rechazo de venta
  ajena/ya cancelada/inexistente, búsqueda por folio (`LookupSale`) y listado de ventas del turno
  más reciente primero (`ListShiftSales`).
- Devoluciones parciales (`src/core/domain/returns.test.ts`,
  `src/core/use-cases/checkout/return-sale.test.ts`): prorrateo exacto por cantidad acumulada con
  BigInt y redondeo mitad hacia arriba, cantidades en milésimas, reparto proporcional de
  reembolsos por método con mayor residuo, rechazo de líneas repetidas/cantidades excedidas o
  inválidas, devolución de stock con Kardex `RETURN`, reducción de deuda por porción `CREDIT`,
  validación de efectivo (`INSUFFICIENT_CASH`), movimiento `SALE_REFUND`, auditoría
  `SALE_RETURNED`, evento `sale.returned`, autorización por PIN y bloqueo de cancelación total
  posterior; `shift.test.ts`/`reports.test.ts` verifican el neteo de devoluciones y
  reembolsos/CSV.
- Usuarios: login PIN y contraseña opcional con bloqueo compartido tras 5 fallos, política de
  contraseña (8–128, letra y número, `INVALID_PASSWORD_FORMAT`), permisos de administrador,
  unicidad de nombres, autodesactivación, último administrador, restablecimiento de PIN y de
  contraseña con limpieza de bloqueo, cambio propio de PIN/contraseña verificando el PIN actual y
  auditoría sin secretos, `ListLoginUsers.hasPassword` y autorización de supervisor.
- Primer administrador: alta permitida solo en instalación sin usuarios, hash PBKDF2, auditoría
  `USER_CREATE` con `bootstrap: true`, contraseña opcional, rechazo cuando ya existen usuarios y
  validación de PIN/contraseña.
- Inventario: permisos, categorías reutilizadas, identidades únicas, Kardex, mermas, stock
  negativo, granel, CSV atómico, round-trip y reactivación solo `ADMIN` con auditoría
  `PRODUCT_REACTIVATE`/`syncStatus = 'PENDING'`.
- Clientes: validación fiscal, límite contra deuda, baja con adeudo, reactivación
  `ADMIN`/`SUPERVISOR` auditada, abonos en efectivo con `DEPOSIT`, abonos sin turno, historial
  ordenado y venta a crédito; historial autorizado para cualquier rol activo y rechazo de actores
  inexistentes/inactivos/rol inválido; venta a crédito con cliente inactivo rechazada con
  `CUSTOMER_INACTIVE` (efectivo permitido).
- Reportes: agregados, impuestos, utilidad, pagos, top productos, stock bajo, roles, rango,
  devoluciones netas (`returnsCents`) y exportación CSV RFC 4180.
- Configuración y respaldos (`src/core/use-cases/settings/settings-backup.test.ts`): permisos,
  normalización de RFC, conservación de pie de ticket, sobre/versiones v3/v2/v1, validación de
  contraseña (8–200 caracteres), código de recuperación (formato/normalización), restauración con
  fechas revividas, rechazo de respaldos inválidos (incluido respaldo sin administrador activo,
  entidades con importes/fechas/roles inválidos y colecciones mal formadas) sin modificar el
  estado y auditoría sin secretos (`usedRecoveryCode`); respaldo nativo Tauri con mapeo de errores
  estáticos sin filtrar rutas; cifrado v3 con DEK aleatoria AES-256-GCM/PBKDF2-HMAC-SHA256 y
  wraps independientes de contraseña y código de recuperación (sal/IV aleatorios y AAD);
  restauración con contraseña o con código de recuperación (incluido minúsculas/sin guiones);
  rechazo de secreto ausente (`BACKUP_PASSPHRASE_REQUIRED`), contraseña incorrecta o contenido
  alterado (`INVALID_BACKUP_PASSPHRASE`), código incorrecto/inválido
  (`INVALID_BACKUP_RECOVERY_CODE`) y lectura de sobres legacy v2/v1. Firma `.sig` v2 Ed25519:
  creación `cajati-pos-backup-signature` v2 con `publicKey`/`fingerprint`/`contentSha256`,
  restauración con `signatureVerified: true` sin contraseña, rechazo de firma/respaldo/`signedAt`
  alterados o firma de otro respaldo con `INVALID_BACKUP_SIGNATURE` sin modificar el estado;
  verificación de `.sig` v1 HMAC heredada. Restauración sin firma permitida.
- Respaldo web OPFS: sobre JSON/base64 v3 cifrado, v2 con contraseña y legacy v1, parseo estricto
  y límites de tamaño, validación SQLite Wasm real de integridad/esquema de 16 tablas/administrador
  activo, mapeo a `INVALID_BACKUP`/`BACKUP_RESTORE_FAILED`/`BACKUP_NOT_AVAILABLE`/
  `BACKUP_CREATE_FAILED`/`BACKUP_PASSPHRASE_REQUIRED`/`INVALID_BACKUP_PASSPHRASE`/
  `INVALID_BACKUP_RECOVERY_CODE` y round-trip del cliente RPC `exportDatabase`/`importDatabase`.
- Sesión UI (`src/ui/store/session-store.test.ts`): `toSessionUser` elimina `pinHash` y campos de
  bloqueo, `setUser` sanitiza aunque llegue un objeto con campos extra, limpia el turno al
  iniciar/cerrar sesión, `touchActivity`/`isInactive` aplican el límite de 15 minutos y
  `refreshUser` actualiza identidad/rol sin perder el turno activo.
- Repositorios Drizzle con SQLite real (`node:sqlite`): regresión del join de producto que
  verifica que `products.name` no se sobrescribe con `categories.name` aliasado como
  `category_name`, escrituras con `Clock` inyectado y persistencia de devoluciones/unidad/contraseña.
- Resumen de cabecera POS y descuentos (`src/ui/store/pos-store.test.ts`, 4 pruebas): hidratación
  de contadores desde `GetShiftSummary`, acumulación tras cobrar y reinicio al abrir turno o
  cerrar sesión; descuento manual por línea con clamp al bruto de la línea, descuento global con
  clamp al bruto menos descuentos manuales y ajuste al cambiar cantidad.
- SQLite Wasm web: plan de migraciones (base nueva, base existente, versión aplicada, separación
  por `--> statement-breakpoint`) y cliente RPC del worker (apertura, consultas, errores, cierre,
  exportación e importación).
- Adaptador transaccional nativo: lote atómico, sesión interactiva, enrutamiento de lecturas y
  escrituras por la misma conexión, rollback ante fallo, serialización de units of work y
  fallback del proxy; comando `execute_statement` de autocommit.
- Puente Rust (`cargo test --lib`): migración idempotente v1+v2 (versión máxima 2, 2 filas y
  tabla `sale_returns` presente), pragmas WAL/foreign_keys, binding parametrizado sin inyección
  SQL, decodificación tipada y NULL, transacción interactiva con rollback y persistencia al
  reabrir, barrido de sesiones abandonadas, respaldo/restauración round-trip incluyendo
  escrituras WAL, rechazo de sobres inválidos/corruptos/esquema ajeno/sin administrador activo y
  bloqueo de restauración con transacción abierta.
- Smoke E2E web OPFS automatizado (`scripts/e2e-smoke.mjs`, `npm run test:e2e`): en Chrome/Edge
  headless real con `SharedArrayBuffer`/WebCrypto valida el archivo `cajati.sqlite` en OPFS,
  primer administrador, supervisor, producto con stock vía Kardex, apertura de turno, venta con
  descuento manual y PIN (rechazo de PIN incorrecto y éxito con PIN correcto, total $17.50), venta
  con descuento global predefinido del 10 % (total $18.00), cancelación total con motivo y PIN
  (venta `CANCELLED`, stock devuelto, efectivo esperado actualizado), descarga de respaldo v3
  cifrado con código de recuperación mostrado una sola vez y firma `.sig` v2 Ed25519 sin texto
  plano sensible, rechazo de respaldo alterado/sin contraseña ni código/contraseña
  incorrecta/código de recuperación incorrecto/firma alterada sin tocar el estado, restauración
  con `.sig` verificada y código de recuperación normalizado (sin guiones y en minúsculas) que
  elimina un producto temporal, y persistencia tras recarga (login, turno abierto, catálogo
  restaurado, venta cancelada y resumen del turno). No forma parte de `npm test` porque requiere
  build web y navegador local.
- Smoke Tauri de escritorio (`scripts/tauri-smoke.mjs`): contra el ejecutable debug en Windows
  lanza WebView2 con puerto de depuración remota, recorre configuración inicial, supervisor,
  producto/Kardex, turno, ventas con descuentos/PIN y cancelación total, reinicia el proceso y
  verifica en SQLite nativo que persisten stock, turno, efectivo esperado (517.50), venta
  cancelada y motivo. Re-ejecutado en verde el 2026-12-19 sobre el build actual. No automatiza los
  diálogos nativos de archivo.
- Revalidación nativa de escritorio v3/Ed25519 (2026-12-19): contra el ejecutable debug actual
  vía WebView2 CDP, un script de validación externo (no forma parte del repositorio) pasó 73
  aserciones: respaldo v3 AES-256-GCM/PBKDF2 600k con `passphraseWrap`/`recoveryWrap` de salts
  distintos, firma `.sig` v2 Ed25519, código de recuperación de 8x4, ausencia de secretos/datos en
  texto plano, rechazo de contraseña/código incorrectos, respaldo alterado con `.sig` válida y
  `.sig` alterada sin cambiar el estado; restauración con código normalizado (minúsculas/sin
  guiones) + `.sig` válida y restauración con contraseña sin `.sig`; al cerrar la app, SQLite
  nativo con 16 tablas de app + `_sqlx_migrations`, `integrity_check = ok`,
  `foreign_key_check` sin violaciones, producto base conservado, dos `BACKUP_RESTORE` auditados
  (`usedRecoveryCode`/`signatureVerified` correctos) y sin secretos en `details_json`.
- Validación Android manual (2026-12-17): con la APK debug universal en un emulador API 37
  (Android 17, x86_64) se validó el guardado/lectura nativo SAF del respaldo cifrado y su firma
  `.sig`, la exportación CSV, la cancelación de los diálogos de guardado con avisos honestos y sin
  archivo escrito, la lectura de `.sig`/`.json` y la restauración con firma verificada (que eliminó
  un producto temporal), así como el rechazo de contraseña incorrecta sin falso éxito. Esa
  validación corresponde al build v2/HMAC previo; la repetición con el build v3/Ed25519 y código
  de recuperación no está automatizada y queda como verificación manual opcional. La APK universal
  debug v3/Ed25519 actual se compiló correctamente el 2026-12-19 (4 ABIs); no se instaló ni validó
  en emulador.

Las especificaciones de aceptación están en [`specs/`](specs/); las specs `001`–`006` quedaron
cerradas y aprobadas sobre el MVP v0.2.

## Limitaciones y bloqueos actuales

1. **Persistencia y demo.** La app web es persistente por defecto (SQLite Wasm + OPFS) y la
   app Tauri usa SQLite nativo. Solo `?demo=1` (o `forceMemory`) usa el seed en memoria y
   reinicia ventas, usuarios, configuración y bloqueos al recargar. Si el navegador no expone
   OPFS, el worker usa SQLite en `:memory:` y la UI muestra un aviso de volatilidad; sin cabeceras
   COOP/COEP el VFS puede ser `opfs-wl` (requiere `Atomics.waitAsync`) o memoria.
2. **Bridge nativo, escritorio e instaladores verificados localmente.** El bridge Rust compila y
   pasa `cargo test --lib` (14 pruebas), incluida la migración incremental v2 (versión máxima 2,
   2 filas y tabla `sale_returns`), y `npm run tauri build -- --debug --no-bundle`; el arranque
   del ejecutable crea `cajati.sqlite` en WAL con `PRAGMA integrity_check = ok`. El flujo de
   escritorio Tauri se revalidó el 2026-12-19 con `scripts/tauri-smoke.mjs` (configuración inicial,
   supervisor, producto/Kardex, turno, ventas con descuento manual/global y PIN, cancelación total,
   reinicio y persistencia) y la revalidación nativa de escritorio del respaldo v3/Ed25519
   (73 aserciones) cubrió respaldo, `.sig`, recuperación, rechazos y restauración sobre el build
   actual; el flujo web OPFS con respaldo v3/Ed25519 y código de recuperación está automatizado en
   `npm run test:e2e`. La validación manual Android SAF documentada (2026-12-17) corresponde al
   build v2/HMAC previo; repetirla con el build v3/Ed25519 queda como verificación manual opcional
   no automatizada. El CI (`.github/workflows/ci.yml`) es opcional y no bloqueante, con su
   ejecución en GitHub Actions dada por cerrada. `npm run tauri -- build` genera MSI
   (`CajaTi POS_0.1.0_x64_en-US.msi`, ~5 MiB) y NSIS
   (`CajaTi POS_0.1.0_x64-setup.exe`, ~3.7 MiB) sin firma de código. La firma de código,
   cualquier certificación y el empaquetado/firma de distribución (incluidos instaladores
   firmados y APK/AAB Android de release) no son pendientes del proyecto: son responsabilidad de
   quien use o distribuya el proyecto (ver «Firma de código, certificaciones y distribución»). El
   smoke Tauri no automatiza los diálogos nativos de archivo.
3. **Respaldo cifrado v3 con firma separada `.sig` v2 Ed25519 y recuperación.** Tauri, web OPFS y
   demo generan sobres JSON `cajati-pos-sqlite-backup`/`cajati-pos-backup` v3: una DEK aleatoria
   de 32 bytes cifra el payload con AES-256-GCM y se envuelve por separado con contraseña y con un
   código de recuperación de 32 símbolos (PBKDF2-HMAC-SHA256, 600 000 iteraciones, sal/IV y AAD
   propios por wrap). Junto con el respaldo se genera una firma separada `.sig` v2
   (`cajati-pos-backup-signature`): par Ed25519 efímero, `publicKey` raw de 32 B, `fingerprint`
   SHA-256, `contentSha256` y firma sobre `cajati-pos-backup-signature-v2|signedAt|contenido`; se
   verifica sin contraseña antes de descifrar o reemplazar. Se mantiene compatibilidad de lectura
   con respaldos v2 (contraseña) y v1 (sin cifrar) y firmas `.sig` v1 HMAC-SHA256. La contraseña
   (8–200 caracteres) y el código de recuperación no se guardan ni auditan; el código se muestra
   una sola vez y si se pierden ambos secretos no hay recuperación posible. El “respaldo
   programado” es un recordatorio local configurable (Desactivado/Diario/Semanal/Mensual) que
   guarda frecuencia y último respaldo en `localStorage` y pide la contraseña al descargar; no
   existe escritura automática sin diálogo. La restauración selectiva no se ofrece porque rompería
   integridad referencial y la validación de administrador activo. Antes de reemplazar se valida
   formato/tamaño, descifrado autenticado, integridad, las 16 tablas y un administrador activo (en
   demo, Zod completo). El guardado/lectura usa diálogo nativo en Tauri (escritorio y Android
   SAF) y descarga/input en navegador; una cancelación del diálogo o error de escritura nunca
   muestra éxito falso. En web el snapshot OPFS se valida en memoria y el rollback restaura los
   bytes previos si falla el intercambio; el flujo real en navegador con OPFS quedó automatizado
   en `npm run test:e2e`, fuera de `npm test` por requerir navegador/build. En `?demo=1` el
   respaldo se pierde al recargar.
4. **Ingreso con PIN o contraseña opcional y sesión con auto-bloqueo.** La contraseña es opcional
   por usuario (política 8–128 caracteres, al menos una letra y un número), se hashea con
   PBKDF2-SHA256 y comparte el contador de bloqueo de 5 intentos/5 minutos con el PIN. “Mi cuenta”
   permite cambiar PIN y crear/cambiar contraseña verificando el PIN actual; un administrador
   puede restablecer la contraseña. La sesión de UI se bloquea tras 15 minutos de inactividad y
   revalida usuario/rol cada 60 s y al recuperar foco/visibilidad; una desactivación se refleja
   como máximo en esa revalidación/siguiente caso de uso, no por notificación push inmediata entre
   dispositivos. La sesión sigue siendo solo en memoria (se pierde al recargar) y el turno abierto
   se recalcula al iniciar sesión.
5. **Descuentos, cancelación total y devoluciones parciales.** La UI de cobro captura descuentos
   manuales por línea y descuento global del ticket (atajos 5/10/15/20 % o importe) con clamp al
   bruto disponible, y `PaymentModal` exige un supervisor/administrador activo con PIN. La
   cancelación total (`CancelSale`) y las devoluciones parciales (`ReturnSale`) exigen turno
   abierto propio, motivo y PIN de supervisor/administrador; aceptan ventas `COMPLETED` de
   cualquier turno (incluidos cerrados/ajenos) procesando el reembolso en el turno abierto propio.
   Las devoluciones prorratean importes/impuestos por cantidad acumulada con enteros, reembolsan
   proporcionalmente por método, devuelven stock por Kardex `RETURN`, reducen deuda por la porción
   `CREDIT` y bloquean la cancelación total posterior de esa venta. Productos y clientes
   inactivos se pueden reactivar (producto solo `ADMIN`; cliente `ADMIN`/`SUPERVISOR`). Los
   abonos generan comprobante imprimible; reportes y corte X exportan CSV (sin `.xlsx`). La
   restauración del stock de una devolución solo aplica a productos inventariables.
6. **Ticket e impresión.** La impresión usa `window.print()` (58/80 mm vía CSS); no hay ESC/POS
   nativo ni PDF/WhatsApp. Cada línea de venta guarda su unidad (`sale_items.unit`) y el ticket la
   usa directo sin consultar el catálogo histórico. Los cortes X/Z reutilizan el mismo mecanismo.
7. **Fases futuras.** Lo que queda fuera del MVP v0.2 (CFDI 4.0, sincronización remota, ESC/POS
   nativo, terminales de pago, impuestos configurables, etc.) está listado en
   [Fases futuras](#fases-futuras-pendiente-de-decisión) como pendiente de decisión futura, no como
   deuda activa. La firma de código con CA, las certificaciones y el empaquetado/firma de
   distribución no son pendientes del proyecto (ver «Firma de código, certificaciones y
   distribución»).

## Fases futuras (pendiente de decisión)

Estas capacidades quedan **fuera del MVP v0.2** y **pendientes de decisión futura**: no son deuda
activa y no hay trabajo comprometido, fechas ni criterios de aceptación asociados. Su prioridad y
alcance se definirán en una decisión posterior (con nuevas specs/ADRs si aplica).

- **Facturación electrónica:** CFDI 4.0, complementos de pago, notas de crédito fiscales y
  cancelación fiscal.
- **Sincronización remota y multisucursal:** backend/API, outbox/idempotent inbox, resolución de
  conflictos y operación offline extendida.
- **Hardware y periféricos:** impresión ESC/POS nativa (58/80 mm), terminales de pago, lectores de
  código de barras/básculas dedicados e impresión de etiquetas.
- **Operación y catálogo:** tickets pausados, arqueo por denominaciones, impuestos configurables
  desde la UI, exportación PDF/Excel u otros formatos, notificaciones externas y restauración
  selectiva de respaldos.
- **Automatización y pruebas:** validación automatizada de SAF Android y ampliación de la
  cobertura E2E (devoluciones parciales, reactivaciones, login con contraseña, comprobante de
  abono, CSV).

## CI opcional

El workflow [`.github/workflows/ci.yml`](.github/workflows/ci.yml) se conserva en el repositorio
como referencia para quien quiera ejecutar integración continua manualmente o en un fork, pero es
**opcional y no bloqueante** para CajaTi POS. Su ejecución en GitHub Actions se da por **cerrada**
(2026-12-19): no hay un pipeline pendiente ni requerido para considerar el MVP terminado. Las
validaciones se ejecutan localmente (`npm test`, `npm run build`, `npm run test:e2e`,
`cargo test --lib`, `scripts/tauri-smoke.mjs`).

## Firma de código, certificaciones y distribución

CajaTi POS se publica como proyecto abierto en GitHub **sin firma de código ni certificaciones
incluidas**. El repositorio no contiene claves privadas, certificados de firma de código con CA,
credenciales de publicación ni configuración de firma para MSI/NSIS, APK/AAB Android, macOS o
tiendas de aplicaciones.

- Los instaladores MSI/NSIS que produce `npm run tauri -- build` y la APK debug de Android se
  generan **sin firma**.
- Obtener y custodiar certificados/claves propias, firmar los artefactos, cumplir los requisitos
  de plataformas y tiendas, y cualquier certificación legal, fiscal, de seguridad o de
  accesibilidad aplicable es responsabilidad exclusiva de quien use, empaquete o distribuya el
  proyecto. DevTiMx y los contribuidores no emiten ni gestionan esas firmas o certificaciones.
- La firma `.sig` Ed25519 de los archivos de respaldo es una función interna del producto para
  verificar integridad/autenticación de respaldos; no es una firma de código ni una certificación
  del software.

## Documentación

- [`cajati-pos-sdd-spec.md`](cajati-pos-sdd-spec.md) — especificación SDD del producto.
- [`specs/001-pos-checkout.md`](specs/001-pos-checkout.md) — spec del flujo de cobro.
- [`specs/002-cash-shifts.md`](specs/002-cash-shifts.md) — spec de control de caja y turnos.
- [`specs/003-inventory.md`](specs/003-inventory.md) — spec de catálogo, Kardex y CSV.
- [`specs/004-customers-credit.md`](specs/004-customers-credit.md) — spec de clientes, fiado y abonos.
- [`specs/005-users-pin-roles.md`](specs/005-users-pin-roles.md) — spec de usuarios, PIN, roles y autorización.
- [`specs/006-reports-settings-backup.md`](specs/006-reports-settings-backup.md) — spec de reportes, configuración y respaldos.
- [`AGENTS.md`](AGENTS.md) — estándares de ingeniería para agentes.
