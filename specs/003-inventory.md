# 003 — Catálogo e inventario (Kardex y CSV)

- **Estado:** Cerrado (MVP v0.2) — implementado y aprobado.
- **Revisión:** 2026-12-15 — nota de atomicidad SQLite actualizada a la sesión transaccional nativa (autorizada por el propietario del proyecto).
- **Revisión:** 2026-12-16 — nota de estado: persistencia SQLite Wasm/OPFS en navegador, SQLite nativo en Tauri, primer administrador y respaldo no disponible en modos persistentes; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de estado: puente Rust verificado (compilación, 14 pruebas, ejecutable y migraciones) y respaldo/restauración nativa Tauri implementados; la restauración exige integridad, esquema y administrador activo; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de cierre de riesgos: respaldo SQLite verificado también en web OPFS, validación Zod completa del respaldo demo y sesión de UI sanitizada; suite 148 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de smoke real y corrección: en navegador Chromium con SQLite Wasm y OPFS el alta/edición de producto y el ajuste de inventario se mostraban con nombre y categoría correctos; se aliasó `categories.name` como `category_name` en las cuatro consultas de producto de `DrizzleProductRepository` porque ambos adaptadores serializan filas como objetos y colisionaban `products.name`/`categories.name` (regresión en `drizzle-repositories.test.ts` con `node:sqlite`); suite 148 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de revisión autorizada: respaldo cifrado v2 (AES-256-GCM + PBKDF2-HMAC-SHA256) con lectura legacy v1 en Tauri, web OPFS y demo; descuentos manuales por línea con PIN en la UI de cobro; smoke E2E web OPFS automatizado (`npm run test:e2e`) que cubre alta de producto, entrada de inventario y persistencia; suite 158 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-17 — nota de validación: alta de producto y ajuste de Kardex validados en la app Tauri de escritorio vía WebView2 CDP, con persistencia tras recarga, reinicio y restauración de respaldo; guardado/lectura nativo SAF de respaldo, `.sig` y CSV validado en emulador Android API 37 (manual, no CI); suite 180 pruebas/21 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-17 — nota de revisión autorizada: exportación CSV con diálogo nativo de guardado/lectura en Tauri (`plugin-dialog` + `plugin-fs`, permisos mínimos) y fallback web, con mensajes honestos al cancelar/fallar; las cancelaciones totales de venta devuelven stock mediante movimientos Kardex `RETURN` con `referenceType = 'SALE'`; instaladores MSI/NSIS, smoke Tauri y CI; suite 180 pruebas/21 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-18 — nota de revisión autorizada (deuda técnica MVP): reactivación de productos inactivos solo para `ADMIN` (`ReactivateProduct`, auditoría `PRODUCT_REACTIVATE`, botón `Reactivar` en la UI); devoluciones parciales devuelven stock mediante Kardex `RETURN` con `referenceType = 'SALE_RETURN'` y `referenceId = returnId`, mientras la cancelación total conserva `referenceType = 'SALE'`/`referenceId = sale.id`; `SaleLine.unit` persiste en `sale_items.unit` (migración v2); suite 214 pruebas/23 archivos y 14 Rust; se conservan CA-01 a CA-10 y se agrega CA-11.
- **Revisión:** 2026-12-19 — nota de alcance: la firma de código con CA, las certificaciones y el empaquetado/firma de distribución (MSI/NSIS, APK/AAB Android de release, tiendas) no son pendientes del proyecto y son responsabilidad de quien use o distribuya el proyecto; los instaladores locales se generan sin firma; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-19 — nota de cierre formal (autorizada por el propietario del proyecto): spec cerrada y aprobada sobre el MVP v0.2; CI (`.github/workflows/ci.yml`) queda como opcional y no bloqueante, con su ejecución en GitHub Actions dada por cerrada; las fases futuras (CFDI 4.0, sincronización remota, ESC/POS nativo, terminales de pago, impuestos configurables, etc.) quedan pendientes de decisión futura y no son deuda activa; criterios de aceptación sin cambios.
- **Módulo:** `inventory` (Catálogo e Inventario).
- **Fuente:** `cajati-pos-sdd-spec.md` §3, Módulo 2 (RF-02.1, RF-02.2, RF-02.3, RF-02.4).
- **Depende de:** Módulo 1 (ventas generan movimientos `OUT_SALE`), Módulo 5 (roles).
- **Implementación:**
  - Dominio y casos de uso: `src/core/domain/entities.ts`, `src/core/domain/inventory.ts`,
    `src/core/domain/product-csv.ts`, `src/core/validators/inventory.ts`,
    `src/core/use-cases/inventory/*` (incluido `reactivate-product.ts`).
  - Puertos y adaptadores: `src/core/ports/repositories.ts`,
    `src/infrastructure/repositories/in-memory/*`, `src/infrastructure/repositories/drizzle/*`
    (con `Clock` inyectado en escrituras).
  - UI: `src/ui/modules/inventory/InventoryPage.tsx`,
    `src/ui/modules/pos/PosPage.tsx` (catálogo de venta) y
    `src/ui/composition-root.ts`.

