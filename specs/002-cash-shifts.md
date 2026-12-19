# 002 — Control de caja y turnos (X / Z)

- **Estado:** Cerrado (MVP v0.2) — implementado y aprobado.
- **Revisión:** 2026-12-15 — nota de atomicidad SQLite actualizada a la sesión transaccional nativa (autorizada por el propietario del proyecto).
- **Revisión:** 2026-12-16 — nota de estado: persistencia SQLite Wasm/OPFS en navegador, SQLite nativo en Tauri, primer administrador y respaldo no disponible en modos persistentes; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de estado: puente Rust verificado (compilación, 14 pruebas, ejecutable y migraciones) y respaldo/restauración nativa Tauri implementados; la restauración exige integridad, esquema y administrador activo; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de cierre de riesgos: respaldo SQLite verificado también en web OPFS, validación Zod completa del respaldo demo, sesión de UI sanitizada (`SessionUser`) y refrescada tras restaurar respaldo; suite 148 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de smoke real y corrección: en navegador Chromium con SQLite Wasm y OPFS la cabecera POS mostraba 0 ventas tras recargar/iniciar sesión aunque el turno estuviera abierto; se añadió `hydrateShiftSummary` en `pos-store` y `refreshActiveShift` (login/recarga/restauración) y se verificó `VENTAS 1 / VENDIDO $18.00 / PROMEDIO $18.00` tras recargar y tras restaurar respaldo; prueba en `src/ui/store/pos-store.test.ts`; suite 148 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de revisión autorizada: respaldo cifrado v2 (AES-256-GCM + PBKDF2-HMAC-SHA256) con lectura legacy v1; descuentos manuales por línea con PIN ya expuestos en la UI de cobro (afectan el total y el efectivo esperado a través de las ventas registradas, sin cambiar las fórmulas de caja); smoke E2E web OPFS automatizado (`npm run test:e2e`); suite 158 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-17 — nota de validación: turno, venta con descuento/PIN, respaldo cifrado y restauración validados en la app Tauri de escritorio vía WebView2 CDP, incluida persistencia tras recarga e reinicio del proceso; guardado/lectura nativo SAF de respaldo, `.sig` y CSV validado en emulador Android API 37 (manual, no CI); suite 180 pruebas/21 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-17 — nota de revisión autorizada: ventas del turno (`ListShiftSales`) y cancelación total (`CancelSale`) para ventas completadas del turno abierto propio con motivo y PIN de supervisor/administrador; devolución de stock (`RETURN`), reversión de deuda de crédito, validación de efectivo para el reembolso `CASH`, movimiento informativo `SALE_CANCEL` y auditoría `SALE_CANCELLED`; instaladores MSI/NSIS, smoke Tauri y CI; suite 180 pruebas/21 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-18 — nota de revisión autorizada (deuda técnica MVP): devoluciones parciales por ítem (`ReturnSale`), búsqueda de venta por folio (`LookupSale`) y cancelación total de ventas de cualquier turno con turno propio abierto; nuevo movimiento `SALE_REFUND` que sí se resta en `calculateExpectedCash`, `SALE_CANCEL` informativo solo para el mismo turno, `ShiftSummary.returnsCents`/`refundCashCents`, `summarizeShift(..., saleReturns = [])` conciliado; exportación CSV del corte/resumen (`shiftSummaryToCsv`, botón `CSV`); migración v2 (`sale_returns*` + enum actualizado); suite 214 pruebas/23 archivos y 14 Rust; se conservan CA-01 a CA-10, CA-11 se amplía y se agregan CA-12 a CA-14.
- **Revisión:** 2026-12-19 — nota de alcance: la firma de código con CA, las certificaciones y el empaquetado/firma de distribución (MSI/NSIS, APK/AAB Android de release, tiendas) no son pendientes del proyecto y son responsabilidad de quien use o distribuya el proyecto; los instaladores locales se generan sin firma; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-19 — nota de cierre formal (autorizada por el propietario del proyecto): spec cerrada y aprobada sobre el MVP v0.2; CI (`.github/workflows/ci.yml`) queda como opcional y no bloqueante, con su ejecución en GitHub Actions dada por cerrada; las fases futuras (CFDI 4.0, sincronización remota, ESC/POS nativo, terminales de pago, impuestos configurables, etc.) quedan pendientes de decisión futura y no son deuda activa; criterios de aceptación sin cambios.
- **Módulo:** `cash-shifts` (Control de Caja y Turnos).
- **Fuente:** `cajati-pos-sdd-spec.md` §3, Módulo 3 (RF-03.1, RF-03.2, RF-03.3).
- **Depende de:** Módulo 1 (ventas, devoluciones y cancelación), Módulo 5 (usuarios/roles).
- **Implementación:**
  - Dominio y casos de uso: `src/core/domain/shift.ts`, `src/core/domain/returns.ts`,
    `src/core/validators/{shifts,checkout}.ts`, `src/core/use-cases/shifts/*`,
    `src/core/use-cases/checkout/{return-sale,cancel-sale,lookup-sale,list-shift-sales}.ts`.
  - Puertos y adaptadores: `src/core/ports/repositories.ts`,
    `src/infrastructure/repositories/drizzle/*` (con `Clock` inyectado).
  - UI: `src/ui/modules/shifts/ShiftPage.tsx`, `CloseShiftModal.tsx`, `CutXModal.tsx`,
    `CashMovementModal.tsx`, `ShiftSalesModal.tsx`, `src/ui/store/session-store.ts` y
    `src/ui/App.tsx`.

