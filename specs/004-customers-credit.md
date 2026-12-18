# 004 — Clientes y fiado / crédito local

- **Estado:** Implementado (MVP v0.2), pendiente de aprobación formal.
- **Revisión:** 2026-12-15 — nota de atomicidad SQLite actualizada a la sesión transaccional nativa (autorizada por el propietario del proyecto).
- **Revisión:** 2026-12-16 — nota de estado: persistencia SQLite Wasm/OPFS en navegador, SQLite nativo en Tauri, primer administrador y respaldo no disponible en modos persistentes; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de verificación: puente Rust compilado y probado (14 pruebas), ejecutable y migración 1 verificados; respaldo/restauración nativa Tauri implementados con validación de integridad, esquema y administrador activo; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de cierre de riesgos: `CompleteSale` rechaza cliente inactivo en venta con porción a crédito (`CUSTOMER_INACTIVE`) y `ListCustomerPayments` exige `actorUserId` con usuario activo (`ALL_ROLES`); respaldo SQLite verificado también en web OPFS, respaldo demo validado con Zod completo y sesión de UI sanitizada; suite 148 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de smoke real: verificado en navegador Chromium con SQLite Wasm y OPFS que los datos persisten tras recargar y que respaldo/restauración revierte cambios y refresca sesión/turno; suite 148 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de revisión autorizada: respaldo cifrado v2 (AES-256-GCM + PBKDF2-HMAC-SHA256) con lectura legacy v1 en Tauri, web OPFS y demo; descuentos manuales por línea con PIN en la UI de cobro; smoke E2E web OPFS automatizado (`npm run test:e2e`); suite 158 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-17 — nota de validación: flujo general de la app Tauri de escritorio validado vía WebView2 CDP (incluida persistencia y respaldo/restauración cifrada); guardado/lectura nativo SAF de respaldo, `.sig` y CSV validado en emulador Android API 37 (manual, no CI); suite 180 pruebas/21 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-17 — nota de revisión autorizada: la cancelación total de una venta (`CancelSale`) revierte la deuda de la porción `CREDIT` con reducción con piso 0 dentro de la misma transacción y audita `SALE_CANCELLED`; instaladores MSI/NSIS, smoke Tauri y CI; suite 180 pruebas/21 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Módulo:** `customers` (Clientes y Fiado / Créditos Locales).
- **Fuente:** `cajati-pos-sdd-spec.md` §3, Módulo 4 (RF-04.1, RF-04.2).
- **Depende de:** Módulo 1 (venta a crédito actualiza deuda), Módulo 3 (abonos en efectivo se
  concilian con el turno), Módulo 5 (roles).
- **Implementación:**
  - Dominio y casos de uso: `src/core/domain/entities.ts`,
    `src/core/validators/customers.ts`, `src/core/use-cases/customers/*`,
    `src/core/use-cases/checkout/complete-sale.ts` (crédito y deuda).
  - Puertos y adaptadores: `src/core/ports/repositories.ts`,
    `src/infrastructure/repositories/in-memory/*`, `src/infrastructure/repositories/drizzle/*`.
  - UI: `src/ui/modules/customers/CustomersPage.tsx`,
    `src/ui/components/PaymentModal.tsx` (selección de cliente para venta a crédito),
    `src/ui/composition-root.ts`.

---

## 1. Objetivo

Administrar el directorio de clientes frecuentes con datos fiscales mínimos para una futura
facturación CFDI 4.0, controlar su límite de crédito y saldo pendiente ("fiado"), y registrar
abonos parciales que reduzcan la deuda y, cuando son en efectivo, se reflejen en la caja del
turno.

## 2. Alcance

### Incluido

- Alta, edición y baja lógica de clientes (`active = false`) con nombre, teléfono opcional, RFC
  opcional normalizado a mayúsculas, régimen fiscal opcional (3 dígitos), código postal opcional
  (5 dígitos), límite de crédito en centavos y saldo pendiente inicial 0.
- Gestión de clientes (alta/edición/baja) solo para `ADMIN` y `SUPERVISOR`; consulta del
  directorio para todos los usuarios activos.
