# 001 — Cobro de ticket y venta (POS MVP)

- **Estado:** Borrador implementado (MVP v0.1), pendiente de aprobación formal.
- **Revisión:** 2026-12-15 — nota de atomicidad SQLite actualizada a la sesión transaccional nativa (autorizada por el propietario del proyecto).
- **Revisión:** 2026-12-16 — nota de estado: UI conectada a SQLite nativo/Wasm-OPFS, primer administrador y respaldo no disponible en modos persistentes; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de verificación: puente Rust compilado y probado (14 pruebas), ejecutable y migración 1 verificados; respaldo/restauración nativa Tauri implementados con validación de integridad, esquema y administrador activo; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de cierre de riesgos: sesión de UI sanitizada (`SessionUser` sin `pinHash`) y refrescada tras restaurar respaldo; `CompleteSale` rechaza cliente inactivo en venta con porción a crédito (`CUSTOMER_INACTIVE`); respaldo SQLite verificado también en web OPFS; suite 148 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de smoke real: verificado en navegador Chromium con SQLite Wasm y OPFS el alta de producto, entrada de inventario, apertura de turno, venta en efectivo y persistencia al recargar; la cabecera POS rehidrata contadores desde el turno persistido (`refreshActiveShift` + `GetShiftSummary`) al iniciar sesión, recargar y restaurar respaldo; suite 148 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de revisión autorizada: descuentos manuales por línea expuestos en la UI de cobro con autorización de supervisor/administrador por PIN (`PaymentModal` envía `discountCents` por línea y `authorizerUserId`/`authorizerPin`); respaldo cifrado v2 (AES-256-GCM + PBKDF2-HMAC-SHA256) con lectura legacy v1; smoke E2E web OPFS automatizado (`npm run test:e2e`); suite 158 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-17 — nota de validación: flujo completo de UI validado en la app Tauri de escritorio vía WebView2 CDP (configuración inicial, supervisor, producto/Kardex, turno, venta con descuento y PIN, respaldo cifrado v2, restauración, recarga y reinicio del proceso); guardado/lectura nativo SAF de respaldo, `.sig` y CSV validado en emulador Android API 37 (manual, no CI); suite 180 pruebas/21 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-17 — nota de revisión autorizada: descuentos globales del ticket prorrateados por línea antes de impuestos (con atajos predefinidos 5 %, 10 %, 15 % y 20 %) bajo la misma autorización/auditoría por PIN que los descuentos manuales; cancelación total de ventas del turno abierto (`CancelSale`, `ListShiftSales`) con motivo, PIN de supervisor/administrador, devolución de stock por Kardex `RETURN`, reversión de deuda y reembolso de efectivo validado; firma separada `.sig` HMAC-SHA256 derivada de contraseña (no es firma de clave pública/privada) y diálogo nativo de guardado/lectura; suite 180 pruebas/21 archivos y 14 Rust; criterios de aceptación sin cambios, se agregan CA-13 y CA-14.
- **Módulo:** `pos` (Punto de Venta y Cobro).
- **Fuente:** `cajati-pos-sdd-spec.md` §3, Módulo 1 (RF-01.1 a RF-01.6) y §4 Modelo de Datos.
- **Implementación:** `src/core/use-cases/checkout/complete-sale.ts`, `src/core/domain/{cart,tax,money}.ts`, `src/ui/modules/pos/PosPage.tsx`.
- **Dependencias:** Módulo 2 (catálogo/inventario), Módulo 3 (turnos), Módulo 4 (clientes), Módulo 5 (usuarios/roles).

> Los montos se expresan siempre en **centavos enteros** (`$15.50 MXN = 1550`). Las cantidades
> usan hasta tres decimales para granel (`0.250 kg`). Ningún cálculo financiero usa `float`
> para el importe almacenado.

---

## 1. Objetivo

Registrar una venta de mostrador de forma rápida y segura: buscar o escanear productos,
armar el ticket, calcular IVA/IEPS, cobrar con uno o varios métodos, descontar inventario y
emitir un ticket no fiscal. La operación debe ser atómica, idempotente y utilizable sin conexión.

## 2. Alcance

### Incluido