---

## 1. Objetivo

Controlar el efectivo de cada cajero durante su jornada: apertura con fondo inicial, entradas y
salidas de efectivo ajenas a ventas, consulta parcial (corte X), cierre definitivo con conteo
ciego (corte Z) y diferencia entre efectivo esperado y declarado.

Todo movimiento de caja debe quedar registrado de forma inmutable y auditable. El cierre de un
turno bloquea nuevas ventas sobre ese turno.

## 2. Alcance

### Incluido

- Apertura de turno con fondo inicial y validación de un solo turno abierto por usuario.
- Retiros, depósitos y gastos de caja con motivo y validación de efectivo disponible.
- Corte X de solo lectura: ventas, impuestos, desglose por método de pago y efectivo esperado.
- Corte Z: conteo ciego, efectivo esperado, diferencia (sobrante/faltante), cierre y auditoría.
- Bloqueo automático de cobros y movimientos sobre turnos cerrados.
- Listado de ventas del turno (`ListShiftSales`), búsqueda de venta por folio (`LookupSale`),
  devoluciones parciales por ítem (`ReturnSale`) y cancelación total de ventas de cualquier turno
  (`CancelSale`) con turno propio abierto, motivo y PIN de supervisor/administrador
  (actualización 2026-12-18).
- Exportación CSV del corte/resumen de turno (`shiftSummaryToCsv`, botón `CSV` en `CutXModal`)
  y resumen conciliado con devoluciones y reembolsos en efectivo.
- Página **Turnos** para operar el ciclo completo desde la UI, incluido **Ventas del turno**.

### Fuera de alcance

- Arqueo por denominaciones (desglose de billetes/monedas).
- Impresión nativa ESC/POS o exportación PDF del corte (solo `window.print()` y CSV).
- Sincronización remota.

---

## 3. Actores

| Actor | Permisos |
| --- | --- |
| Cajero | Abrir su turno, consultar su corte X, registrar movimientos de su caja, cerrar su turno. |
| Supervisor / Administrador | Los mismos permisos sobre su propio turno; autoriza con su PIN (sin cambiar la sesión del cajero) devoluciones parciales y cancelaciones totales. En esta entrega no cierran turnos ajenos. |
| Sistema | Calcula efectivo esperado, valida estados y registra auditoría. |

La autorización se aplica en los casos de uso; la UI solo refleja el resultado.

---

## 4. Contratos

### 4.1 Entidades

```ts
export type CashMovementType =
  | 'OPENING'
  | 'SALE'
  | 'SALE_CANCEL'
  | 'SALE_REFUND'
  | 'WITHDRAWAL'
  | 'DEPOSIT'
  | 'EXPENSE';

export interface CashMovement {
  id: string;
  shiftId: string;
  userId: string;
  type: CashMovementType;
  amountCents: number;      // entero positivo
  referenceType: string | null; // 'SALE' | 'SALE_RETURN' | null
  referenceId: string | null;   // saleId o returnId según referenceType
  notes: string | null;
  createdAt: Date;
  syncStatus: SyncStatus;
}

export interface CashShift {
  id: string;
  userId: string;
  openedAt: Date;
  closedAt: Date | null;
  openingCashCents: number;
  expectedCashCents: number | null;
  declaredCashCents: number | null;
  differenceCents: number | null;
  notes: string | null;
  status: 'OPEN' | 'CLOSED';
}

export interface AuditLogEntry {
  id: string;
  userId: string | null;
  authorizerUserId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  detailsJson: string | null;
  createdAt: Date;
}
```