- Regla de límite de crédito al editar: no puede quedar por debajo de la deuda actual.
- Baja bloqueada si el cliente tiene saldo pendiente.
- Registro de abonos parciales o totales por cualquier usuario activo (incluido `CASHIER`) en
  efectivo, tarjeta, transferencia o vales; nunca con método `CREDIT`.
- Abonos en efectivo: exigen un turno abierto propiedad del usuario que registra y generan un
  movimiento de caja `DEPOSIT` con `referenceType = 'CUSTOMER_PAYMENT'` para que el corte
  concilie el efectivo.
- Historial de abonos del cliente ordenado del más reciente al más antiguo.
- Venta a crédito desde el POS: exige cliente y valida que la deuda más el crédito no exceda el
  límite (`CREDIT_LIMIT_EXCEEDED`), sumando la deuda al cliente en la transacción de venta.
- Página **Clientes** con búsqueda, insignias de activos/deuda total, formularios y modales de
  abono e historial.

### Fuera de alcance

- Comprobante impreso de abono (el dominio devuelve `CustomerPayment`, pero no existe ticket/
  impresión de abono; solo se muestra el historial en pantalla).
- Facturación CFDI 4.0, complementos de pago o envío de recibos por WhatsApp.
- Intereses, recargos, notas de crédito, condonaciones o castigo de cartera.
- Reactivación de clientes dados de baja (no hay caso de uso ni botón).
- Duplicados/fusión de clientes o estado de cuenta exportable.
- Límite de crédito global o por sucursal; sincronización remota.

---

## 3. Actores

| Actor | Permisos |
| --- | --- |
| Administrador / Supervisor | Crear, editar y dar de baja clientes; consultar directorio e historial; registrar abonos. |
| Cajero | Consultar directorio e historial; registrar abonos de clientes activos (incluido efectivo si tiene turno abierto). No puede crear/editar/dar de baja clientes. |
| Sistema | Valida RFC/régimen/CP, límite contra deuda, propiedad del turno y conciliación de caja; audita operaciones. |

La UI oculta los botones de alta/edición/baja para cajeros, pero la autorización efectiva vive
en `CreateCustomer`, `UpdateCustomer` y `DeactivateCustomer`.

---

## 4. Contratos

### 4.1 Entidades

```ts
export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  rfc: string | null;
  fiscalRegime: string | null;
  zipCode: string | null;
  creditLimitCents: number;   // entero, centavos
  currentDebtCents: number;   // entero, centavos
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** Abono a cuenta. CREDIT no es un método válido para abonos. */
export interface CustomerPayment {
  id: string;
  customerId: string;
  userId: string;
  shiftId: string | null;     // solo para abonos en efectivo
  amountCents: number;        // entero positivo
  method: 'CASH' | 'CARD' | 'TRANSFER' | 'VOUCHER';
  reference: string | null;
  createdAt: Date;
  syncStatus: SyncStatus;
}
```

### 4.2 Entradas (Zod)

```ts
const rfcSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/, 'El RFC no tiene un formato válido.');

const customerWriteSchema = z.object({
  actorUserId: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().max(30).optional(),
  rfc: rfcSchema.optional().or(z.literal('')),
  fiscalRegime: z
    .string()
    .trim()
    .regex(/^\d{3}$/, 'El régimen fiscal debe ser una clave de 3 dígitos.')
    .optional()
    .or(z.literal('')),
  zipCode: z
    .string()
    .trim()
    .regex(/^\d{5}$/, 'El código postal debe tener 5 dígitos.')
    .optional()
    .or(z.literal('')),
  creditLimitCents: z.number().int().min(0).max(100_000_000),
});

const updateCustomerSchema = customerWriteSchema.extend({
  customerId: z.string().trim().min(1).max(64),
});

const deactivateCustomerSchema = z.object({
  actorUserId: z.string().trim().min(1).max(64),
  customerId: z.string().trim().min(1).max(64),
});

const customerPaymentSchema = z.object({
  userId: z.string().trim().min(1).max(64),
  customerId: z.string().trim().min(1).max(64),
  amountCents: z.number().int().positive().max(100_000_000),
  method: z.enum(['CASH', 'CARD', 'TRANSFER', 'VOUCHER']),
  shiftId: z.string().trim().min(1).max(64).optional(),
  reference: z.string().trim().max(120).optional(),
});

const listCustomerPaymentsSchema = z.object({
  actorUserId: z.string().trim().min(1).max(64),
  customerId: z.string().trim().min(1).max(64),
});
```