---

## 1. Objetivo

Mantener el catálogo de productos con sus atributos fiscales y comerciales, controlar existencias
exclusivamente mediante un Kardex inmutable y permitir la migración masiva del catálogo por CSV.

El inventario es autoritativo: `inventory_movements` es la fuente de verdad y `products.stock` es
una proyección derivada que se actualiza en la misma transacción que el movimiento.

## 2. Alcance

### Incluido

- Alta, edición, baja lógica (`active = false`) y reactivación (`active = true`) de productos
  (reactivación solo `ADMIN`, actualización 2026-12-18).
- Atributos: nombre, SKU, código de barras, categoría, unidad (`PIECE`, `KG`, `LITER`, `PACKAGE`),
  costo, precio, precio/mínimo de mayoreo, IVA (16 %, 0 %, exento), IEPS porcentual y cuota fija,
  stock mínimo, control de inventario, claves SAT (`satProductKey`, `satUnitKey`).
- Categorías resueltas por nombre sin distinguir mayúsculas; si no existen se crean.
- Ajustes manuales de Kardex: `IN_PURCHASE`, `ADJUSTMENT` (con signo; negativo = merma/robo) y
  `RETURN`; `OUT_SALE` queda reservado al cobro. Las devoluciones parciales de venta y las
  cancelaciones totales generan `RETURN` automático (`referenceType = 'SALE_RETURN'` con
  `referenceId = returnId` en devoluciones parciales; `referenceType = 'SALE'` con
  `referenceId = saleId` en cancelaciones, actualización 2026-12-18).
- La venta persiste la unidad del producto en `sale_items.unit` como snapshot histórico
  (actualización 2026-12-18).
- Importación CSV con validación completa y rechazo atómico; exportación CSV del catálogo completo.
  El guardado/lectura usa diálogo nativo en Tauri (o descarga/input en navegador) y una
  cancelación del diálogo muestra un aviso honesto sin afirmar que el archivo se guardó.
- Página **Inventario** para consultar, buscar, crear/editar/baja/reactivar, ajustar stock, ver
  Kardex, importar y exportar.

### Fuera de alcance

- Importación/exportación de Excel `.xlsx` (la entrega implementa CSV RFC 4180; ver riesgos).
- Impresión de etiquetas/códigos de barras, imágenes, variantes o multi-almacén.
- Órdenes de compra, proveedores o cuentas por pagar.
- Sincronización remota (`syncStatus` solo se marca localmente).

---

## 3. Actores

| Actor | Permisos |
| --- | --- |
| Administrador | Crear/editar/dar de baja/reactivar productos, ajustar Kardex, importar/exportar CSV, consultar catálogo y Kardex. |
| Supervisor / Cajero | Consultar catálogo y Kardex; el catálogo activo alimenta la pantalla **Caja**. No pueden escribir inventario. |
| Sistema | Valida identidades únicas, calcula deltas de stock, rechaza stock negativo y audita cada escritura. |

La autorización se valida en cada caso de uso con `assertRole`; la UI solo oculta botones de
escritura para no administradores.

---

## 4. Contratos

### 4.1 Entidades