### 4.2 Entradas (Zod)

```ts
const openShiftSchema = z.object({
  userId: z.string().trim().min(1).max(64),
  openingCashCents: z.number().int().min(0).max(100_000_000),
});

const cashMovementSchema = z.object({
  shiftId: z.string().trim().min(1).max(64),
  userId: z.string().trim().min(1).max(64),
  type: z.enum(['WITHDRAWAL', 'DEPOSIT', 'EXPENSE']),
  amountCents: z.number().int().positive().max(100_000_000),
  notes: z.string().trim().max(300).optional(),
});

const closeShiftSchema = z.object({
  shiftId: z.string().trim().min(1).max(64),
  userId: z.string().trim().min(1).max(64),
  declaredCashCents: z.number().int().min(0).max(100_000_000),
  notes: z.string().trim().max(500).optional(),
});

const shiftSummarySchema = z.object({
  shiftId: z.string().trim().min(1).max(64),
  userId: z.string().trim().min(1).max(64),
});
```

### 4.3 Resumen de turno

```ts
export interface ShiftPaymentTotal {
  method: PaymentMethod;
  count: number;
  amountCents: number;
}

export interface ShiftSummary {
  shift: CashShift;
  salesCount: number;
  grossSalesCents: number;
  cashSalesCents: number;       // ventas en efectivo netas de devoluciones
  taxIvaCents: number;
  taxIepsCents: number;
  discountCents: number;
  payments: ShiftPaymentTotal[];
  movements: CashMovement[];    // excluye OPENING y SALE; incluye SALE_CANCEL y SALE_REFUND
  withdrawalsCents: number;
  depositsCents: number;
  expensesCents: number;
  /** Devoluciones parciales procesadas en el turno. */
  returnsCents: number;
  /** Efectivo reembolsado mediante movimientos `SALE_REFUND` (devoluciones parciales y cancelaciones de otro turno). */
  refundCashCents: number;
  expectedCashCents: number;
  generatedAt: Date;
}
```

---

## 5. Reglas de efectivo

```text
efectivo esperado =
    fondo inicial
  + ventas en efectivo del turno (COMPLETED)
  + depósitos
  − retiros
  − gastos
  − movimientos SALE_REFUND

diferencia = efectivo declarado − efectivo esperado
```

- Solo se suman pagos `CASH` de ventas `COMPLETED` del turno. El cambio entregado no se suma
  porque el pago registra el importe aplicado, no el billete recibido. Las ventas `CANCELLED`
  quedan excluidas de `cashSalesOf`.
- El movimiento `OPENING` se guarda para trazabilidad, pero **no** se suma: el fondo inicial
  ya está representado por `openingCashCents`. Evita doble conteo.
- `SALE_REFUND` resta en el efectivo esperado: es el efectivo que sale de la caja por una
  devolución parcial (`referenceType = 'SALE_RETURN'`, `referenceId = returnId`) o por la
  cancelación de una venta de **otro** turno (`referenceType = 'SALE'`, `referenceId = saleId`).
  `ReturnSale` solo lo inserta si el reembolso en efectivo es > 0; `CancelSale` siempre inserta un
  movimiento de caja en cancelaciones (aunque el importe sea 0).
- En la cancelación de una venta del **mismo** turno, el movimiento es `SALE_CANCEL` informativo y
  **no** se resta en la fórmula: la venta cancelada deja de sumar en `cashSalesOf`, por lo que
  restarlo otra vez descontaría el reembolso dos veces. Los movimientos `WITHDRAWAL`, `DEPOSIT` y
  `EXPENSE` conservan su efecto en el esperado.
- `summarizeShift(shift, sales, movements, generatedAt, saleReturns = [])` netea las devoluciones
  parciales del turno en ventas brutas, impuestos, descuentos, pagos y `cashSalesCents =
  cashSalesOf − refundCashCents`, y expone `returnsCents` y `refundCashCents`. Los movimientos
  operativos del resumen excluyen `OPENING` y `SALE` e incluyen `SALE_CANCEL` y `SALE_REFUND`.