---

## 5. Reglas de negocio

- **Límite vs. deuda:** al actualizar un cliente, `creditLimitCents < currentDebtCents` lanza
  `INVALID_CREDIT_LIMIT`; no se modifica nada.
- **Baja con adeudo:** `DeactivateCustomer` rechaza con `CUSTOMER_HAS_DEBT` si
  `currentDebtCents > 0`; no existe borrado físico.
- **Venta a crédito:** `CompleteSale` exige `customerId` cuando hay pagos `CREDIT`
  (`CREDIT_REQUIRES_CUSTOMER`), que el cliente exista (`CUSTOMER_NOT_FOUND`), esté activo
  (`CUSTOMER_INACTIVE`, solo cuando hay porción a crédito) y
  `currentDebtCents + creditCents <= creditLimitCents` (`CREDIT_LIMIT_EXCEEDED`); al confirmar
  la venta suma la deuda con `customers.addDebt` dentro de la misma transacción. Una venta
  totalmente en efectivo con un cliente inactivo seleccionado no se bloquea por esta regla.
- **Cancelación de venta con crédito:** `CancelSale` (ver `specs/001-pos-checkout.md` y
  `002-cash-shifts.md`) reduce la deuda del cliente por la porción `CREDIT` con
  `customers.reduceDebt` (con piso 0) en la misma transacción de la cancelación; si el cliente ya
  no existe o la deuda fue modificada, la reducción nunca deja saldo negativo. Si la venta tenía
  porción `CASH`, también se valida el efectivo disponible del turno antes de escribir.
- **Abonos:**
  - Usuario existente y activo (`USER_NOT_FOUND` / `USER_INACTIVE`); cliente existente y activo
    (`CUSTOMER_NOT_FOUND` / `CUSTOMER_INACTIVE`).
  - Importe entero positivo > 0 (Zod) y `amountCents <= currentDebtCents`; en caso contrario
    `CUSTOMER_PAYMENT_EXCEEDS_DEBT`.
  - Método `CASH`: exige `shiftId` (`CUSTOMER_PAYMENT_SHIFT_REQUIRED`) y un turno `OPEN`
    propiedad del mismo usuario (`SHIFT_NOT_FOUND`, `SHIFT_NOT_OPEN`, `SHIFT_ACCESS_DENIED`).
  - Métodos `CARD`, `TRANSFER`, `VOUCHER`: no requieren turno y no generan movimiento de caja;
    `shiftId` queda `null`.
  - El abono reduce `currentDebtCents` y crea el registro en `customer_payments`.
  - Si es efectivo, además inserta un `CashMovement` tipo `DEPOSIT`, `amountCents` igual al
    abono, `referenceType = 'CUSTOMER_PAYMENT'`, `referenceId = payment.id`, notas
    `Abono de ${customer.name}` y `syncStatus = 'PENDING'`. El depósito incrementa el efectivo
    esperado del turno según `specs/001-pos-checkout.md` / `002-cash-shifts.md`.
  - Se audita `CUSTOMER_PAYMENT` con `paymentId`, `amountCents`, `method` y `shiftId`.
- **Historial:** `ListCustomerPayments` exige `actorUserId` (Zod), relee al actor dentro de la
  unidad de trabajo y exige que exista, esté activo y tenga cualquier rol válido (`ALL_ROLES`,
  según `specs/005`); luego `listPayments(customerId)` devuelve los abonos del cliente ordenados
  por `createdAt` descendente (el más reciente primero).
- **Datos fiscales:** RFC se guarda en mayúsculas; cadenas vacías se almacenan como `null`;
  todos los importes son enteros en centavos.

---

## 6. Flujos

### 6.1 Alta / edición / baja de cliente

1. Validar con Zod y verificar rol `ADMIN` o `SUPERVISOR`.
2. Alta: guardar con `currentDebtCents = 0`, `active = true`, fechas de creación/actualización y
   auditar `CUSTOMER_CREATE`.
3. Edición: cargar cliente, validar límite contra deuda actual, actualizar campos y auditar
   `CUSTOMER_UPDATE`.