```ts
export type ProductUnit = 'PIECE' | 'KG' | 'LITER' | 'PACKAGE';
export type InventoryMovementType = 'IN_PURCHASE' | 'OUT_SALE' | 'ADJUSTMENT' | 'RETURN';

export interface Product {
  id: string;
  barcode: string | null;
  sku: string | null;
  name: string;
  categoryId: string | null;
  categoryName: string | null;
  unit: ProductUnit;
  costCents: number;                 // entero, centavos
  priceCents: number;                // entero > 0, centavos
  wholesalePriceCents: number | null;
  wholesaleMinQty: number | null;
  taxIvaBasisPoints: number;         // 1600 | 0 | -1
  taxIepsBasisPoints: number;        // 0..10000
  taxIepsFixedCentsPerUnit: number;  // centavos por unidad
  pricesIncludeTax: boolean;         // true en MVP
  satProductKey: string;
  satUnitKey: string;
  stock: number;                     // proyección, hasta 3 decimales
  minStock: number;
  trackInventory: boolean;
  active: boolean;
  updatedAt: Date;
  syncStatus: 'LOCAL' | 'PENDING' | 'SYNCED';
}

export interface InventoryMovement {
  id: string;
  productId: string;
  type: InventoryMovementType;
  quantity: number;                  // firmado: negativo solo en ADJUSTMENT
  unitCostCents: number;
  referenceType: string | null;      // 'SALE' | 'SALE_RETURN' | 'IMPORT' | null
  referenceId: string | null;        // saleId, returnId o producto según origen
  notes: string | null;
  createdAt: Date;
  syncStatus: SyncStatus;
}
```

### 4.2 Entradas (Zod)

```ts
const productWriteSchema = z.object({
  actorUserId: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(120),
  sku: z.string().trim().max(40).optional(),
  barcode: z.string().trim().max(32).optional(),
  categoryName: z.string().trim().max(60).optional(),
  unit: z.enum(['PIECE', 'KG', 'LITER', 'PACKAGE']),
  costCents: z.number().int().min(0).max(100_000_000),
  priceCents: z.number().int().min(0).max(100_000_000).positive(),
  wholesalePriceCents: z.number().int().min(0).max(100_000_000).nullable().optional(),
  wholesaleMinQty: z.number().finite().positive().max(1_000_000).nullable().optional(),
  taxIvaBasisPoints: z.union([z.literal(-1), z.literal(0), z.literal(1_600)]),
  taxIepsBasisPoints: z.number().int().min(0).max(10_000),
  taxIepsFixedCentsPerUnit: z.number().int().min(0).max(100_000_000),
  trackInventory: z.boolean(),
  satProductKey: z.string().trim().min(1).max(8),
  satUnitKey: z.string().trim().min(1).max(8),
  minStock: z.number().finite().min(0).max(1_000_000),
});

const updateProductSchema = productWriteSchema.extend({
  productId: z.string().trim().min(1).max(64),
});

const inventoryAdjustmentSchema = z.object({
  actorUserId: z.string().trim().min(1).max(64),
  productId: z.string().trim().min(1).max(64),
  type: z.enum(['IN_PURCHASE', 'ADJUSTMENT', 'RETURN']),
  quantity: z.number().finite().min(-1_000_000).max(1_000_000).refine((v) => v !== 0),
  unitCostCents: z.number().int().min(0).max(100_000_000).optional(),
  notes: z.string().trim().max(300).optional(),
});

const importProductsSchema = z.object({
  actorUserId: z.string().trim().min(1).max(64),
  csv: z.string().min(1).max(2_000_000),
});

const deactivateProductSchema = z.object({
  actorUserId: z.string().trim().min(1).max(64),
  productId: z.string().trim().min(1).max(64),
});

const reactivateProductSchema = z.object({
  actorUserId: z.string().trim().min(1).max(64),
  productId: z.string().trim().min(1).max(64),
});

const exportProductsSchema = z.object({
  actorUserId: z.string().trim().min(1).max(64),
});
```

### 4.3 Importación / exportación CSV

```ts
export const PRODUCT_CSV_HEADERS = [
  'sku', 'codigo_barras', 'nombre', 'categoria', 'unidad', 'costo', 'precio',
  'precio_mayoreo', 'mayoreo_desde', 'iva', 'ieps', 'ieps_cuota', 'stock',
  'stock_minimo', 'controlar_inventario', 'clave_producto_sat', 'clave_unidad_sat',
] as const;

export interface ProductCsvParseResult {
  rows: ProductCsvRow[];
  errors: Array<{ line: number; message: string }>;
}

export interface ImportProductsResult {
  created: number;
  updated: number;
  totalRows: number;
}

export interface ExportProductsResult {
  fileName: string;   // productos-YYYY-MM-DD.csv
  content: string;
  productCount: number;
}
```

Alias de encabezado aceptados (normalizados sin acentos ni mayúsculas): `codigo/barcode`,
`name`, `category`, `unit`, `cost`, `price`, `mayoreo`, `existencia`, `minimo`, `inventariable`,
`clave_sat`, `unidad_sat`.

