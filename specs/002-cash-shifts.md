# 002 — Control de caja y turnos (X / Z)

- **Estado:** Implementado (MVP v0.2), pendiente de aprobación formal.
- **Revisión:** 2026-12-15 — nota de atomicidad SQLite actualizada a la sesión transaccional nativa (autorizada por el propietario del proyecto).
- **Revisión:** 2026-12-16 — nota de estado: persistencia SQLite Wasm/OPFS en navegador, SQLite nativo en Tauri, primer administrador y respaldo no disponible en modos persistentes; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de estado: puente Rust verificado (compilación, 14 pruebas, ejecutable y migraciones) y respaldo/restauración nativa Tauri implementados; la restauración exige integridad, esquema y administrador activo; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de cierre de riesgos: respaldo SQLite verificado también en web OPFS, validación Zod completa del respaldo demo, sesión de UI sanitizada (`SessionUser`) y refrescada tras restaurar respaldo; suite 148 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de smoke real y corrección: en navegador Chromium con SQLite Wasm y OPFS la cabecera POS mostraba 0 ventas tras recargar/iniciar sesión aunque el turno estuviera abierto; se añadió `hydrateShiftSummary` en `pos-store` y `refreshActiveShift` (login/recarga/restauración) y se verificó `VENTAS 1 / VENDIDO $18.00 / PROMEDIO $18.00` tras recargar y tras restaurar respaldo; prueba en `src/ui/store/pos-store.test.ts`; suite 148 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Módulo:** `cash-shifts` (Control de Caja y Turnos).
- **Fuente:** `cajati-pos-sdd-spec.md` §3, Módulo 3 (RF-03.1, RF-03.2, RF-03.3).
- **Depende de:** Módulo 1 (ventas), Módulo 5 (usuarios/roles).
- **Implementación:**
  - Dominio y casos de uso: `src/core/domain/shift.ts`, `src/core/validators/shifts.ts`,
    `src/core/use-cases/shifts/*`.
  - Puertos y adaptadores: `src/core/ports/repositories.ts`,
    `src/infrastructure/repositories/in-memory/*`, `src/infrastructure/repositories/drizzle/*`.
  - UI: `src/ui/modules/shifts/ShiftPage.tsx`, `CloseShiftModal.tsx`, `CutXModal.tsx`,
    `CashMovementModal.tsx`, `src/ui/store/session-store.ts` y `src/ui/App.tsx`.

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
- Página **Turnos** para operar el ciclo completo desde la UI.

### Fuera de alcance

- Autenticación por PIN y cambio de usuario en caliente (Módulo 5, siguiente entrega).
- Cancelaciones y devoluciones (`SALE_CANCEL`).
- Arqueo por denominaciones (desglose de billetes/monedas).
- Reportes históricos y exportación de cortes.
- Sincronización remota.

---

## 3. Actores

| Actor | Permisos |
| --- | --- |
| Cajero | Abrir su turno, consultar su corte X, registrar movimientos de su caja, cerrar su turno. |
| Supervisor / Administrador | Los mismos permisos sobre su propio turno. En esta entrega no cierran turnos ajenos. |
| Sistema | Calcula efectivo esperado, valida estados y registra auditoría. |

La autorización se aplica en los casos de uso; la UI solo refleja el resultado.

---

## 4. Contratos

### 4.1 Entidades

```ts
export type CashMovementType =
  | 'OPENING' | 'SALE' | 'SALE_CANCEL' | 'WITHDRAWAL' | 'DEPOSIT' | 'EXPENSE';

export interface CashMovement {
  id: string;
  shiftId: string;
  userId: string;
  type: CashMovementType;
  amountCents: number;      // entero positivo
  referenceType: string | null;
  referenceId: string | null;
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
  cashSalesCents: number;
  taxIvaCents: number;
  taxIepsCents: number;
  discountCents: number;
  payments: ShiftPaymentTotal[];
  movements: CashMovement[];      // excluye OPENING
  withdrawalsCents: number;
  depositsCents: number;
  expensesCents: number;
  expectedCashCents: number;
  generatedAt: Date;
}
```

---

## 5. Reglas de efectivo

```text
efectivo esperado =
    fondo inicial
  + ventas en efectivo del turno
  + depósitos
  − retiros
  − gastos

diferencia = efectivo declarado − efectivo esperado
```

- Solo se suman pagos `CASH` de ventas `COMPLETED` del turno. El cambio entregado no se suma
  porque el pago registra el importe aplicado, no el billete recibido.
- El movimiento `OPENING` se guarda para trazabilidad, pero **no** se suma: el fondo inicial
  ya está representado por `openingCashCents`. Evita doble conteo.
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

### 6.5 Flujo de UI

1. `App.tsx` hidrata el turno abierto del usuario activo en `useSessionStore`; la navegación
   lateral alterna entre **Caja** y **Turnos**.