4. Baja: cargar cliente, rechazar si tiene deuda, marcar `active = false` y auditar
   `CUSTOMER_DEACTIVATE`.
5. La UI **Clientes** busca por nombre, teléfono o RFC; muestra badge de activos y de deuda
   total (`Fiado $…`) de clientes activos; los no administradores/supervisores no ven botones
   de alta/edición/baja.

### 6.2 Registro de abono

1. En **Clientes**, el botón de abono se habilita para clientes activos con deuda > 0; abre modal
   con saldo pendiente, importe (prefijado al saldo), método (Efectivo, Tarjeta, Transferencia,
   Vale) y referencia opcional para métodos no efectivo.
2. Si el método es efectivo y no hay turno activo en sesión, la UI advierte y bloquea; el caso
   de uso también lo rechaza sin `shiftId` o con turno ajeno/cerrado.
3. `RegisterCustomerPayment` valida y, en una sola unidad de trabajo, aplica el abono, inserta
   el `DEPOSIT` si es efectivo y audita.
4. La UI recarga clientes y cierra el modal; muestra errores de negocio en el modal.

### 6.3 Historial

1. El botón de historial llama `ListCustomerPayments` con `actorUserId` del usuario de la sesión
   y `customerId`, y muestra método, referencia, fecha e importe (`+ $…`) en un modal; si no hay
   abonos muestra "Sin abonos registrados".

### 6.4 Venta a crédito desde Caja

1. `PaymentModal` carga clientes con `customers.list()` para el método `CREDIT`.
2. Al confirmar, `CompleteSale` valida límite, guarda la venta y actualiza la deuda del cliente
   en la misma transacción; un fallo posterior revierte también la deuda.

---

## 7. Criterios de aceptación (Gherkin)

### CA-01 — Alta de cliente con datos fiscales

```gherkin
Dado un administrador o supervisor activo
Cuando crea un cliente con RFC "pepj850101abc", régimen "612", CP "06700" y límite $150.00
Entonces el cliente se guarda activo, con RFC "PEPJ850101ABC", deuda $0.00 y límite 15000 centavos
Y se audita CUSTOMER_CREATE
```

### CA-02 — Cajero no gestiona clientes

```gherkin
Dado un usuario con rol Cajero
Cuando intenta crear, editar o dar de baja un cliente
Entonces se rechaza con PERMISSION_DENIED
Y no se modifica el directorio
```

### CA-03 — Validación fiscal

```gherkin
Cuando se registra un cliente con RFC inválido, régimen que no tiene 3 dígitos o CP que no tiene 5 dígitos
Entonces Zod rechaza la solicitud antes de escribir
Y no se crea ningún cliente
```

### CA-04 — Límite no puede quedar bajo la deuda

```gherkin
Dado un cliente con deuda de $19.00
Cuando se intenta editar su límite de crédito a $10.00
Entonces se rechaza con INVALID_CREDIT_LIMIT
Y el cliente conserva su límite y deuda
```

```gherkin
Dado un cliente con deuda de $19.00
Cuando se edita su límite a $50.00
Entonces el límite se actualiza y la deuda permanece en $19.00
```

### CA-05 — Baja con adeudo bloqueada

```gherkin
Dado un cliente con saldo pendiente mayor a cero
Cuando un supervisor intenta darlo de baja
Entonces se rechaza con CUSTOMER_HAS_DEBT
Y el cliente sigue activo
```

### CA-06 — Abono en efectivo concilia caja

```gherkin
Dado un cliente con deuda de $19.00 y un turno abierto de la cajera Ana
Cuando Ana registra un abono en efectivo de $10.00
Entonces la deuda baja a $9.00
Y se crea un CustomerPayment de $10.00 con shiftId del turno
Y se inserta un CashMovement DEPOSIT de $10.00 con referenceType CUSTOMER_PAYMENT y referenceId del abono
Y se audita CUSTOMER_PAYMENT
```

### CA-07 — Abono excede deuda o sin turno

```gherkin
Dado un cliente con deuda de $19.00
Cuando se intenta un abono de $20.00
Entonces se rechaza con CUSTOMER_PAYMENT_EXCEEDS_DEBT sin cambios
```

```gherkin
Cuando se registra un abono en efectivo sin shiftId
Entonces se rechaza con CUSTOMER_PAYMENT_SHIFT_REQUIRED sin cambios
```

