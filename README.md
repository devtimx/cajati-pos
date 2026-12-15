# CajaTi POS

Punto de venta **local-first** para comercio minorista en México, hecho por **DevTiMx**.
Construido con React 19, TypeScript, Tauri v2, Drizzle ORM y SQLite bajo arquitectura hexagonal.

> **Estado:** MVP v0.2 — módulos 1 a 6 funcionales sobre persistencia en memoria: cobro,
> control de caja y turnos, catálogo/inventario (Kardex y CSV), clientes con fiado/abonos,
> usuarios/roles con acceso por PIN y autorización de supervisor, reportes, configuración y
> respaldo/restauración JSON. La capa SQLite/Drizzle y el shell Tauri están preparados —incluida
> la transacción atómica nativa en Rust— pero todavía no están conectados a la UI. Consulta
> [Limitaciones y bloqueos](#limitaciones-y-bloqueos-actuales).

## Stack

| Capa | Tecnología |
| --- | --- |
| UI | React 19, TypeScript estricto, Tailwind CSS v4, Zustand, lucide-react |
| Dominio | TypeScript puro (sin React, Tauri ni SQL) |
| Validación | Zod |
| Persistencia | Drizzle ORM + SQLite (`tauri-plugin-sql` / adaptador en memoria) |
| Seguridad | WebCrypto PBKDF2-SHA256 para PIN, autorización por rol en casos de uso |
| Escritorio / móvil | Tauri v2 |
| Pruebas | Vitest |
| Build | Vite |

## Inicio rápido

Requisitos: Node.js 20+ y npm. Para la app nativa también se requiere Rust/Cargo y los
requisitos de Tauri v2 para tu sistema operativo.

```bash
npm install
npm run dev      # http://127.0.0.1:5173 — demo web con datos en memoria
npm test         # suite de Vitest
npm run build    # typecheck + build de producción
npm run tauri dev   # app de escritorio (requiere Rust/Cargo)
```

### Demo local

La app pide iniciar sesión con un usuario activo y su PIN numérico:

| Usuario | Rol | PIN | Uso principal |
| --- | --- | --- | --- |
| Ana López | Cajero (`CASHIER`) | `1234` | Vender, operar su turno abierto, abonos |
| Diego Ramírez | Administrador (`ADMIN`) | `2468` | Todo: usuarios, ajustes, inventario, reportes |
| Sofía Torres | Supervisor (`SUPERVISOR`) | `9999` | Autorizar retiros/gastos, reportes, clientes |

El seed incluye el negocio **Abarrotes La Esquina**, un turno abierto de Ana con fondo de
$500.00 MXN y movimiento `OPENING`, 12 productos con IVA/IEPS variados y la clienta
**María González** con línea de crédito de $200.00. Los datos se reinician al recargar la página.
Cada usuario nuevo o PIN restablecido se guarda hasheado con PBKDF2-SHA256; tras 5 intentos
fallidos la cuenta se bloquea 5 minutos.

### Navegación y módulos

La barra lateral separa **Caja** (venta), **Inventario**, **Turnos** (control de caja),
**Clientes**, **Reportes**, **Ajustes** y **Usuarios** (solo visible para `ADMIN`). Los módulos
restringidos muestran "Acceso restringido" cuando el rol de la sesión no tiene permiso, y cada
caso de uso vuelve a validar el rol contra la base.

- **Caja:** escaneo/búsqueda, carrito, pago mixto, venta a crédito con cliente, ticket imprimible.
  Sin turno abierto del usuario, el cobro y `F1` quedan bloqueados.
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
  respaldo/restauración JSON del estado en memoria.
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
│     ├─ users/ y security/    # login PIN/bloqueo, CRUD usuarios, autorización supervisor
│     ├─ inventory/            # productos, Kardex, import/export CSV
│     ├─ customers/            # clientes, abonos y crédito
│     ├─ reports/              # reporte agregado de ventas
│     ├─ settings/             # configuración del negocio
│     └─ backup/               # crear y restaurar respaldo
├─ infrastructure/             # adaptadores que implementan los puertos
│  ├─ database/                # esquema Drizzle, migración SQL, seed demo
│  ├─ repositories/in-memory/  # unit of work serializado con rollback (demo y pruebas)
│  ├─ repositories/drizzle/    # repositorios SQLite + DrizzleCheckoutUnitOfWork
│  ├─ security/                # WebCryptoPinHasher (PBKDF2-SHA256)
│  ├─ backup/                  # respaldo JSON del estado en memoria
│  └─ system/                  # reloj del sistema y UUIDv7
├─ ui/                         # React: páginas, componentes, hooks, stores, composition root
│  ├─ modules/                 # auth, pos, shifts, inventory, customers, reports, settings, users
│  ├─ components/              # Sidebar, modales, toasts
│  └─ store/                   # sesión, carrito POS y configuración
src-tauri/                     # shell Tauri v2, plugin SQL, migraciones, capabilities, icons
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
  autorización de supervisor/administrador por PIN si hay descuento manual; genera folio y venta;
  registra Kardex `OUT_SALE`; actualiza deuda; publica `sale.completed`; todo en una unidad de
  trabajo.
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
  costo histórico y utilidad estimada. La configuración y los respaldos son solo `ADMIN`; el
  respaldo demo es un JSON (`cajati-pos-backup` v1) del estado en memoria, no el archivo SQLite.
- **Composition root.** `src/ui/composition-root.ts` es el único lugar donde se ensamblan
  adaptadores; hoy usa `InMemoryDatabase` con seed demo.

### Base de datos

- Esquema Drizzle: `src/infrastructure/database/schema.ts` (13 tablas: usuarios, categorías,
  productos, clientes, pagos de clientes, turnos, ventas, líneas, pagos de venta, movimientos de
  inventario, movimientos de caja, configuración y auditoría).
- Migración generada: `src/infrastructure/database/migrations/0000_great_blockbuster.sql`
  (copia para Tauri en `src-tauri/migrations/0000_initial.sql`, registrada en
  `src-tauri/src/lib.rs`).
- Cambios de esquema: `npm run db:generate` (nunca editar migraciones ya liberadas).
- El adaptador `src/infrastructure/database/client.ts` traduce las filas-objeto de
  `tauri-plugin-sql` a arreglos posicionales para `drizzle-orm/sqlite-proxy`.
- Transacciones nativas: `src-tauri/src/db.rs` abre el mismo `cajati.sqlite` en
  `<app_config_dir>` con `PRAGMA journal_mode = WAL`, `foreign_keys = ON` y `busy_timeout`, y
  expone `execute_transaction` (lote) y una sesión interactiva (`begin_transaction`,
  `execute_transaction_statement`, `commit_transaction`, `rollback_transaction`) que mantiene
  una sola conexión con `BEGIN IMMEDIATE`. `TauriTransactionRunner`
  (`src/infrastructure/database/transactions.ts`) conecta esa sesión al proxy de Drizzle, por lo
  que las lecturas dentro del unit of work ven sus propias escrituras sin confirmar.

### Seguridad

- Validación Zod en todos los límites de entrada de los casos de uso.
- Autorización por rol y estado activo dentro de los casos de uso (no solo en la UI); los roles se
  releen desde la base en cada operación.
- PIN nunca almacenado en claro: hash PBKDF2-SHA256 con sal aleatoria y verificación en tiempo
  constante; intentos fallidos y bloqueos auditados sin incluir el PIN.
- Auditoría de accesos, autorizaciones, altas/ediciones de usuarios, inventario, clientes,
  abonos, configuración, respaldos y operaciones de caja/venta.
- Sin SQL concatenado, sin secretos en el repositorio y con CSP definida en `tauri.conf.json`.
- Capabilities de Tauri limitadas a SQL (`src-tauri/capabilities/default.json`).
- Los errores de negocio usan códigos estables (`AppErrorCode`) y no exponen rutas ni stack.

## Pruebas

```bash
npm test
```

Estado actual: **106 pruebas en verde** en 11 archivos. Cubren:

- IVA 16 %, tasa 0 %, exento, precios con y sin impuestos incluidos.
- IEPS porcentual y por cuota fija, calculado antes del IVA.
- Granel (`0.250 kg`), descuentos y cuadratura de centavos.
- Venta en efectivo con cambio, pago mixto y crédito con actualización/rollback de deuda.
- Stock insuficiente, turno cerrado, turno ajeno, usuario inactivo e idempotencia.
- Apertura de turno, turno duplicado, retiros/depósitos/gastos, autorización de supervisor por
  PIN, efectivo insuficiente y motivo obligatorio en gastos; cortes X/Z.
- Usuarios: login PIN, bloqueo tras 5 fallos, permisos de administrador, unicidad de nombres,
  autodesactivación, último administrador, restablecimiento de PIN y autorización de supervisor.
- Inventario: permisos, categorías reutilizadas, identidades únicas, Kardex, mermas, stock
  negativo, granel, CSV atómico y round-trip.
- Clientes: validación fiscal, límite contra deuda, baja con adeudo, abonos en efectivo con
  `DEPOSIT`, abonos sin turno, historial ordenado y venta a crédito.
- Reportes: agregados, impuestos, utilidad, pagos, top productos, stock bajo, roles y rango.
- Configuración y respaldos: permisos, normalización de RFC, conservación de pie de ticket,
  sobre/versión, restauración con fechas revividas, rechazo de respaldos inválidos y auditoría.
- Adaptador transaccional nativo: lote atómico, sesión interactiva, enrutamiento de lecturas y
  escrituras por la misma conexión, rollback ante fallo, serialización de units of work y
  fallback del proxy.

Las especificaciones de aceptación están en [`specs/`](specs/).

## Limitaciones y bloqueos actuales

1. **Demo en memoria.** La UI usa `InMemoryDatabase`; al recargar se pierden ventas, usuarios
   creados, configuración, respaldos restaurados y bloqueos. El camino SQLite/Drizzle está
   implementado pero aún no se selecciona en el composition root.
2. **Transacción nativa sin compilación verificada.** `src-tauri/src/db.rs` implementa
   `BEGIN IMMEDIATE` sobre una conexión dedicada y el adaptador TypeScript está cubierto por
   Vitest, pero el entorno actual no tiene Rust/Cargo, por lo que `cargo build` y
   `npm run tauri dev/build` no se han ejecutado. Las escrituras que no pasan por
   `DrizzleCheckoutUnitOfWork` (por ejemplo, las del plugin) comparten el archivo en modo WAL:
   conviene enrutarlas por la misma sesión antes de producción y validar el comportamiento en
   escritorio y móvil.
3. **Ingreso solo con PIN.** No hay inicio de sesión con contraseña (la columna `password_hash`
   existe sin uso), autocambio de PIN, bloqueo por inactividad ni revocación en tiempo real de la
   sesión de UI: un cambio de rol/desactivación se rechaza en el siguiente caso de uso, pero la UI
   puede conservar el snapshot anterior hasta entonces.
4. **Funciones de núcleo sin UI o pendientes.** El descuento manual con PIN existe en
   `CompleteSale` pero la UI de cobro envía `discountCents: 0`; no hay cancelación/anulación de
   ventas; dar de baja productos o clientes no se puede revertir desde la UI; no hay comprobante
   impreso de abono; la importación/exportación es CSV (sin `.xlsx`).
5. **Respaldo demo, no `cajati.sqlite`.** El respaldo descarga/restaura un JSON del estado en
   memoria; no copia el archivo SQLite a USB/carpeta local, no ejecuta `PRAGMA integrity_check` ni
   cifra el contenido, y el JSON incluye hashes de PIN y datos de clientes. La validación del
   respaldo es estructural (no valida entidad por entidad ni exige un administrador activo).
   `ListCustomerPayments` no valida actor y `CompleteSale` no revalida `customer.active`.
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