- Búsqueda instantánea por nombre, SKU o código de barras y captura por lector (Enter).
- Productos por pieza, kilo, litro y paquete, incluidos granel con fracciones.
- IVA 16 %, tasa 0 % y exento; IEPS por tasa o cuota fija por unidad.
- Precios con impuestos incluidos (configurable por producto).
- Pago en efectivo con cambio, tarjeta, SPEI, vales, crédito y pago mixto.
- Validación de turno abierto, usuario activo y límite de crédito.
- Idempotencia por llave de venta y rollback transaccional.
- Descuento de inventario vía Kardex `OUT_SALE` y alerta de stock bajo.
- Descuentos manuales por línea y descuento global del ticket con atajos predefinidos (5 %, 10 %,
  15 %, 20 %), ambos con PIN de supervisor/administrador (actualización 2026-12-17).
- Cancelación total de una venta completada del turno abierto actual con motivo, PIN de
  supervisor/administrador, devolución de stock (`RETURN`), reversión de deuda y reembolso de
  efectivo validado (`CancelSale`/`ListShiftSales`, actualización 2026-12-17).
- Ticket imprimible de 58/80 mm mediante el diálogo del sistema.

### Fuera de alcance de esta entrega

- Tickets pausados / múltiples carritos (RF-01.3).
- Impresión nativa ESC/POS, PDF o envío por WhatsApp (RF-01.6 se limita a `window.print()`).
- Facturación CFDI 4.0 y devoluciones parciales por ítem (solo existe cancelación total de una
  venta; ver §9 CA-14 y §13).
- Apertura/cierre de turno y cortes X/Z (Módulo 3).
- Sincronización remota y multi-sucursal (Fase 3+).

---

## 3. Actores

| Actor | Permiso en esta spec |
| --- | --- |
| Cajero (`CASHIER`) | Crear ventas dentro de su turno abierto, cobrar en cualquier método, consultar catálogo. |
| Supervisor / Administrador | Mismos permisos de venta; autorizan descuentos manuales por línea con su PIN (actualización 2026-12-16). |
| Sistema | Valida reglas, calcula impuestos, aplica inventario y emite eventos. |

La autorización se evalúa en el caso de uso, no en la UI. Ocultar un botón nunca es un control
de seguridad.

---

## 4. Historias de usuario

1. **Como cajero** quiero escanear un código y presionar Enter para agregar el producto sin usar el ratón.
2. **Como cajero** quiero capturar `0.250 kg` de un producto a granel y ver el importe exacto.
3. **Como cajero** quiero cobrar en efectivo, ver el cambio y confirmar sin duplicar el ticket.
4. **Como cajero** quiero combinar efectivo y tarjeta en un mismo ticket.
5. **Como cajero** quiero vender a crédito a un cliente dentro de su límite.
6. **Como dueño** quiero que una venta fallida no deje inventario ni saldos a medias.

---

## 5. Contratos de dominio

### 5.1 Entrada del caso de uso

```ts
export interface CheckoutRequest {
  idempotencyKey: string;      // 8–128 caracteres, estable durante reintentos
  shiftId: string;
  userId: string;
  customerId?: string;         // obligatorio si algún pago es CREDIT
  lines: Array<{
    productId: string;
    quantity: number;          // > 0, hasta 3 decimales efectivos, máx. 100 000
    discountCents?: number;    // manual por línea; >= 0, <= bruto de la línea; exige autorización
  }>;
  globalDiscountCents?: number; // descuento global del ticket; >= 0, <= bruto - descuentos manuales
  payments: Array<{
    method: 'CASH' | 'CARD' | 'TRANSFER' | 'VOUCHER' | 'CREDIT';
    amountCents: number;       // entero > 0
    reference?: string;        // máx. 120, opcional
  }>;
  cashTenderedCents?: number;  // efectivo físico recibido; >= parte en efectivo
  notes?: string;              // máx. 500
  authorizerUserId?: string;   // obligatorio si hay descuento manual o global
  authorizerPin?: string;      // PIN 4–6 dígitos del autorizador; obligatorio con descuento
}
```

### 5.2 Esquemas Zod (contrato de validación)