- Un retiro o gasto no puede exceder el efectivo esperado disponible al momento.
- El cierre usa conteo ciego: la UI no muestra el esperado antes de confirmar.
- `diferencia > 0` es sobrante, `< 0` faltante, `0` cuadre.

---

## 6. Flujos

### 6.1 Apertura

1. Validar entrada con Zod.
2. Verificar usuario existente y activo.
3. Verificar que no tenga otro turno `OPEN`.
4. Crear turno `OPEN` y movimiento `OPENING`.
5. Registrar auditoría `SHIFT_OPEN`.

### 6.2 Movimiento de caja

1. Validar entrada y que el turno exista, esté `OPEN` y pertenezca al usuario.
2. Para `EXPENSE`, exigir motivo (`notes`).
3. Para retiro/gasto, validar efectivo esperado suficiente.
4. Insertar movimiento inmutable con `syncStatus = PENDING`.
5. Auditar `CASH_WITHDRAWAL`, `CASH_DEPOSIT` o `CASH_EXPENSE`.

### 6.3 Corte X

1. Cargar turno, ventas y movimientos.
2. Verificar que el turno pertenezca al usuario.
3. Calcular resumen y efectivo esperado sin modificar nada.

### 6.4 Corte Z

1. Validar entrada.
2. Cargar turno abierto y verificar propietario.
3. Calcular resumen y esperado.
4. Calcular diferencia contra el conteo declarado.
5. Actualizar turno: `CLOSED`, `closedAt`, esperado, declarado, diferencia y notas.
6. Auditar `SHIFT_CLOSE` con el desglose.
7. Devolver turno cerrado y resumen.

### 6.5 Devoluciones, cancelación y ventas de turno (actualización 2026-12-18)

1. `ListShiftSales` valida con Zod `shiftId` y `userId`, verifica que el turno pertenezca al
   usuario (abierto o cerrado) y devuelve sus ventas ordenadas por `createdAt` descendente con
   desempate por `folio` descendente.
2. `LookupSale` valida `lookupSaleSchema` (`folio` entero positivo ≤ 999 999 999, `shiftId`,
   `userId`), exige turno `OPEN` propio y devuelve `{ sale, returns }` (o `SALE_NOT_FOUND`) sin
   escribir; permite ubicar ventas de turnos cerrados o ajenos y sus devoluciones previas.
3. `ReturnSale` valida `returnSaleSchema` (venta, turno, usuario, motivo 3–300, 1–200 líneas únicas
   `saleLineId`/`quantity` > 0 ≤ 100 000, autorizador y PIN 4–6 dígitos). La autorización por
   `AuthorizeSupervisor` corre en su propia transacción antes de la devolución para que los
   intentos fallidos de PIN persistan aunque la devolución se rechace. Dentro de la unidad de
   trabajo exige turno `OPEN` propio, venta `COMPLETED` (de ese u otro turno), no devuelta por
   completo y cantidades dentro de lo vendido menos lo devuelto; valida el efectivo disponible con
   `calculateExpectedCash` (`INSUFFICIENT_CASH`), crea `SaleReturn` + ítems + pagos `PENDING`,
   Kardex `RETURN` (`referenceType = 'SALE_RETURN'`, `referenceId = returnId`) solo para productos
   inventariables, reduce deuda por la porción `CREDIT` y registra `SALE_REFUND`
   (`referenceType = 'SALE_RETURN'`) si el reembolso en efectivo es > 0; audita `SALE_RETURNED` y
   publica `sale.returned` tras confirmar (ver `specs/001-pos-checkout.md` §6.3 y §7.1).
4. `CancelSale` valida `saleId`, `shiftId`, `userId`, `reason` (3–300 caracteres) y autorización
   (supervisor/administrador activo con PIN 4–6 dígitos). La autorización corre en su propia
   transacción para que los intentos fallidos de PIN persistan aunque la cancelación se rechace.
   Dentro de la unidad de trabajo exige que el turno esté `OPEN` y sea del usuario, que la venta
   exista, esté `COMPLETED` y no tenga devoluciones parciales (`SALE_NOT_FOUND`/
   `SALE_NOT_CANCELLABLE`); puede pertenecer a ese turno o a un turno cerrado/ajeno.
5. Calcula el efectivo disponible con las ventas/movimientos actuales; si la porción `CASH` de la
   venta excede el disponible, rechaza con `INSUFFICIENT_CASH` sin escribir.