2. Sin turno, `ShiftPage` muestra el formulario de apertura con fondo inicial; al abrirlo se
   actualiza la sesión y se muestra un aviso.
3. Con turno abierto, `ShiftPage` carga el resumen (`GetShiftSummary`) y presenta efectivo
   esperado, ventas, tickets, impuestos, desglose por método y movimientos.
4. **Corte X** abre `CutXModal` con un comprobante imprimible de solo lectura.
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

---

## 8. Errores nuevos

| Código | Causa |
| --- | --- |
| `SHIFT_ALREADY_OPEN` | El usuario ya tiene un turno abierto |
| `SHIFT_ACCESS_DENIED` | El turno pertenece a otro usuario |
| `INSUFFICIENT_CASH` | Retiro/gasto mayor al efectivo disponible |
| `CASH_MOVEMENT_NOTES_REQUIRED` | Gasto sin motivo |

---

## 9. Persistencia

- Tablas existentes: `cash_shifts`, `cash_movements`, `audit_logs`.
- No se requiere migración nueva; el esquema ya contiene `difference_cents` y `notes`.
- Los movimientos de caja y la auditoría son inmutables (solo inserción).
- El cierre actualiza el turno y la auditoría dentro de la misma unidad de trabajo. En memoria el
  rollback es atómico; en SQLite la unidad de trabajo usa la sesión transaccional nativa
  (`BEGIN IMMEDIATE` sobre una conexión dedicada) descrita en `specs/001-pos-checkout.md`.
  Verificado 2026-12-16: `cargo test --lib` (14 pruebas), build Tauri debug y arranque con base
  nueva íntegra (WAL, migración 1); el plugin SQL fue reemplazado por el pool Rust único.
- Actualización 2026-12-16: la UI ya consume el adaptador Drizzle mediante `bootstrapApp()`:
  SQLite Wasm/OPFS en navegador, SQLite nativo en Tauri y seed en memoria solo con `?demo=1` (o
  fallback `:memory:` con aviso si falta OPFS). El adaptador Drizzle implementa los contratos
  (`save/update` de turno, movimientos y auditoría).

## 10. Pruebas

- `src/core/domain/shift.test.ts`: cálculo de efectivo esperado, exclusión de `OPENING` y ventas
  canceladas, y desglose de ventas, impuestos y métodos de pago.
- `src/core/use-cases/shifts/shifts.test.ts`: apertura, turno duplicado, usuario inactivo,
  retiro/depósito/gasto, efectivo insuficiente, motivo obligatorio, acceso a turno ajeno,
  cortes X/Z, bloqueo posterior al cierre y validación Zod.
- Integración: tras cerrar un turno, `CompleteSale` rechaza con `SHIFT_NOT_OPEN` y los
  movimientos/cierre posteriores también.
- `src/ui/store/pos-store.test.ts`: hidratación del resumen de cabecera POS desde
  `GetShiftSummary` (`hydrateShiftSummary`), acumulación al registrar ventas y reinicio al abrir
  turno/cerrar sesión; la UI lo refresca en login, recarga y restauración con
  `refreshActiveShift`.
- Estado verificado (actualización 2026-12-16): **148 pruebas en verde** en 20 archivos
  (`npm test`), 14 pruebas Rust (`cargo test --lib`), `tsc --noEmit`, `npm run build` y build
  Tauri debug limpios.
- Flujo de UI verificado en navegador: apertura, venta en efectivo, retiro, depósito, gasto,
  corte X, cierre Z con faltante, bloqueo de cobro/F1 y reapertura de turno.

## 11. Riesgos

1. El adaptador Tauri SQL ya no depende del pool para transacciones: usa la sesión transaccional
   nativa de `specs/001-pos-checkout.md`, verificada en 2026-12-16 con `cargo test --lib` (14
   pruebas), build Tauri debug y arranque del ejecutable. La UI está conectada al adaptador;
   `?demo=1` sigue en memoria y pierde datos al recargar.
2. Actualización 2026-12-16: el login por PIN y roles ya están implementados según
   `specs/005-users-pin-roles.md`; la UI guarda solo `SessionUser` sanitizado y recalcula sesión y
   turno tras restaurar un respaldo. No hay notificación push ni revocación inmediata en UI: un
   cambio de rol/desactivación hecho por otro usuario se rechaza en el siguiente caso de uso.
3. No hay arqueo por denominaciones ni cancelaciones, por lo que el esperado es una estimación
   operativa basada en ventas y movimientos registrados.
4. El conteo ciego es una salvaguarda de UI: un usuario con acceso al código o a la base podría
   consultar el esperado antes del cierre. La autorización y auditoría se aplican en el caso de
   uso, pero la separación de funciones requiere PIN/roles en la siguiente entrega.