```ts
const paymentMethodSchema = z.enum(['CASH', 'CARD', 'TRANSFER', 'VOUCHER', 'CREDIT']);

const checkoutLineSchema = z.object({
  productId: z.string().trim().min(1).max(64),
  quantity: z.number().finite().positive().max(100_000),
  discountCents: z.number().int().min(0).default(0),
});

const checkoutPaymentSchema = z.object({
  method: paymentMethodSchema,
  amountCents: z.number().int().positive(),
  reference: z.string().trim().max(120).optional(),
});

const checkoutRequestSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(128),
  shiftId: z.string().trim().min(1).max(64),
  userId: z.string().trim().min(1).max(64),
  customerId: z.string().trim().min(1).max(64).optional(),
  lines: z.array(checkoutLineSchema).min(1).max(200),
  globalDiscountCents: z.number().int().min(0).max(100_000_000).default(0),
  payments: z.array(checkoutPaymentSchema).min(1).max(8),
  cashTenderedCents: z.number().int().min(0).optional(),
  notes: z.string().trim().max(500).optional(),
  authorizerUserId: z.string().trim().min(1).max(64).optional(),
  authorizerPin: z.string().trim().regex(/^\d{4,6}$/).optional(),
});

const cancelSaleSchema = z.object({
  saleId: z.string().trim().min(1).max(64),
  shiftId: z.string().trim().min(1).max(64),
  userId: z.string().trim().min(1).max(64),
  reason: z.string().trim().min(3).max(300),
  authorizerUserId: z.string().trim().min(1).max(64),
  authorizerPin: z.string().trim().regex(/^\d{4,6}$/),
});

const listShiftSalesSchema = z.object({
  shiftId: z.string().trim().min(1).max(64),
  userId: z.string().trim().min(1).max(64),
});
```

Si alguna línea tiene `discountCents > 0` o `globalDiscountCents > 0`, la solicitud debe incluir
`authorizerUserId` y `authorizerPin`; `CompleteSale` autoriza al supervisor/administrador antes de
abrir la transacción de venta y audita `SALE_DISCOUNT_AUTHORIZED` con
`discountCents`, `manualDiscountCents` y `globalDiscountCents`.

La validación de forma ocurre **antes** de abrir la transacción. Los errores de negocio usan
`AppError` con un `code` estable; la UI muestra el mensaje y nunca el stack trace.

### 5.3 Salida

```ts
interface CompleteSaleResult {
  sale: Sale;        // folio, líneas congeladas, pagos, totales e impuestos
  replayed: boolean; // true si la llave de idempotencia ya existía
}
```

`SaleLine` conserva `productNameSnapshot`, `unitPriceCents`, `unitCostCents`, `quantity` e
importes calculados. Cambios posteriores de precio no alteran tickets históricos.

---

## 6. Reglas de cálculo

### 6.1 Tasas

| Representación | Significado |
| --- | --- |
| `1600` | IVA 16 % (basis points) |
| `0` | Tasa 0 % |
| `-1` | Exento |
| `800` | IEPS 8 % |
| `taxIepsFixedCentsPerUnit > 0` | Cuota fija de IEPS por unidad |

### 6.2 Orden de cálculo

1. `gross = round(unitPrice × quantityMilli / 1000)` con redondeo half-up entero.
2. Descuento manual por línea: `base = gross − manualDiscountCents` (no puede ser negativo).
3. Descuento global del ticket: se reparte `globalDiscountCents` entre las líneas en proporción a
   `base` usando aritmética entera (BigInt), cociente y reparto de centavos restantes por mayor
   residuo con desempate por orden de línea; la suma de cuotas es exactamente el descuento global
   y `globalDiscountCents <= Σ base`. Luego
   `taxable = base − globalDiscountCentsDeLínea = gross − manualDiscountCents − globalDiscountCentsDeLínea`.
4. Si el precio incluye impuestos:
   - IEPS porcentual: `ieps = round(taxable × iepsBp / (10000 + iepsBp))`.
   - IEPS cuota: `ieps = round(fixed × quantityMilli / 1000)`.
   - Base para IVA: `taxable − ieps`.
   - IVA: `iva = round((taxable − ieps) × ivaBp / (10000 + ivaBp))`.
   - `total = taxable`.
5. Si el precio no incluye impuestos:
   - IEPS e IVA se suman sobre la base y `total = taxable + ieps + iva`.
6. Tanto el descuento manual como el global se aplican **antes** de impuestos.
7. La suma de pagos debe ser **exactamente** `total`; el efectivo puede excederlo y genera cambio.
   `CartTotals` separa `manualDiscountCents`, `globalDiscountCents`, `preGlobalAmountCents` y el
   descuento efectivo `discountCents` por línea y del ticket.