6. Aplica en la misma transacción: movimientos `RETURN` por cada línea de producto inventariable,
   reducción de deuda del cliente por la porción `CREDIT` (con piso 0) y **siempre** un movimiento
   de caja con `referenceType = 'SALE'`/`referenceId = sale.id`: `SALE_CANCEL` informativo y
   `cancelledInShiftId = null` si la venta es del turno actual; `SALE_REFUND` con
   `cancelledInShiftId = currentShift.id` si es de otro turno (conservando `sale.shiftId` original).
   Marca la venta `CANCELLED` con `cancelledAt`/`cancelledByUserId`/`cancellationReason`, audita
   `SALE_CANCELLED` (folio, motivo, total, efectivo reembolsado, crédito revertido, devoluciones,
   turno fuente/destino, tipo e id del movimiento de caja y disponible) y publica `sale.cancelled`
   tras confirmar.
7. En la UI, **Turnos → Ventas del turno** muestra las ventas con estado, total y motivo; la
   búsqueda por folio (`Buscar venta por folio (cualquier turno)`/`Buscar folio`) trae cualquier
   venta y su historial de devoluciones. El detalle ofrece **Devolver productos** (cantidades
   limitadas a lo pendiente, motivo y PIN) y **Cancelar venta** (habilitada solo sin devoluciones,
   con `Motivo de cancelación` y PIN). Si el efectivo no alcanza o la autorización falla, se
   muestra el error seguro sin afirmar éxito; al completar se refresca el resumen.

### 6.6 Flujo de UI

1. `App.tsx` hidrata el turno abierto del usuario activo en `useSessionStore`; la navegación
   lateral alterna entre **Caja** y **Turnos**.
2. Sin turno, `ShiftPage` muestra el formulario de apertura con fondo inicial; al abrirlo se
   actualiza la sesión y se muestra un aviso.
3. Con turno abierto, `ShiftPage` carga el resumen (`GetShiftSummary`) y presenta efectivo
   esperado, ventas, tickets, impuestos, desglose por método, **Ventas en efectivo**,
   **Reembolsos en efectivo** y **Devoluciones (netas en ventas)**, además de movimientos.
4. **Corte X** abre `CutXModal` con un comprobante imprimible de solo lectura, el resumen
   conciliado (devoluciones netas y reembolsos en efectivo) y un botón **CSV** que guarda
   `shiftSummaryToCsv(summary)` con el diálogo nativo o descarga web; cancelar el diálogo o un
   error se informa sin afirmar que se exportó.
5. **Retiro / Depósito / Gasto** abren `CashMovementModal` con validación local y de servidor;
   al guardar se recarga el resumen.
6. **Cerrar turno** abre `CloseShiftModal` con conteo ciego (no muestra el esperado antes de
   confirmar). Al cerrar se muestra el **Corte Z** con declarado, diferencia y notas; luego se
   limpia el carrito, se reinicia el resumen de ventas y se bloquea el cobro.
7. `usePosHotkeys` valida el turno antes de abrir el pago con `F1`; `CartPanel` deshabilita el
   cobro y muestra el aviso correspondiente cuando no hay turno abierto.

---

## 7. Criterios de aceptación (Gherkin)

### CA-01 — Apertura de turno

```gherkin
Dada una cajera activa sin turno abierto
Cuando abre caja con $500.00 de fondo
Entonces se crea un turno OPEN con $500.00
Y se registra un movimiento OPENING por $500.00
Y se audita SHIFT_OPEN
```

### CA-02 — Un solo turno abierto

```gherkin
Dado un usuario con un turno OPEN
Cuando intenta abrir otro turno
Entonces se rechaza con SHIFT_ALREADY_OPEN
Y no se crea un segundo turno
```

### CA-03 — Retiro dentro del disponible

```gherkin
Dado un turno con $500.00 de fondo y $190.00 en ventas de efectivo
Cuando registra un retiro de seguridad de $200.00 con motivo
Entonces el efectivo esperado baja a $490.00
Y el movimiento queda auditable con syncStatus PENDING
```

### CA-04 — Retiro excedido

```gherkin
Dado un efectivo esperado de $100.00
Cuando intenta retirar $150.00
Entonces se rechaza con INSUFFICIENT_CASH
Y no se inserta el movimiento
```

### CA-05 — Gasto con motivo obligatorio

```gherkin
Cuando registra un gasto sin motivo
Entonces se rechaza con CASH_MOVEMENT_NOTES_REQUIRED
```