---

## 5. Reglas de inventario

```text
delta(IN_PURCHASE) = +|cantidad|
delta(RETURN)      = +|cantidad|
delta(OUT_SALE)    = -|cantidad|   (solo checkout)
delta(ADJUSTMENT)  = cantidad con signo (negativo = merma)
```

- `IN_PURCHASE`, `RETURN` y `ADJUSTMENT` manuales exigen cantidad distinta de cero; los dos
  primeros exigen cantidad positiva; `OUT_SALE` manual se rechaza con
  `INVALID_INVENTORY_MOVEMENT`.
- En `ADJUSTMENT` negativo, `stock actual + cantidad` no puede ser menor a cero
  (`INSUFFICIENT_STOCK`); el rechazo no inserta movimiento ni modifica el stock.
- Solo se ajustan productos activos que controlen inventario (`PRODUCT_INACTIVE` o
  `INVALID_INVENTORY_MOVEMENT`).
- El alta siempre nace con `stock = 0`; editar un producto nunca cambia su stock. Las compras
  nuevas se registran como movimientos `IN_PURCHASE`.
- Si `IN_PURCHASE` incluye `unitCostCents`, se actualiza `product.costCents` en la misma
  transacción; si se omite, el movimiento usa el costo actual del producto.
- Identidad única: SKU y código de barras se comparan sin mayúsculas contra todos los productos
  (incluidos inactivos); cualquier colisión lanza `PRODUCT_DUPLICATE`.
- Categoría: se busca por nombre normalizado (`es-MX`, sin mayúsculas); si existe se reutiliza, si
  no se crea con el siguiente color de la paleta fija.
- La baja lógica marca `active = false`; el producto desaparece del catálogo de venta, pero sigue
  en el listado de inventario y en el export CSV.
- Reactivación (`ReactivateProduct`, actualización 2026-12-18): solo `ADMIN`; carga el producto
  (`PRODUCT_NOT_FOUND`), marca `active = true`, `syncStatus = 'PENDING'`, actualiza `updatedAt`
  con el `Clock` inyectado y audita `PRODUCT_REACTIVATE` con nombre y SKU; el producto vuelve al
  catálogo activo de Caja conservando su stock y Kardex. El caso de uso es idempotente sobre un
  producto ya activo (lo deja activo y audita la acción).
- Devoluciones y stock (actualización 2026-12-18): `ReturnSale` devuelve stock de productos
  inventariables con Kardex `RETURN`, cantidades y costos originales de la línea, `referenceType =
  'SALE_RETURN'` y `referenceId = returnId`; la cancelación total (`CancelSale`) usa Kardex
  `RETURN` con `referenceType = 'SALE'` y `referenceId = saleId`. Los productos sin
  `trackInventory` no generan movimiento de stock.
- Unidad histórica (actualización 2026-12-18): `SaleLine.unit` se persiste en `sale_items.unit`
  como snapshot de la unidad vendida; los tickets y devoluciones conservan la unidad original.

### 5.1 CSV

- Parser RFC 4180 propio: BOM, comillas dobles, comillas escapadas (`""`), comas y saltos de
  línea dentro de comillas, CRLF y LF; ignora líneas vacías.
- Encabezados mínimos obligatorios: `nombre` y `precio` (con alias). Cualquier fila inválida
  produce `INVALID_CSV` con errores por línea y **no escribe nada** (rollback completo).
- Reglas por fila:
  - `nombre` obligatorio; `precio` obligatorio, decimal con hasta 2 decimales, > 0.
  - `costo` vacío = 0; `precio_mayoreo` / `mayoreo_desde` vacíos = `null`.
  - `iva` vacío = 16 % (`1600`); `exento`/`exempt` = `-1`; porcentaje 0–100 convertido a basis
    points (`Math.round(valor * 100)`).
  - `ieps` vacío = 0; `ieps_cuota` vacío = 0; ambos validados como moneda/tasa.
  - `stock` y `stock_minimo` >= 0 con hasta 3 decimales (vacío = 0).
  - `unidad` vacía = `PIECE`; acepta `pza/pieza/piece`, `kg/kilo/kilogramo`, `l/lt/litro/liter`,
    `paq/paquete/package`.
  - Cada fila requiere `sku` o `codigo_barras`; un mismo SKU/código repetido dentro del CSV se
    rechaza.
  - `controlar_inventario` acepta `1/si/sí/true/yes/x` o `0/no/false/n`; vacío = `true`.
  - `clave_producto_sat` vacío = `01010101`; `clave_unidad_sat` vacío = `KGM` para `KG`, si no
    `H87`.