Invariante verificada en pruebas: `subtotal + IVA + IEPS = total` para cada venta, sin
diferencias de centavos.

---

## 7. Flujo del caso de uso

1. `checkoutRequestSchema.parse(request)`.
2. Abrir unidad de trabajo serializada (transacción).
3. Buscar `idempotencyKey`; si existe, devolver la venta original con `replayed: true`.
4. Validar turno existe, está `OPEN` y pertenece al `userId`.
5. Validar usuario existe y está activo.
6. Cargar productos, validar existencia, `active` y stock suficiente.
7. Calcular carrito e impuestos.
8. Validar suma de pagos, efectivo recibido, cliente y límite de crédito.
9. Guardar venta con folio consecutivo y fecha UTC.
10. Aplicar movimientos `OUT_SALE` en el Kardex y actualizar la proyección de stock.
11. Incrementar deuda del cliente si hay pago `CREDIT`.
12. Confirmar transacción y publicar `sale.completed` con productos en stock bajo.
13. Cualquier fallo revierte venta, folio, inventario y deuda.

La UI conserva la misma `idempotencyKey` mientras el modal de cobro permanece montado; un
doble clic o reintento no genera un segundo ticket.

---

## 8. Comportamiento de UI

- **F1:** abre el cobro si hay ticket. **F2 / Ctrl+K:** enfoca la búsqueda. **Esc:** cierra el
  cobro, luego el ticket, luego limpia la búsqueda.
- Enter en la búsqueda: agrega coincidencia exacta de código/SKU; si hay un único resultado,
  lo agrega; si no, informa sin agregar nada.
- El carrito limita la cantidad al stock disponible (productos con `trackInventory`).
- El cobro en efectivo sugiere importes redondeados y muestra el cambio en vivo.
- El pago mixto exige efectivo mayor a cero y menor al total.
- Cada línea del ticket permite capturar un descuento manual en pesos; la UI lo limita al importe
  bruto de la línea y lo muestra en la línea y en el resumen.
- El pie del ticket permite un descuento global con atajos predefinidos de 5 %, 10 %, 15 % y
  20 % (`PREDEFINED_DISCOUNT_BASIS_POINTS = [500, 1000, 1500, 2000]`) o un importe manual; el
  store lo limita al bruto menos descuentos manuales. El resumen desglosa descuento manual y
  global.
- Si el ticket tiene descuento manual o global, el cobro exige elegir un supervisor o
  administrador activo (directorio de login, sin hashes) e ingresar su PIN de 4–6 dígitos; sin esa
  autorización el cobro queda deshabilitado. Un PIN incorrecto se muestra como error seguro y no
  completa la venta; `CompleteSale` revalida la autorización y audita
  `SALE_DISCOUNT_AUTHORIZED`.
- En **Turnos**, el botón **Ventas del turno** lista las ventas del turno propio (más reciente
  primero) con estado, total y motivo de cancelación. Una venta `COMPLETED` del turno abierto se
  puede cancelar totalmente indicando motivo (3–300 caracteres) y PIN de supervisor/administrador;
  la cancelación devuelve stock de productos inventariables (Kardex `RETURN`), revierte la deuda
  de la porción a crédito, valida que el efectivo disponible cubra el reembolso de la porción
  `CASH`, registra el movimiento informativo `SALE_CANCEL`, audita `SALE_CANCELLED` y publica
  `sale.cancelled`. No existen devoluciones parciales por ítem.
- El crédito exige cliente y valida `deuda + cargo ≤ límite`.
- Al confirmar se muestra un ticket imprimible con desglose de IVA/IEPS y métodos de pago.
- El layout es operable con teclado y táctil en escritorio, tablet y móvil.

---

## 9. Criterios de aceptación (Gherkin)

### CA-01 — Venta en efectivo con cambio

```gherkin
Dado un turno abierto de la cajera Ana
Y un producto con precio de $19.00 con IVA e IEPS incluidos
Cuando registra 1 unidad y recibe $20.00 en efectivo
Entonces la venta se guarda con total de $19.00
Y el cambio es de $1.00
Y el stock disminuye en 1
Y se emite sale.completed una sola vez
```

### CA-02 — IVA 16 %, tasa 0 % y exento