### CA-06 — Corte X no cierra

```gherkin
Dado un turno abierto con ventas en efectivo y tarjeta
Cuando solicita el corte X
Entonces recibe ventas, impuestos, desglose por método y efectivo esperado
Y el turno sigue OPEN
```

### CA-07 — Corte Z con faltante

```gherkin
Dado un turno con efectivo esperado de $690.00
Cuando declara $680.00 en el conteo ciego
Entonces la diferencia es −$10.00 (faltante)
Y el turno queda CLOSED
Y se audita SHIFT_CLOSE
```

### CA-08 — Turno cerrado bloquea operaciones

```gherkin
Dado un turno cerrado
Cuando intenta cobrar o registrar un movimiento
Entonces se rechaza con SHIFT_NOT_OPEN
```

### CA-09 — Acceso a turno ajeno

```gherkin
Dado un turno de otra cajera
Cuando intenta consultar su resumen o cerrarlo
Entonces se rechaza con SHIFT_ACCESS_DENIED
Y no se altera el turno
```

### CA-10 — Validación de importes

```gherkin
Dado un importe negativo, decimal o mayor al máximo permitido
Cuando invoca apertura, movimiento o cierre
Entonces Zod rechaza la solicitud antes de escribir
```

### CA-11 — Cancelación total de venta (mismo turno o turno cerrado/ajeno; actualización 2026-12-18)

```gherkin
Dada una venta COMPLETED de cualquier turno, sin devoluciones parciales, y un turno OPEN propio
Cuando el cajero la cancela indicando motivo y PIN de supervisor/administrador
Entonces la venta queda CANCELLED, el stock se devuelve por Kardex RETURN y la deuda se reduce
Y si el efectivo disponible no alcanza para el reembolso se rechaza con INSUFFICIENT_CASH
Y si la venta es del turno actual se registra SALE_CANCEL informativo y cancelledInShiftId queda null
Y si la venta es de otro turno se conserva su shiftId original, se registra SALE_REFUND y cancelledInShiftId es el turno actual
Y se audita SALE_CANCELLED y se publica sale.cancelled
Y el efectivo esperado excluye la venta cancelada del mismo turno sin restar SALE_CANCEL dos veces y sí resta SALE_REFUND
```

### CA-12 — Devolución parcial y reembolso en caja (actualización 2026-12-18)

```gherkin
Dada una venta COMPLETED de cualquier turno con pago mixto o crédito y productos inventariables
Y un turno OPEN propio con efectivo suficiente
Cuando el cajero registra una devolución parcial con motivo y PIN de supervisor/administrador
Entonces se crea un SaleReturn PENDING con importes prorrateados en centavos enteros
Y se registra Kardex RETURN con referenceType SALE_RETURN y referenceId del return
Y se reduce la deuda por la porción CREDIT y se registra SALE_REFUND por la porción CASH
Y el efectivo esperado resta el SALE_REFUND y el resumen del turno expone returnsCents y refundCashCents conciliados
Y se audita SALE_RETURNED y se publica sale.returned
Cuando la cantidad excede lo vendido menos lo devuelto, la venta ya está devuelta por completo o el efectivo no alcanza
Entonces se rechaza con RETURN_QUANTITY_EXCEEDED, SALE_FULLY_RETURNED o INSUFFICIENT_CASH sin modificar el turno
```

### CA-13 — Búsqueda por folio de ventas de otros turnos (actualización 2026-12-18)

```gherkin
Dado un turno OPEN propio y una venta COMPLETED de un turno cerrado o ajeno
Cuando el cajero busca la venta por folio con LookupSale
Entonces obtiene la venta y sus devoluciones previas sin escribir datos
Cuando el folio no existe, no es válido o el turno propio no está abierto o es ajeno
Entonces se rechaza con SALE_NOT_FOUND, validación Zod, SHIFT_NOT_OPEN o SHIFT_ACCESS_DENIED sin modificar datos
```

### CA-14 — Exportación CSV del corte/resumen (actualización 2026-12-18)

```gherkin
Dado un turno propio con ventas, devoluciones y movimientos
Cuando el usuario exporta el CSV del corte desde CutXModal
Entonces se genera un archivo RFC 4180 con el resumen conciliado mediante shiftSummaryToCsv
Y se guarda con el diálogo nativo o descarga web, sin afirmar éxito si se cancela o falla
```

---

## 8. Errores nuevos