- Coincidencia con producto existente: por SKU **o** código de barras (sin distinguir
  mayúsculas). Al actualizar se conserva `id`, `active` y `stock` base.
- Diferencia de existencias: `delta = stockFila − stockActual`. Si `delta != 0` se crea un
  movimiento con `referenceType = 'IMPORT'`: `IN_PURCHASE` si es positivo, `ADJUSTMENT` negativo
  si es negativo, ambos con `quantity = delta` y `unitCostCents = costoFila`. Los productos nuevos
  parten de stock 0, por lo que un stock inicial positivo genera `IN_PURCHASE`.
- Se audita `PRODUCT_IMPORT` con `created`, `updated` y número de movimientos.
- Exportación: incluye todos los productos (activos e inactivos), encabezados de
  `PRODUCT_CSV_HEADERS`, importes con 2 decimales, tasas `exento` o porcentaje con 2 decimales,
  booleanos `si`/`no`, fin de línea CRLF. El resultado puede reimportarse.

---

## 6. Flujos

### 6.1 Alta / edición / baja / reactivación

1. Validar con Zod y verificar rol `ADMIN`.
2. En alta: normalizar SKU/código vacíos a `null`, verificar identidad única, resolver/crear
   categoría y guardar con `stock = 0`, `active = true`, `pricesIncludeTax = true`,
   `syncStatus = 'PENDING'`.
3. En edición: cargar producto (`PRODUCT_NOT_FOUND`), verificar identidad excluyendo el propio
   producto y actualizar atributos sin tocar `stock` ni `active`.
4. En baja: marcar `active = false`; el checkout rechaza productos inactivos con
   `PRODUCT_INACTIVE`.
5. En reactivación (`ReactivateProduct`): verificar rol `ADMIN`, cargar producto
   (`PRODUCT_NOT_FOUND`), marcar `active = true`, `syncStatus = 'PENDING'`, actualizar `updatedAt`
   y auditar `PRODUCT_REACTIVATE`.
6. Auditar `PRODUCT_CREATE`, `PRODUCT_UPDATE`, `PRODUCT_DEACTIVATE` o `PRODUCT_REACTIVATE`.

### 6.2 Ajuste de Kardex

1. Validar entrada, rol `ADMIN`, existencia y estado activo del producto y que controle inventario.
2. Validar el movimiento con `assertAdjustableMovement`.
3. Crear movimiento inmutable `PENDING` y aplicarlo con `applyMovements`, que suma el delta a
   `products.stock` y marca el producto `PENDING`.
4. Si es compra con costo unitario, actualizar `product.costCents`.
5. Auditar `INVENTORY_ADJUSTMENT` con movimiento, tipo, cantidad, stock resultante y notas.

### 6.3 Importación / exportación

1. UI **Inventario** (solo botones visibles para `ADMIN`) abre modal de importación: permite
   seleccionar archivo `.csv` o pegar texto. Llama `ImportProducts`.
2. `ImportProducts` valida rol, parsea y valida todo el archivo, resuelve categorías con caché,
   crea/actualiza productos y aplica movimientos en una sola unidad de trabajo; cualquier error
   revierte todo.
3. **Exportar** llama `ExportProducts` y descarga el CSV con `downloadTextFile`.
4. La página refresca la lista y muestra el resultado de la importación.

### 6.4 Flujo de UI de inventario

1. `InventoryPage` lista todos los productos con búsqueda por nombre, SKU o código; muestra
   insignias de total y stock bajo (`active && trackInventory && stock <= minStock`).
2. Cada fila muestra costo, precio, stock con unidad, mínimo y acciones: Kardex (todos los
   usuarios) y, para `ADMIN`, ajustar stock y editar en productos activos, dar de baja en activos
   y **Reactivar** (botón `title="Reactivar"` con confirmación) en productos inactivos.
3. **Ajustar stock** abre modal con tipo Entrada/Ajuste/Devolución, cantidad (negativa permitida
   solo en Ajuste), costo unitario (solo Entrada) y notas.