```gherkin
Dado un ticket con un producto gravado al 16 %, uno al 0 % y uno exento
Cuando se calcula el total
Entonces cada línea desglosa su IVA según su tasa
Y la suma de subtotal, IVA e IEPS es igual al total
Y el producto exento no genera IVA
```

### CA-03 — IEPS porcentual y cuota fija

```gherkin
Dado un producto con IEPS 8 % incluido en el precio
Y otro con cuota fija de IEPS por unidad
Cuando se cobran cantidades enteras o fraccionarias
Entonces el IEPS se calcula antes del IVA
Y el importe se redondea half-up a centavos enteros
```

### CA-04 — Granel

```gherkin
Dado un producto a granel de $32.90 por kg
Cuando el cajero captura 0.250 kg
Entonces la línea muestra 0.250 kg
Y el importe es $8.23
Y el stock se descuenta en 0.25 kg
```

### CA-05 — Pago mixto

```gherkin
Dado un ticket de $73.45
Cuando aplica $50.00 en efectivo y $23.45 con tarjeta
Entonces se guardan dos pagos que suman exactamente $73.45
Y no se registra cambio
```

### CA-06 — Crédito dentro del límite

```gherkin
Dado un cliente con límite de $200.00 y deuda de $0.00
Cuando cobra $19.00 a crédito
Entonces la venta se completa
Y la deuda del cliente queda en $19.00
```

### CA-07 — Crédito sin cliente o excedido

```gherkin
Dado un pago a crédito sin cliente seleccionado
Cuando confirma el cobro
Entonces se rechaza con CREDIT_REQUIRES_CUSTOMER
Y no se escribe ninguna venta

Dado un cliente cuyo límite se excedería con el cargo
Cuando confirma el cobro
Entonces se rechaza con CREDIT_LIMIT_EXCEEDED
Y la deuda permanece sin cambios
```

### CA-08 — Stock insuficiente

```gherkin
Dado un producto con 3 unidades
Cuando intenta vender 99
Entonces se rechaza con INSUFFICIENT_STOCK
Y no se crea venta ni movimiento de Kardex
Y el stock sigue en 3
```

### CA-09 — Turno cerrado o ajeno

```gherkin
Dado un turno cerrado o perteneciente a otro usuario
Cuando intenta cobrar
Entonces se rechaza con SHIFT_NOT_OPEN o SHIFT_USER_MISMATCH
Y no se altera el inventario
```

### CA-10 — Idempotencia

```gherkin
Dada una venta confirmada con llave "abc-123"
Cuando el mismo request se envía de nuevo
Entonces se devuelve la venta original con replayed = true
Y existe una sola venta
Y el stock se descontó una sola vez
```

### CA-11 — Rollback

```gherkin
Dado que el registro del Kardex o de la deuda falla
Cuando se procesa la venta
Entonces la transacción se revierte por completo
Y no quedan venta, folio consumido, movimiento ni deuda parcial
```

### CA-12 — Validación de entrada

```gherkin
Dada una llave de idempotencia menor a 8 caracteres, un carrito vacío, una cantidad negativa
o un método de pago desconocido
Cuando se invoca el caso de uso
Entonces Zod rechaza la solicitud antes de abrir la transacción
Y no se escribe ningún dato
```

### CA-13 — Descuento global predefinido o manual

```gherkin
Dado un ticket con dos líneas de $20.00 y $10.00 sin descuento manual y un supervisor activo
Cuando se aplica un descuento global de 10 % ($3.00) con el PIN del supervisor
Entonces el descuento se reparte por línea por mayor residuo antes de impuestos ($2.00 y $1.00)
Y el total refleja exactamente el descuento global
Y se audita SALE_DISCOUNT_AUTHORIZED con manualDiscountCents y globalDiscountCents
Cuando falta el PIN o es incorrecto
Entonces se rechaza con PERMISSION_DENIED o INVALID_PIN sin crear la venta
```

### CA-14 — Cancelación total de venta del turno