| Código | Causa |
| --- | --- |
| `SHIFT_ALREADY_OPEN` | El usuario ya tiene un turno abierto |
| `SHIFT_ACCESS_DENIED` | El turno pertenece a otro usuario |
| `INSUFFICIENT_CASH` | Retiro/gasto mayor al efectivo disponible o reembolso de devolución/cancelación mayor al efectivo esperado |
| `CASH_MOVEMENT_NOTES_REQUIRED` | Gasto sin motivo |
| `SALE_NOT_FOUND` | Venta inexistente al cancelar, devolver o buscar por folio |
| `SALE_NOT_CANCELLABLE` | Venta ya cancelada, no `COMPLETED` o con devoluciones parciales (no se puede cancelar por completo) |
| `RETURN_QUANTITY_EXCEEDED` | Línea ajena a la venta o cantidad acumulada mayor a la vendida en una devolución |
| `SALE_FULLY_RETURNED` | La venta ya fue devuelta por completo |

---

## 9. Persistencia

- Esquema Drizzle (16 tablas): `cash_shifts`, `cash_movements`, `audit_logs` y el resto de
  entidades; las devoluciones usan `sale_returns`, `sale_return_items` y `sale_return_payments`.
- Migración v2 (`0001_deep_scarecrow.sql` Drizzle / `src-tauri/migrations/0001_sale_returns.sql`):
  agrega las tablas de devoluciones, `sales.cancelled_in_shift_id`, `sale_items.unit`,
  `users.password_hash` y añade `SALE_REFUND` al enum de `cash_movements.type`. Verificada con
  `cargo test --manifest-path src-tauri/Cargo.toml --lib` (14 pruebas, incluida la actualización
  de versión 1→2) y en el worker web.
- Los movimientos de caja y la auditoría son inmutables (solo inserción).
- El cierre actualiza el turno y la auditoría dentro de la misma unidad de trabajo. En memoria el
  rollback es atómico; en SQLite la unidad de trabajo usa la sesión transaccional nativa
  (`BEGIN IMMEDIATE` sobre una conexión dedicada) descrita en `specs/001-pos-checkout.md`.
  Verificado 2026-12-16: `cargo test --lib` (14 pruebas), build Tauri debug y arranque con base
  nueva íntegra (WAL, migración 1); el plugin SQL fue reemplazado por el pool Rust único.
- Actualización 2026-12-16: la UI ya consume el adaptador Drizzle mediante `bootstrapApp()`:
  SQLite Wasm/OPFS en navegador, SQLite nativo en Tauri y seed en memoria solo con `?demo=1` (o
  fallback `:memory:` con aviso si falta OPFS). El adaptador Drizzle implementa los contratos
  (`save/update` de turno, movimientos, devoluciones y auditoría) y los repositorios que escriben
  timestamps reciben un `Clock` inyectado (`SystemClock` en el composition root) en lugar de usar
  `new Date()` directo.

## 10. Pruebas

- `src/core/domain/shift.test.ts`: cálculo de efectivo esperado, exclusión de `OPENING`, ventas
  canceladas y `SALE_REFUND`, y desglose de ventas, impuestos, métodos de pago, devoluciones y
  reembolsos conciliados.
- `src/core/use-cases/shifts/shifts.test.ts`: apertura, turno duplicado, usuario inactivo,
  retiro/depósito/gasto, efectivo insuficiente, motivo obligatorio, acceso a turno ajeno,
  cortes X/Z, bloqueo posterior al cierre y validación Zod.
- Integración: tras cerrar un turno, `CompleteSale` rechaza con `SHIFT_NOT_OPEN` y los
  movimientos/cierre posteriores también.
- `src/ui/store/pos-store.test.ts`: hidratación del resumen de cabecera POS desde
  `GetShiftSummary` (`hydrateShiftSummary`), acumulación al registrar ventas y reinicio al abrir
  turno/cerrar sesión; la UI lo refresca en login, recarga y restauración con
  `refreshActiveShift`.
- `src/core/use-cases/checkout/cancel-sale.test.ts`: cancelación total en el mismo turno y en
  turnos cerrados/ajenos (`SALE_REFUND` y `cancelledInShiftId`, conservación de `shiftId`),
  bloqueo con devoluciones parciales, reversión de deuda, validación de efectivo, auditoría
  `SALE_CANCELLED`, evento, rollback, rechazos de PIN/venta ajena/ya cancelada/inexistente y
  listado de ventas del turno más reciente primero.