4. **Kardex** consulta `inventory.listMovements(productId)` y muestra los movimientos; el modal
   muestra signo/magnitud (las salidas por venta se presentan con `−`).
5. `PosPage` consume el catálogo activo mediante `ProductRepository.search`; un producto
   inactivo no se puede vender.

---

## 7. Criterios de aceptación (Gherkin)

### CA-01 — Solo administradores escriben inventario

```gherkin
Dado un usuario con rol Cajero o Supervisor
Cuando intenta crear, editar o dar de baja un producto, ajustar stock o importar/exportar CSV
Entonces se rechaza con PERMISSION_DENIED
Y no se modifica el catálogo ni el Kardex
```

### CA-02 — Alta con stock inicial cero

```gherkin
Dado un administrador activo
Cuando crea un producto con stock mínimo y atributos fiscales
Entonces el producto se guarda con stock 0, activo y precios con impuestos incluidos
Y se audita PRODUCT_CREATE
```

### CA-03 — Identidad única sin distinguir mayúsculas

```gherkin
Dado un producto existente con SKU "BEB-001" o código de barras "7501055300016"
Cuando se intenta crear u otro producto con el mismo SKU o código, o editar otro producto para colisionar
Entonces se rechaza con PRODUCT_DUPLICATE
Y no se escribe ningún producto
```

### CA-04 — Categoría reutilizada

```gherkin
Dada la categoría "Bebidas"
Cuando se crea un producto con categoría "bebidas"
Entonces el producto referencia la categoría existente
Y no se crea una categoría duplicada
```

### CA-05 — Edición no altera stock ni permite identidad ajena

```gherkin
Dado un producto con stock 48
Cuando el administrador cambia nombre y precio conservando su SKU e identidad
Entonces el stock permanece en 48
Y se audita PRODUCT_UPDATE
```

### CA-06 — Entrada de compra actualiza stock y costo

```gherkin
Dado un producto con stock 3 y costo $10.50
Cuando el administrador registra IN_PURCHASE de 10 con costo unitario $19.50
Entonces el stock resultante es 13 y el costo del producto es $19.50
Y el movimiento queda PENDING con notas
Y se audita INVENTORY_ADJUSTMENT
```

### CA-07 — Merma y bloqueo de stock negativo

```gherkin
Dado un producto con stock 45
Cuando se registra ADJUSTMENT de −3 con notas
Entonces el stock queda en 45
```

```gherkin
Dado un producto con stock 45
Cuando se registra ADJUSTMENT de −46
Entonces se rechaza con INSUFFICIENT_STOCK
Y no se inserta movimiento ni cambia el stock
```

### CA-08 — Baja lógica

```gherkin
Dado un producto activo
Cuando el administrador lo da de baja
Entonces active pasa a false y desaparece del catálogo de venta
Y el Kardex posterior rechaza ajustes con PRODUCT_INACTIVE
Y el producto sigue visible en listAll y en el export CSV
```

```gherkin
Dado un producto inactivo
Cuando un administrador lo reactiva
Entonces active pasa a true, syncStatus a PENDING y updatedAt se actualiza
Y se audita PRODUCT_REACTIVATE y vuelve al catálogo de Caja
Cuando un cajero o supervisor intenta reactivarlo o el producto no existe
Entonces se rechaza con PERMISSION_DENIED o PRODUCT_NOT_FOUND sin modificarlo
```

### CA-09 — Importación CSV atómica

```gherkin
Dado un CSV con filas válidas que crean y actualizan productos
Cuando el administrador lo importa
Entonces se crean/actualizan los productos, se reutilizan categorías y se registran movimientos IMPORT por diferencias de stock
Y se audita PRODUCT_IMPORT
```

```gherkin
Dado un CSV con al menos una fila inválida (precio, RFC de encabezado, identidad repetida o stock negativo)
Cuando el administrador lo importa
Entonces se rechaza con INVALID_CSV
Y no se crea, actualiza ni mueve ningún producto
```

### CA-10 — CSV con comillas y round-trip

```gherkin
Dado un CSV con nombres que contienen comillas, comas y saltos de línea escapados
Cuando se importa
Entonces el parser conserva el contenido exacto
Y al exportar y reimportar el catálogo los productos y campos fiscales se conservan
```

### CA-11 — Devoluciones y cancelación devuelven stock (actualización 2026-12-18)