### CA-08 — Turno ajeno en abono en efectivo

```gherkin
Dado un turno abierto de Ana
Cuando otro usuario intenta registrar un abono en efectivo usando ese turno
Entonces se rechaza con SHIFT_ACCESS_DENIED
Y no se reduce la deuda ni se inserta depósito
```

### CA-09 — Abono con tarjeta/transferencia no requiere turno

```gherkin
Dado un cliente con deuda y sin turno abierto
Cuando se registra un abono con tarjeta, transferencia o vale
Entonces la deuda se reduce y el pago queda con shiftId null
Y no se crea ningún CashMovement
```

### CA-10 — Historial ordenado

```gherkin
Dado un cliente con dos abonos registrados en fechas distintas
Cuando se consulta su historial
Entonces los abonos se devuelven del más reciente al más antiguo
```

### CA-11 — Venta a crédito dentro y fuera de límite

```gherkin
Dado un cliente con límite suficiente
Cuando se registra una venta con pago CREDIT
Entonces la venta se confirma y la deuda del cliente aumenta por el importe a crédito
```

```gherkin
Dado un cliente sin crédito disponible o una venta a crédito sin cliente
Cuando se intenta confirmar
Entonces se rechaza con CREDIT_LIMIT_EXCEEDED o CREDIT_REQUIRES_CUSTOMER
Y no se registra venta ni deuda
```

---

## 8. Errores

| Código | Causa |
| --- | --- |
| `CUSTOMER_NOT_FOUND` | Cliente inexistente en edición, abono o venta a crédito |
| `CUSTOMER_INACTIVE` | Cliente dado de baja en abono o en venta con porción a crédito |
| `INVALID_CREDIT_LIMIT` | Nuevo límite menor que la deuda actual |
| `CUSTOMER_HAS_DEBT` | Baja de cliente con saldo pendiente |
| `CUSTOMER_PAYMENT_EXCEEDS_DEBT` | Abono mayor al saldo pendiente |
| `CUSTOMER_PAYMENT_SHIFT_REQUIRED` | Abono en efectivo sin `shiftId` |
| `CREDIT_REQUIRES_CUSTOMER` | Venta con pago `CREDIT` sin cliente (checkout) |
| `CREDIT_LIMIT_EXCEEDED` | Venta a crédito excede el límite (checkout) |
| `SHIFT_NOT_FOUND` / `SHIFT_NOT_OPEN` / `SHIFT_ACCESS_DENIED` | Turno inexistente, cerrado o de otro usuario en abono en efectivo |
| `USER_NOT_FOUND` / `USER_INACTIVE` / `PERMISSION_DENIED` | Usuario inexistente/inactivo o rol sin permiso de gestión |

Los errores de formato (nombre vacío, RFC/régimen/CP inválidos, importe o método inválido) los
rechaza Zod antes de la transacción.

---

## 9. Persistencia

- Tablas existentes: `customers`, `customer_payments`, `cash_movements`, `sales` (referencia
  opcional a cliente), `audit_logs`.
- No se requiere migración nueva: `customers` ya incluye `rfc`, `fiscal_regime`, `zip_code`,
  `credit_limit_cents`, `current_debt_cents`, `active`, fechas y `sync_status`;
  `customer_payments` ya incluye `shift_id`, `method` restringido a `CASH|CARD|TRANSFER|VOUCHER`
  y `sync_status`.
- `customer_payments` es de solo inserción; la deuda del cliente y el pago (más el `DEPOSIT` en
  efectivo) se actualizan en la misma unidad de trabajo.
- En memoria el rollback es atómico por snapshot. El adaptador Drizzle implementa los contratos y
  se apoya en la sesión transaccional nativa de `specs/001-pos-checkout.md` (`BEGIN IMMEDIATE` en
  una conexión dedicada del pool Rust único), verificada 2026-12-16 con `cargo test --lib` (14
  pruebas), build Tauri debug y arranque del ejecutable con base nueva íntegra.
- Actualización 2026-12-16: la UI ya consume el adaptador Drizzle mediante `bootstrapApp()`:
  SQLite Wasm/OPFS en navegador, SQLite nativo en Tauri y seed en memoria solo con `?demo=1` (o
  fallback `:memory:` con aviso si falta OPFS).