- `src/core/domain/returns.test.ts` y `src/core/use-cases/checkout/return-sale.test.ts`:
  prorrateo acumulado, reparto de pagos, `ReturnSale` (Kardex `RETURN` `SALE_RETURN`, crédito,
  `SALE_REFUND`, evento, rollback), `LookupSale` por folio y rechazos.
- Estado verificado (actualización 2026-12-19): **214 pruebas en verde** en 23 archivos
  (`npm test`), 14 pruebas Rust (`cargo test --lib`, migración v2), `npx tsc --noEmit`, `npm run build`
  y smoke E2E web v3; el build Tauri debug (`npm run tauri -- build --debug --no-bundle`), el smoke
  Tauri de escritorio y la revalidación nativa del respaldo v3/Ed25519 (73 aserciones) se
  ejecutaron sobre el build actual.
- Smoke E2E web OPFS automatizado (`npm run test:e2e`, `scripts/e2e-smoke.mjs`): apertura de turno
  con fondo, venta con descuento manual autorizado, venta con descuento global predefinido (10 %),
  cancelación total con PIN que actualiza stock/efectivo esperado, persistencia del turno abierto y
  de su resumen tras recargar y tras restaurar un respaldo cifrado v3 con `.sig` Ed25519 y código
  de recuperación. No cubre devoluciones parciales, reactivaciones, login con contraseña,
  comprobante de abono ni exportación CSV.
- Smoke Tauri de escritorio (`scripts/tauri-smoke.mjs`): flujo POS equivalente sobre SQLite nativo
  y verificación de turno/venta cancelada/motivo/stock tras reiniciar el proceso (re-ejecutado y en
  verde el 2026-12-19 sobre el build actual; no automatiza los diálogos nativos de archivo, que se
  cubren en la revalidación nativa CDP del respaldo v3/Ed25519).

## 11. Riesgos

1. El adaptador Tauri SQL ya no depende del pool para transacciones: usa la sesión transaccional
   nativa de `specs/001-pos-checkout.md`, verificada en 2026-12-16 con `cargo test --lib` (14
   pruebas), build Tauri debug y arranque del ejecutable; el flujo de UI de escritorio (turno,
   venta con descuento/PIN, respaldo/restauración, recarga y reinicio) se validó el 2026-12-17 vía
   WebView2 CDP. La UI está conectada al adaptador; `?demo=1` sigue en memoria y pierde datos al
   recargar. Actualización 2026-12-19: smoke Tauri de escritorio y respaldo nativo v3/Ed25519
   revalidados sobre el build actual (73 aserciones); CI (`.github/workflows/ci.yml`) es opcional y
   no bloqueante, con su ejecución en GitHub Actions dada por cerrada; no hay pendiente operativo.
   La repetición manual de la validación SAF Android sobre el build v3/Ed25519 no está automatizada
   y queda como verificación manual opcional.
2. Actualización 2026-12-18: el login por PIN o contraseña opcional y roles están implementados
   según `specs/005-users-pin-roles.md`; la UI guarda solo `SessionUser` sanitizado, bloquea por
   inactividad a los 15 minutos, revalida usuario/rol cada 60 s y en `focus`/`visibilitychange`, y
   cierra sesión con aviso si la cuenta fue desactivada. Los cambios hechos en otra pestaña o
   proceso pueden tardar hasta 60 s en reflejarse en la UI, aunque los casos de uso ya los rechazan.
3. No hay arqueo por denominaciones; el esperado sigue siendo una estimación operativa basada en
   ventas y movimientos registrados. Actualización 2026-12-18: las devoluciones parciales y la
   cancelación de ventas de turnos cerrados/ajenos ya están implementadas y restadas vía
   `SALE_REFUND`; los reembolsos de la porción `CARD`/`TRANSFER`/`VOUCHER` siguen sin generar
   movimiento de caja (solo se valida el efectivo de la porción `CASH`), por lo que el arqueo de
   esas devoluciones es responsabilidad del procedimiento externo.
4. El conteo ciego es una salvaguarda de UI: un usuario con acceso al código o a la base podría
   consultar el esperado antes del cierre. La autorización y auditoría se aplican en el caso de
   uso; desde 2026-12-16 los retiros y gastos exigen PIN de supervisor/administrador, pero el
   esperado sigue siendo consultable por quien tenga acceso a la base de datos.