```gherkin
Dada una venta COMPLETED del turno abierto propio con líneas inventariables y/o pago a crédito
Cuando el cajero la cancela con motivo y PIN de supervisor/administrador
Entonces la venta queda CANCELLED con cancelledAt, cancelledByUserId y cancellationReason
Y el stock se devuelve con movimientos RETURN y la deuda de crédito se reduce
Y si hay porción en efectivo se valida que el efectivo disponible alcance y se agrega SALE_CANCEL
Y se audita SALE_CANCELLED y se publica sale.cancelled
Cuando la venta es de otro turno, ya fue cancelada o no existe
Entonces se rechaza con SALE_NOT_CANCELLABLE o SALE_NOT_FOUND sin modificar datos
```

---

## 10. Errores de aplicación

| Código | Causa | Efecto |
| --- | --- | --- |
| `EMPTY_CART` | Carrito sin líneas al calcular | Rechazo |
| `INVALID_QUANTITY` | Cantidad ≤ 0 o no finita | Rechazo |
| `INVALID_PRICE` | Monto no entero o negativo | Rechazo |
| `INVALID_DISCOUNT` | Descuento mayor al importe | Rechazo |
| `INVALID_TAX_RATE` | Tasa fuera de rango | Rechazo |
| `PRODUCT_NOT_FOUND` / `PRODUCT_INACTIVE` | Producto inexistente o dado de baja | Rechazo |
| `INSUFFICIENT_STOCK` | Cantidad mayor al stock | Rechazo |
| `SHIFT_NOT_FOUND` / `SHIFT_NOT_OPEN` / `SHIFT_USER_MISMATCH` | Turno inválido | Rechazo |
| `USER_NOT_FOUND` / `USER_INACTIVE` | Usuario inválido | Rechazo |
| `PAYMENT_AMOUNT_MISMATCH` | Suma de pagos ≠ total | Rechazo |
| `CASH_TENDER_INVALID` | Efectivo recibido insuficiente o sin pago en efectivo | Rechazo |
| `CREDIT_REQUIRES_CUSTOMER` | Crédito sin cliente | Rechazo |
| `CUSTOMER_NOT_FOUND` | Cliente inexistente | Rechazo |
| `CUSTOMER_INACTIVE` | Cliente dado de baja en venta con porción a crédito o abono | Rechazo |
| `CREDIT_LIMIT_EXCEEDED` | Deuda + cargo > límite | Rechazo |
| `TAX_CONFIGURATION_INVALID` | Configuración fiscal inconsistente | Rechazo |
| `SALE_NOT_FOUND` | Venta inexistente al cancelar | Rechazo |
| `SALE_NOT_CANCELLABLE` | Venta de otro turno, ya cancelada o no `COMPLETED` | Rechazo |
| `INSUFFICIENT_CASH` | Efectivo del turno insuficiente para reembolsar la porción `CASH` cancelada | Rechazo |

Los códigos son estables y transportables; en una futura API se mapean a RFC 9457.

---

## 11. Requisitos no funcionales

- **Rendimiento:** filtrado de catálogo en memoria percibido < 50 ms para 200 productos;
  escritura de venta en una sola transacción.
- **Concurrencia:** la unidad de trabajo serializa operaciones; dos cobros simultáneos no
  comparten folio.
- **Seguridad:** validación Zod en el límite, autorización en el caso de uso, sin `any`,
  sin SQL concatenado, sin logs de datos sensibles.
- **Privacidad:** el ticket muestra solo nombre del cajero; no imprime RFC del cliente ni
  datos fiscales en esta entrega.
- **Accesibilidad:** foco visible, etiquetas ARIA, contraste alto, objetivos táctiles ≥ 36 px,
  navegación completa por teclado.
- **Impresión:** ancho de 72 mm dentro de una página de 80 mm; `@media print` oculta la UI.

---

## 12. Trazabilidad de pruebas

| Área | Archivo |
| --- | --- |
| Venta, idempotencia, stock, turno, crédito, rollback, validación | `src/core/use-cases/checkout/complete-sale.test.ts` |
| Carrito, descuentos, granel, cuadratura | `src/core/domain/cart.test.ts` |
| IVA 16/0/exento, IEPS tasa/cuota, precios sin impuestos | `src/core/domain/tax.test.ts` |
| Descuento manual/global, clamp en carrito y reparto exacto | `src/ui/store/pos-store.test.ts`, `src/core/domain/cart.test.ts` |
| Cancelación total, devolución de stock/deuda/efectivo, permisos y listado del turno | `src/core/use-cases/checkout/cancel-sale.test.ts` |
| Smoke E2E web OPFS (descuentos con PIN, venta global 10 %, cancelación, respaldo cifrado con `.sig`, restauración y persistencia) | `scripts/e2e-smoke.mjs` (`npm run test:e2e`) |
| Smoke Tauri escritorio (flujo POS, cancelación y persistencia tras reinicio) | `scripts/tauri-smoke.mjs` |

