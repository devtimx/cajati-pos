# CajaTi POS

Punto de venta **local-first** para comercio minorista en México, hecho por **DevTiMx**.
Construido con React 19, TypeScript, Tauri v2, Drizzle ORM y SQLite bajo arquitectura hexagonal.

> **Estado:** MVP v0.1 — flujo de caja (catálogo, ticket, cobro y recibo) funcional sobre
> persistencia en memoria. La capa SQLite/Drizzle y el shell Tauri están preparados, pero
> todavía no están conectados a la UI. Consulta [Limitaciones y bloqueos](#limitaciones-y-bloqueos-actuales).

## Stack

| Capa | Tecnología |
| --- | --- |
| UI | React 19, TypeScript estricto, Tailwind CSS v4, Zustand, lucide-react |
| Dominio | TypeScript puro (sin React, Tauri ni SQL) |
| Validación | Zod |
| Persistencia | Drizzle ORM + SQLite (`tauri-plugin-sql` / adaptador en memoria) |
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

La demo arranca con el negocio **Abarrotes La Esquina**, la cajera **Ana López**, un turno
abierto con fondo de caja y 12 productos con IVA/IEPS variados, además de la clienta
**María González** con línea de crédito. Los datos se reinician al recargar la página.

### Atajos

| Tecla | Acción |
| --- | --- |
| `F1` | Abrir cobro del ticket actual |
| `F2` / `Ctrl+K` | Enfocar búsqueda de productos |
| `Enter` en búsqueda | Agregar coincidencia exacta de código/SKU (o único resultado) |
| `Esc` | Cerrar modal / limpiar búsqueda |

## Arquitectura

La regla de dependencias apunta siempre hacia `src/core`:

```
src/
├─ core/                       # 100 % agnóstico de plataforma
│  ├─ domain/                  # dinero (centavos), impuestos, carrito, entidades, errores
│  ├─ ports/                   # repositorios, reloj/ID, EventBus
│  ├─ events/                  # bus de eventos en memoria
│  ├─ validators/              # esquemas Zod de contratos de entrada
│  └─ use-cases/checkout/      # CompleteSale + pruebas
├─ infrastructure/             # adaptadores que implementan los puertos
│  ├─ database/                # esquema Drizzle, migración SQL, proxy Tauri SQL, seed demo
│  ├─ repositories/in-memory/  # unit of work serializado con rollback (demo y pruebas)
│  ├─ repositories/drizzle/    # repositorios SQLite + DrizzleCheckoutUnitOfWork
│  └─ system/                  # reloj del sistema y UUIDv7
├─ ui/                         # React: páginas, componentes, hooks, store, composition root
src-tauri/                     # shell Tauri v2, plugin SQL, migraciones, capabilities,icons
specs/001-pos-checkout.md      # especificación del flujo de cobro
cajati-pos-sdd-spec.md         # especificación técnica y de producto (fuente)
```

### Decisiones clave

- **Dinero en centavos enteros.** Todo importe monetario es `integer`; los impuestos usan
  aritmética entera con redondeo half-up (`divideRoundHalfUp`). Las cantidades sí admiten
  hasta 3 decimales para productos a granel.
- **Tasas en basis points.** `1600` = IVA 16 %, `0` = tasa 0 %, `-1` = exento, `800` = IEPS 8 %.
  IEPS por cuota fija se configura por unidad. IEPS se calcula antes del IVA.
- **Precios con impuestos incluidos por defecto** (`pricesIncludeTax`), desglosando IVA/IEPS
  para el ticket.
- **Caso de uso `CompleteSale`.** Valida turno/usuario, stock, pagos, efectivo y crédito;
  genera folio y venta; registra Kardex `OUT_SALE`; actualiza deuda; publica
  `sale.completed`. Todo dentro de una unidad de trabajo.
- **Idempotencia.** La venta guarda `idempotencyKey`; un reintento devuelve la venta original
  con `replayed: true` sin duplicar stock ni folio.
- **EventBus interno.** Permite futuros plugins (CFDI 4.0, WhatsApp, sincronización) sin
  modificar el checkout.
- **Kardex autoritativo.** Los movimientos de inventario son inmutables; `products.stock` es
  una proyección que se actualiza en la misma transacción.
- **Composition root.** `src/ui/composition-root.ts` es el único lugar donde se ensamblan
  adaptadores; hoy usa `InMemoryDatabase` con seed demo.

### Base de datos

- Esquema Drizzle: `src/infrastructure/database/schema.ts`.
- Migración generada: `src/infrastructure/database/migrations/0000_great_blockbuster.sql`
  (copia para Tauri en `src-tauri/migrations/0000_initial.sql`, registrada en
  `src-tauri/src/lib.rs`).
- Cambios de esquema: `npm run db:generate` (nunca editar migraciones ya liberadas).
- El adaptador `src/infrastructure/database/client.ts` traduce las filas-objeto de
  `tauri-plugin-sql` a arreglos posicionales para `drizzle-orm/sqlite-proxy`.

### Seguridad

- Validación Zod en todos los límites de entrada del caso de uso.
- Autorización de turno/usuario dentro de `CompleteSale` (no solo en la UI).
- Sin SQL concatenado, sin secretos en el repositorio y con CSP definida en `tauri.conf.json`.
- Capabilities de Tauri limitadas a SQL (`src-tauri/capabilities/default.json`).
- Los errores de negocio usan códigos estables (`AppErrorCode`) y no exponen rutas ni stack.

## Pruebas

```bash
npm test
```

Cubren:

- IVA 16 %, tasa 0 %, exento, precios con y sin impuestos incluidos.
- IEPS porcentual y por cuota fija, calculado antes del IVA.
- Granel (`0.250 kg`), descuentos y cuadratura de centavos.
- Venta en efectivo con cambio, pago mixto y crédito con actualización de saldo.
- Stock insuficiente, turno cerrado, turno ajeno, usuario inactivo.
- Idempotencia ante doble envío, rollback de venta/inventario/deuda.
- Rechazo de solicitudes inválidas con Zod.

La especificación de aceptación completa está en [`specs/001-pos-checkout.md`](specs/001-pos-checkout.md).

## Limitaciones y bloqueos actuales

1. **Demo en memoria.** La UI usa `InMemoryDatabase`; al recargar se pierden ventas. El
   camino SQLite/Drizzle está implementado pero aún no se selecciona en el composition root.
2. **Atomicidad de transacciones con `tauri-plugin-sql`.** El plugin usa un pool de
   conexiones; ejecutar `BEGIN IMMEDIATE`, las sentencias y `COMMIT` como llamadas separadas
   puede tomar conexiones distintas. Antes de habilitar escrituras financieras reales se
   necesita un comando Rust con una sola conexión o una API transaccional del plugin.
   `DrizzleCheckoutUnitOfWork` implementa el protocolo, pero **no debe considerarse atómico
   en producción** hasta resolver esto.
3. **Sin compilación nativa verificada.** El entorno de desarrollo actual no tiene Rust/Cargo,
   por lo que `npm run tauri dev/build` no se ha ejecutado.
4. **Sin autenticación PIN.** Usuario y turno están fijados en el composition root.
5. **Ticket e impresión.** La impresión usa `window.print()` (58/80 mm vía CSS); no hay
   ESC/POS nativo ni PDF/WhatsApp. Las líneas de venta no guardan la unidad del producto; el
   recibo la consulta del catálogo.
6. **Fuera de este MVP:** tickets pausados, cancelaciones/devoluciones, descuentos manuales con
   PIN, apertura/cierre de turno con cortes X/Z, reportes, respaldo/restauración, CFDI y sync.

## Documentación

- [`cajati-pos-sdd-spec.md`](cajati-pos-sdd-spec.md) — especificación SDD del producto.
- [`specs/001-pos-checkout.md`](specs/001-pos-checkout.md) — spec del flujo de cobro.
- [`AGENTS.md`](AGENTS.md) — estándares de ingeniería para agentes.