```gherkin
Dada una venta con productos inventariables y no inventariables
Cuando se registra una devolución parcial con ReturnSale
Entonces solo los productos inventariables generan Kardex RETURN con referenceType SALE_RETURN y referenceId del return
Y se conservan cantidad, costo y unidad originales de la línea
Cuando se cancela totalmente la venta con CancelSale
Entonces el stock regresado usa Kardex RETURN con referenceType SALE y referenceId de la venta
```

---

## 8. Errores

| Código | Causa |
| --- | --- |
| `PRODUCT_DUPLICATE` | SKU o código de barras ya usado por otro producto |
| `PRODUCT_NOT_FOUND` | Producto inexistente en edición, baja, reactivación o ajuste |
| `PRODUCT_INACTIVE` | Producto dado de baja en ajuste o venta |
| `INVALID_INVENTORY_MOVEMENT` | `OUT_SALE` manual, cantidad cero, signo inválido, cantidad fuera de rango o producto sin control de inventario |
| `INSUFFICIENT_STOCK` | Ajuste negativo que dejaría stock < 0 |
| `INVALID_CSV` | Encabezados incompletos, CSV vacío, fila inválida o identidad repetida dentro del archivo |
| `PERMISSION_DENIED` / `USER_INACTIVE` / `USER_NOT_FOUND` | Actor sin rol `ADMIN` (incluida la reactivación) o inactivo/inexistente |

Los errores de Zod en los casos de uso se propagan como `ZodError` antes de abrir la unidad de
trabajo.

---

## 9. Persistencia

- Tablas existentes: `products`, `categories`, `inventory_movements`, `audit_logs` (16 tablas en
  el esquema Drizzle).
- La migración `0000_great_blockbuster.sql` incluye `tax_*_basis_points`, `wholesale_*`, claves
  SAT, `min_stock`, `track_inventory`, `active`, `updated_at` y `sync_status`; la migración v2
  (`0001_deep_scarecrow.sql` Drizzle / `src-tauri/migrations/0001_sale_returns.sql`) agrega
  `sale_items.unit` y las tres tablas de devoluciones. Verificada con
  `cargo test --manifest-path src-tauri/Cargo.toml --lib` (14 pruebas, incluida la actualización
  de versión 1→2).
- `inventory_movements` es solo inserción (inmutable); `products` guarda la proyección y se
  actualiza en la misma transacción que el movimiento.
- En memoria el rollback es atómico por snapshot. En SQLite la unidad de trabajo Drizzle está
  implementada y usa la sesión transaccional nativa de `specs/001-pos-checkout.md` (`BEGIN
  IMMEDIATE` sobre una conexión dedicada) en el pool Rust único, tras eliminar
  `tauri-plugin-sql`. Verificado 2026-12-16 con `cargo test --lib` (14 pruebas), build Tauri
  debug y arranque con base nueva íntegra.
- Actualización 2026-12-16: la UI ya consume el adaptador Drizzle mediante `bootstrapApp()`:
  SQLite Wasm/OPFS en navegador, SQLite nativo en Tauri y seed en memoria solo con `?demo=1` (o
  fallback `:memory:` con aviso si falta OPFS). Los repositorios Drizzle implementan los
  contratos de productos, categorías, inventario y auditoría y reciben un `Clock` inyectado
  (`SystemClock` en el composition root) para los timestamps de escritura.

---

## 10. Pruebas

- `src/core/use-cases/inventory/inventory.test.ts`:
  - Permisos de escritura solo para administrador; stock inicial cero en alta.
  - Reactivación de productos inactivos solo por `ADMIN` (`PRODUCT_REACTIVATE`, vuelve al catálogo
    activo), rechazo a cajero/supervisor y producto inexistente (`PERMISSION_DENIED`/
    `PRODUCT_NOT_FOUND`).
  - Reutilización de categorías sin duplicar (sin distinguir mayúsculas).
  - Rechazo de SKU/código duplicados (incluidos inactivos) y actualización de producto sin tocar
    stock ni permitir identidades ajenas.
  - Baja lógica oculta del catálogo activo y bloquea ajustes posteriores.
  - Entrada de compra con actualización de stock y costo, auditoría `INVENTORY_ADJUSTMENT`.
  - Mermas negativas (`ADJUSTMENT`) y rechazo de stock negativo sin escribir movimiento.
  - Validación de cantidades, permisos, productos sin control de inventario y movimientos
    `OUT_SALE` manuales.
  - Cantidades fraccionadas (productos a granel).
  - Importación CSV: creación/actualización, categorías, movimientos `IMPORT`, rechazo atómico
    con filas inválidas, encabezados incompletos, SKU repetidos, stock negativo, comillas/comas/
    saltos de línea escapados y export/reimportación del catálogo completo.