Comando: `npm test`. La suite debe permanecer en verde; no se permite omitir o debilitar
pruebas para integrar cambios.

---

## 13. Riesgos y pendientes conocidos

1. **Atomicidad en Tauri SQL (resuelta — revisión 2026-12-15):** `@tauri-apps/plugin-sql` usa un
   pool de conexiones; un `BEGIN`/`COMMIT` emitido como sentencias separadas no garantiza la misma
   conexión. Se agregó el puente nativo `src-tauri/src/db.rs` (`BEGIN IMMEDIATE` sobre una conexión
   dedicada, `foreign_keys = ON`, WAL) con sesiones interactivas para las lecturas dentro de la
   transacción, expuesto a la UI por `TauriTransactionRunner`
   (`src/infrastructure/database/transactions.ts`) y consumido por `DrizzleCheckoutUnitOfWork`.
   Actualización 2026-12-16: la UI ya consume los adaptadores mediante `bootstrapApp()`
   (`openTauriDatabase()` en Tauri y `openWebDatabase()` con SQLite Wasm/OPFS en navegador;
   `?demo=1` mantiene el seed en memoria) y el primer administrador se crea con
   `CreateFirstAdmin` si no hay usuarios. Verificado 2026-12-16: `cargo test --lib` (14 pruebas),
   `npm run tauri build -- --debug --no-bundle` y arranque del ejecutable con base nueva en WAL,
   `PRAGMA integrity_check = ok` y migración 1 aplicada; el plugin SQL se eliminó y el pool Rust
   ejecuta migraciones, consultas, transacciones y respaldo. Validado 2026-12-17 en la app Tauri
   de escritorio vía WebView2 CDP: configuración inicial, alta de supervisor, producto/Kardex,
   turno, venta con descuento manual y PIN (incluido rechazo de PIN incorrecto), respaldo cifrado
   v2, rechazos de restauración, restauración, recarga y reinicio del proceso con datos
   persistidos; smoke E2E web OPFS automatizado en `npm run test:e2e` y smoke Tauri de escritorio
   (`scripts/tauri-smoke.mjs`, también en CI). El guardado/lectura nativo SAF de Android (respaldo
   cifrado, `.sig` y CSV, cancelación de diálogos, restauración con firma y rechazo de contraseña
   incorrecta) se validó el 2026-12-17 en emulador API 37 con la APK debug; es validación manual no
   automatizada en CI. Queda pendiente generar APK/AAB Android de release y envolver en la unidad de
   trabajo las escrituras que hoy ocurren fuera de ella.
2. **Unit snapshot en ticket:** `SaleLine` aún no persiste la unidad; la UI consulta el
   catálogo para mostrar `kg`/`L`. Persistirla es un cambio de esquema pendiente.
3. **Sin impresión ESC/POS nativa:** solo `window.print()`.
4. **Autenticación PIN (actualizado 2026-12-16):** el login por usuario/PIN, roles y el primer
   administrador están implementados en `specs/005-users-pin-roles.md`; en una instalación sin
   usuarios la UI exige crear el primer administrador antes de iniciar sesión. La UI almacena solo
   `SessionUser` (`id`, `name`, `role`, `active`) sin `pinHash` ni estado de bloqueo.
5. **Descuentos y cancelación (actualizado 2026-12-17).** Descuentos manuales por línea y globales
   del ticket (atajos 5/10/15/20 % o importe) con PIN de supervisor/administrador; el reparto
   global es exacto por mayor residuo antes de impuestos y la UI limita ambos al bruto disponible.
   La cancelación total (`CancelSale`) solo aplica a ventas `COMPLETED` del turno abierto actual;
   no existen devoluciones parciales de ítems, cancelación de ventas de turnos cerrados/ajenos ni
   edición de ventas canceladas. El efectivo de la cancelación se valida contra el esperado
   actual; las ventas canceladas dejan de sumar en `cashSalesOf`, por lo que `SALE_CANCEL` es
   informativo y no se resta dos veces.