---

## 10. Pruebas

- `src/core/use-cases/customers/customers.test.ts`:
  - Creación permitida a administrador/supervisor y rechazada a cajero; normalización de RFC y
    estado inicial (`currentDebtCents = 0`, `active = true`); auditoría `CUSTOMER_CREATE`.
  - Validación Zod de RFC, régimen fiscal y código postal sin escribir en la base.
  - Límite de crédito no puede bajar de la deuda; actualización válida conserva la deuda.
  - Baja bloqueada con adeudo (`CUSTOMER_HAS_DEBT`).
  - Abono en efectivo: reduce deuda, crea `DEPOSIT` con `referenceType = 'CUSTOMER_PAYMENT'`,
    audita y se refleja en el resumen/efectivo esperado del turno.
  - Rechazo de abonos que exceden deuda, sin turno abierto para efectivo y con turno ajeno.
  - Abonos con tarjeta/transferencia no requieren turno ni generan movimiento de caja.
  - Validación de método de abono (no `CREDIT`) y usuario activo.
  - Historial ordenado del más reciente al más antiguo; autorizado para cualquier rol activo y
    rechazo de actores inexistentes, inactivos o con rol inválido, además de `actorUserId` vacío.
  - Venta a crédito con cliente inactivo rechazada con `CUSTOMER_INACTIVE` sin crear venta ni
    deuda; venta en efectivo con ese mismo cliente permitida.
- Flujos de venta a crédito y actualización/rollback de deuda cubiertos en
  `src/core/use-cases/checkout/complete-sale.test.ts`; reversión de deuda por cancelación total
  cubierta en `src/core/use-cases/checkout/cancel-sale.test.ts`.
- Suite completa (actualización 2026-12-17): **180 pruebas en verde** en 21 archivos
  (`npm test`), 14 pruebas Rust (`cargo test --lib`), `npx tsc --noEmit`, `npm run build`, build
  Tauri debug/release, instaladores MSI/NSIS y smoke web/Tauri limpios. El smoke E2E web OPFS
  automatizado (`npm run test:e2e`) cubre persistencia de datos y respaldo/restauración cifrada con
  firma `.sig` en navegador real; el smoke Tauri cubre el flujo de escritorio con reinicio.

---

## 11. Riesgos

1. **Sin comprobante impreso de abono.** RF-04.2 menciona emisión de comprobante de abono; el
   dominio registra el pago y la UI muestra el historial, pero no existe ticket imprimible ni
   envío al cliente.
2. **Atomicidad SQLite nativa verificada en ejecución.** Misma sesión transaccional de
   `specs/001-pos-checkout.md` que el checkout: verificado 2026-12-16 con `cargo test --lib`
   (14 pruebas), build Tauri debug y arranque del ejecutable con base nueva en WAL e
   `integrity_check = ok`. La UI usa SQLite Wasm/OPFS en navegador, SQLite nativo en Tauri y
   memoria solo con `?demo=1` (o fallback `:memory:` con aviso). El flujo general de la app Tauri
   de escritorio se validó el 2026-12-17 vía WebView2 CDP y smoke automatizado; el guardado/lectura
   nativo SAF de respaldo, `.sig` y CSV se validó el 2026-12-17 en emulador Android API 37
   (manual, no CI).
3. **Cliente inactivo en venta a crédito (resuelto 2026-12-16).** `CompleteSale` valida
   `customer.active` dentro del bloque de crédito y rechaza con `CUSTOMER_INACTIVE` antes de
   escribir; la UI sigue listando solo clientes activos para la selección.
4. **Sin reactivación de clientes.** La baja lógica es terminal desde la UI y no existe caso de
   uso de reactivación.
5. **Datos fiscales sin CFDI.** RFC/régimen/CP se almacenan y validan para preparación de CFDI
   4.0, pero no hay facturación, complemento de pago ni cancelación fiscal.
6. **Historial autorizado (resuelto 2026-12-16).** `ListCustomerPayments` exige `actorUserId` y
   valida un usuario activo de cualquier rol (`ALL_ROLES`), conforme a `specs/005`; la UI envía el
   identificador del usuario de la sesión sanitizada.