- Devoluciones parciales y cancelación total con Kardex `RETURN`: cubiertas en
  `src/core/domain/returns.test.ts`, `src/core/use-cases/checkout/return-sale.test.ts` y
  `src/core/use-cases/checkout/cancel-sale.test.ts` (solo inventariables, costos/cantidad
  originales, `SALE_RETURN` vs `SALE`, rollback).
- Estado verificado de la suite completa (actualización 2026-12-19): **214 pruebas en verde** en
  23 archivos (`npm test`), 14 pruebas Rust (`cargo test --lib`, migración v2), `npx tsc --noEmit`,
  `npm run build`, smoke E2E web v3, smoke Tauri de escritorio y revalidación nativa del respaldo
  v3/Ed25519 (73 aserciones) sobre el build Tauri debug actual.
- `src/infrastructure/repositories/drizzle/drizzle-repositories.test.ts` (regresión con
  `node:sqlite`): el join de producto devuelve `products.name` como nombre y `categories.name`
  como categoría (`category_name`), sin colisión en filas-objeto.
- Smoke E2E web OPFS automatizado (`npm run test:e2e`, `scripts/e2e-smoke.mjs`): en Chrome/Edge
  headless crea producto, registra entrada de inventario (Kardex), abre turno, vende con descuentos
  autorizados, cancela una venta con devolución de stock y verifica persistencia del catálogo tras
  recargar y restaurar un respaldo cifrado v3 con `.sig` Ed25519 y código de recuperación. No
  cubre devoluciones parciales, reactivación de productos ni importación/exportación CSV desde UI.
  El flujo de UI de inventario no se ejecuta dentro de Vitest (entorno Node).

---

## 11. Riesgos

1. **Excel `.xlsx` no implementado.** RF-02.4 menciona CSV/Excel; la entrega cubre CSV RFC 4180
   únicamente. La UI acepta archivo `.csv` o texto pegado; no hay lector `.xlsx` ni dependencia
   de hoja de cálculo.
2. **SQLite con transacción nativa verificada en ejecución.** La sesión de
   `specs/001-pos-checkout.md` implementa `BEGIN IMMEDIATE` sobre una conexión dedicada del pool
   Rust único. Verificado 2026-12-16: `cargo test --lib` (14 pruebas), `cargo check`, build Tauri
   debug y arranque del ejecutable con base nueva en WAL e `integrity_check = ok`. La UI está
   conectada al adaptador (SQLite Wasm/OPFS en web, nativo en Tauri; `?demo=1` en memoria). El
   alta de producto y el ajuste de Kardex se validaron en la app Tauri de escritorio el 2026-12-17
   vía WebView2 CDP (incluida persistencia tras recargar, reiniciar y restaurar respaldo); el
   guardado nativo SAF del CSV se validó el 2026-12-17 en emulador Android API 37 (incluida la
   cancelación del diálogo con aviso honesto y sin archivo escrito; validación manual, no CI). La
   migración v2 que agrega `sale_items.unit` está cubierta por 14 pruebas Rust y la suite del
   worker web. Actualización 2026-12-19: smoke Tauri de escritorio y revalidación nativa del
   respaldo v3/Ed25519 (73 aserciones) ejecutados sobre el build actual; CI
   (`.github/workflows/ci.yml`) es opcional y no bloqueante, con su ejecución en GitHub Actions dada
   por cerrada. La repetición manual de la validación SAF Android sobre el build v3/Ed25519 queda
   como verificación manual opcional (no automatizada).
3. **Reactivación de productos (resuelto 2026-12-18).** `ReactivateProduct` permite a `ADMIN`
   reactivar productos inactivos con auditoría `PRODUCT_REACTIVATE` y botón `Reactivar` en
   Inventario; conserva stock/Kardex y vuelve al catálogo de Caja. No hay borrado físico ni
   historial visual de altas/bajas más allá de la auditoría.
4. **Sin impresión de etiquetas ni ESC/POS.** El Kardex y export CSV son la salida operativa.
5. **Alertas de stock bajo pasivas.** Se muestran en Inventario, Reportes y en el evento
   `sale.completed`; no hay notificaciones externas ni reposición automática.
