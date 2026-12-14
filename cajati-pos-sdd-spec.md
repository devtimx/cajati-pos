# Especificación Técnica y de Producto (SDD): CajaTi POS (by DevTiMx)

**Producto:** CajaTi POS  
**Autor / Marca:** DevTiMx (`devtimx/cajati-pos`)  
**Versión:** 1.0.0  
**Enfoque:** Spec-Driven Development (SDD) / Local-First / Arquitectura Hexagonal  
**Stack Base:** React 19 + TypeScript + Tauri v2 + Drizzle ORM + SQLite  
**Licencia Sugerida:** MIT (Distribución Gratuita y Extensible)

---

## 1. Visión y Principios Arquitectónicos

### 1.1 Propósito
**CajaTi POS (by DevTiMx)** es un Sistema de Punto de Venta gratuito, rápido, multiplataforma (**Desktop, Móvil y Web**) y **100% funcional sin conexión a internet (Local-First)**, diseñado específicamente para el comercio minorista en México (abarrotes, papelerías, farmacias, cafeterías y misceláneas).

### 1.2 Principios de Extensibilidad (Del Monolito Local a la Nube)
Para garantizar que **CajaTi POS** inicie como un paquete autocontenido (**React + Tauri + SQLite**) pero pueda escalar a un modelo **Cliente-Servidor** (con backend centralizado, múltiples sucursales o facturación electrónica CFDI 4.0) sin reescribir la interfaz ni las reglas de negocio, el sistema se rige por:

1. **Arquitectura Hexagonal (Puertos y Adaptadores):** La UI y los casos de uso dependen exclusivamente de interfaces (`Repositories` y `Services`), nunca de SQLite ni de APIs HTTP directamente.
2. **Esquema Único Compartido:** Las entidades, validaciones (Zod) y tipos TypeScript viven en un núcleo común (`src/core`), reutilizable tanto en el cliente local como en un futuro servidor Node.js/Bun/Go.
3. **Motor de Eventos y Hooks (Plugin System):** Las acciones críticas (ej. `onSaleCompleted`, `onLowStock`) emiten eventos internos que permiten acoplar módulos externos o extensiones desarrolladas por **DevTiMx** o la comunidad (sincronización en la nube, timbrado SAT, notificaciones WhatsApp) sin modificar el código base.

---

## 2. Arquitectura del Sistema

### 2.1 Diagrama de Capas

```text
+-------------------------------------------------------------------+
|               CAPA DE PRESENTACIÓN (UI - CajaTi POS)              |
|         React + TypeScript + Tailwind CSS + Shadcn/ui             |
|   (Pantallas: Caja, Inventario, Cortes, Clientes, Configuración)  |
+---------------------------------+---------------------------------+
                                  | Invoca Casos de Uso
                                  v
+-------------------------------------------------------------------+
|                   NÚCLEO DE DOMINIO (src/core)                    |
|  - Entidades y Esquemas Zod (Reglas de negocio México: IVA/IEPS)  |
|  - Casos de Uso (RegistrarVenta, AplicarDescuento, CorteCaja)     |
|  - Puertos / Interfaces (IProductRepository, ISaleRepository)     |
|  - Event Bus Interno (Para extensiones y futuros webhooks)        |
+---------------------------------+---------------------------------+
                                  | Implementado por Adaptadores
                 +----------------+----------------+
                 v                                 v
+---------------------------------+ +-------------------------------+
|   ADAPTADOR LOCAL (Fase 1 MVP)  | | ADAPTADOR REMOTO (Fase 2+)    |
|   Drizzle ORM + SQLite          | | REST / GraphQL / Sync Engine  |
|   - Desktop/Móvil: tauri-sql    | | - Backend (Node/Go/.NET)      |
|   - Web: sqlite-wasm (OPFS)     | | - PostgreSQL / MySQL / Turso  |
+---------------------------------+ +-------------------------------+
```

### 2.2 Estructura de Directorios (`devtimx/cajati-pos`)

```text
cajati-pos/
├── src-tauri/                  # Configuración nativa Tauri v2 (Desktop y Móvil)
├── src/
│   ├── core/                   # 100% agnóstico a React y a la BD (Portátil a Backend)
│   │   ├── domain/             # Entidades, Value Objects (Dinero en centavos, RFC)
│   │   ├── ports/              # Interfaces de Repositorios y Servicios externos
│   │   ├── use-cases/          # Lógica de negocio pura (Ventas, Inventario, Turnos)
│   │   ├── events/             # Bus de eventos para plugins y extensibilidad
│   │   └── validators/         # Esquemas Zod compartidos
│   ├── infrastructure/         # Implementaciones concretas de los Puertos
│   │   ├── database/
│   │   │   ├── schema.ts       # Definición de tablas con Drizzle ORM
│   │   │   ├── client.ts       # Selector automático (Tauri SQLite vs Web Wasm)
│   │   │   └── migrations/     # Migraciones SQL versionadas
│   │   ├── repositories/       # Implementación Drizzle de IProductRepository, etc.
│   │   ├── hardware/           # Adaptadores de Impresión Térmica (ESC/POS) y Básculas
│   │   └── sync/               # (Stub) Adaptador listo para sincronización futura
│   ├── ui/                     # Capa de presentación React
│   │   ├── components/         # Componentes reutilizables
│   │   ├── modules/            # Vistas agrupadas por módulo (pos, inventory, cash)
│   │   ├── hooks/              # Hooks de estado (Zustand / TanStack Query)
│   │   └── layouts/            # Layouts adaptativos (Desktop vs Móvil/Tablet)
│   └── main.tsx
├── specs/                      # Documentos de especificación por feature (SDD)
├── drizzle.config.ts
└── package.json
```

---

## 3. Especificación de Módulos Básicos (MVP México)

### Módulo 1: Punto de Venta y Cobro (Caja Rápida)
* **Objetivo:** Permitir el registro ágil de ventas mediante lector de código de barras, búsqueda por nombre/SKU o selección táctil.
* **Requerimientos Funcionales:**
  * **RF-01.1:** Búsqueda instantánea (< 50ms) por código de barras (EAN-13, UPC, internos), SKU o descripción.
  * **RF-01.2:** Soporte para productos a granel (peso/fracción, ej. `0.250 kg`) con cálculo automático de importe.
  * **RF-01.3:** Manejo de múltiples carritos en espera (tickets pausados) para atender a otro cliente sin perder la cuenta actual.
  * **RF-01.4:** Cálculo preciso de impuestos mexicanos: **IVA (16%, 0%, Exento)** e **IEPS** (tasa o cuota fija para bebidas saborizadas, botanas, cigarros, etc.) configurables por producto.
  * **RF-01.5:** Métodos de pago locales: **Efectivo** (con cálculo automático de cambio), **Tarjeta Débito/Crédito** (registro de referencia/terminal externa), **Transferencia SPEI**, **Vales de Despensa** y **Pago Mixto** (combinación de métodos en una misma venta).
  * **RF-01.6:** Emisión de ticket de venta en formato térmico (**58mm y 80mm**) con branding configurable del comercio y pie opcional *"Powered by CajaTi POS - DevTiMx"*, vía impresión nativa/ESC-POS o exportación a PDF/WhatsApp.

### Módulo 2: Catálogo e Inventario
* **Objetivo:** Controlar existencias, costos, precios y alertas de resurtido.
* **Requerimientos Funcionales:**
  * **RF-02.1:** Alta, edición y baja lógica (*soft-delete*) de productos.
  * **RF-02.2:** Atributos por producto: Código de barras, Nombre, Categoría, Unidad de medida (Pieza, Kg, Litro, Paquete), Precio de compra (costo), Precio de venta (menudeo y mayoreo opcional a partir de N unidades), Stock actual, Stock mínimo, Tasa IVA, Tasa IEPS y **Clave Producto/Servicio SAT** (opcional en MVP, preparado para CFDI 4.0).
  * **RF-02.3:** Kardex de movimientos de inventario (Entrada por compra, Salida por venta, Ajuste manual por merma/robo, Devolución).
  * **RF-02.4:** Importación y exportación masiva mediante archivos **CSV / Excel** para facilitar la migración de tiendas existentes.

### Módulo 3: Control de Caja y Turnos (Cortes X y Z)
* **Objetivo:** Garantizar la cuadratura del efectivo y trazabilidad por cajero.
* **Requerimientos Funcionales:**
  * **RF-03.1:** Apertura de turno declarando el **fondo inicial de caja** (morralla).
  * **RF-03.2:** Registro de entradas y salidas de efectivo no relacionadas a ventas (ej. pago a proveedor de pan/refresco en efectivo, retiro parcial de seguridad).
  * **RF-03.3:** **Corte X** (consulta parcial sin cerrar turno) y **Corte Z** (cierre definitivo de turno con conteo ciego de efectivo, desglose por método de pago, cálculo de diferencia/sobrante/faltante y resumen de impuestos).

### Módulo 4: Clientes y Fiado / Créditos Locales
* **Objetivo:** Gestionar clientes frecuentes, cuentas por cobrar informales ("fiado") y datos fiscales.
* **Requerimientos Funcionales:**
  * **RF-04.1:** Directorio de clientes con Nombre/Razón Social, Teléfono, **RFC**, **Régimen Fiscal** y **Código Postal** (datos mínimos requeridos por el SAT para CFDI 4.0 en caso de integrar facturación futura).
  * **RF-04.2:** Límite de crédito y control de saldo pendiente (abonos parciales a cuenta con emisión de comprobante de abono).

### Módulo 5: Usuarios, Roles y Seguridad Local
* **Objetivo:** Restringir acciones sensibles sin requerir conexión a servidores externos.
* **Requerimientos Funcionales:**
  * **RF-05.1:** Acceso rápido mediante **PIN numérico de 4 a 6 dígitos** o contraseña.
  * **RF-05.2:** Roles predefinidos:
    * *Cajero:* Vender, abrir/cerrar su turno, consultar precios.
    * *Supervisor:* Cancelar ventas/ítems, aplicar descuentos manuales, realizar retiros de caja.
    * *Administrador:* Gestión total de inventario, costos, reportes financieros, usuarios y respaldos.

### Módulo 6: Reportes y Respaldos
* **Objetivo:** Proveer visibilidad operativa y seguridad de los datos locales.
* **Requerimientos Funcionales:**
  * **RF-06.1:** Dashboard diario: Ventas totales, utilidad bruta estimada (Venta - Costo), ticket promedio, productos más vendidos y alertas de stock bajo.
  * **RF-06.2:** Respaldo y restauración en 1 clic del archivo `cajati.sqlite` hacia USB, carpeta local o descarga directa.

---

## 4. Modelo de Datos Inicial (Drizzle ORM + SQLite)

> **Regla de Oro Financiera:** Todos los montos monetarios se almacenan como **enteros en centavos** (`integer`, ej. `$15.50 MXN` = `1550`) para evitar errores de punto flotante de JavaScript.

```typescript
// src/infrastructure/database/schema.ts
import { sqliteTable, text, integer, real } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(), // UUID v4
  name: text('name').notNull(),
  pinHash: text('pin_hash').notNull(),
  role: text('role', { enum: ['ADMIN', 'SUPERVISOR', 'CASHIER'] }).notNull(),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});

export const categories = sqliteTable('categories', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  color: text('color').default('#3b82f6'),
});

export const products = sqliteTable('products', {
  id: text('id').primaryKey(),
  barcode: text('barcode').unique(),
  sku: text('sku'),
  name: text('name').notNull(),
  categoryId: text('category_id').references(() => categories.id),
  unit: text('unit', { enum: ['PIECE', 'KG', 'LITER', 'PACKAGE'] }).notNull().default('PIECE'),
  costCents: integer('cost_cents').notNull().default(0),
  priceCents: integer('price_cents').notNull(),
  wholesalePriceCents: integer('wholesale_price_cents'),
  wholesaleMinQty: real('wholesale_min_qty'),
  taxIvaRate: real('tax_iva_rate').notNull().default(0.16), // 0.16, 0.00, o -1 (Exento)
  taxIepsRate: real('tax_ieps_rate').notNull().default(0),
  satProductKey: text('sat_product_key').default('01010101'), // Preparado para CFDI 4.0
  satUnitKey: text('sat_unit_key').default('H87'),           // H87 = Pieza, KGM = Kilo
  stock: real('stock').notNull().default(0),
  minStock: real('min_stock').notNull().default(0),
  trackInventory: integer('track_inventory', { mode: 'boolean' }).notNull().default(true),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
  syncStatus: text('sync_status', { enum: ['LOCAL', 'PENDING', 'SYNCED'] }).default('LOCAL'),
});

export const customers = sqliteTable('customers', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  phone: text('phone'),
  rfc: text('rfc'),             // Preparado para CFDI 4.0
  fiscalRegime: text('fiscal_regime'),
  zipCode: text('zip_code'),
  creditLimitCents: integer('credit_limit_cents').notNull().default(0),
  currentDebtCents: integer('current_debt_cents').notNull().default(0),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});

export const cashShifts = sqliteTable('cash_shifts', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id),
  openedAt: integer('opened_at', { mode: 'timestamp' }).notNull(),
  closedAt: integer('closed_at', { mode: 'timestamp' }),
  openingCashCents: integer('opening_cash_cents').notNull(),
  expectedCashCents: integer('expected_cash_cents'),
  declaredCashCents: integer('declared_cash_cents'),
  status: text('status', { enum: ['OPEN', 'CLOSED'] }).notNull().default('OPEN'),
});

export const sales = sqliteTable('sales', {
  id: text('id').primaryKey(),
  folio: integer('folio').notNull(), // Consecutivo legible (ej. #000142)
  shiftId: text('shift_id').notNull().references(() => cashShifts.id),
  userId: text('user_id').notNull().references(() => users.id),
  customerId: text('customer_id').references(() => customers.id),
  subtotalCents: integer('subtotal_cents').notNull(),
  taxIvaCents: integer('tax_iva_cents').notNull(),
  taxIepsCents: integer('tax_ieps_cents').notNull(),
  discountCents: integer('discount_cents').notNull().default(0),
  totalCents: integer('total_cents').notNull(),
  status: text('status', { enum: ['COMPLETED', 'CANCELLED'] }).notNull().default('COMPLETED'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  syncStatus: text('sync_status', { enum: ['LOCAL', 'PENDING', 'SYNCED'] }).default('LOCAL'),
});

export const saleItems = sqliteTable('sale_items', {
  id: text('id').primaryKey(),
  saleId: text('sale_id').notNull().references(() => sales.id),
  productId: text('product_id').notNull().references(() => products.id),
  productNameSnapshot: text('product_name_snapshot').notNull(), // Inmutable ante cambios futuros
  quantity: real('quantity').notNull(),
  unitPriceCents: integer('unit_price_cents').notNull(),
  unitCostCents: integer('unit_cost_cents').notNull(),
  taxIvaCents: integer('tax_iva_cents').notNull(),
  taxIepsCents: integer('tax_ieps_cents').notNull(),
  totalCents: integer('total_cents').notNull(),
});

export const salePayments = sqliteTable('sale_payments', {
  id: text('id').primaryKey(),
  saleId: text('sale_id').notNull().references(() => sales.id),
  method: text('method', { enum: ['CASH', 'CARD', 'TRANSFER', 'VOUCHER', 'CREDIT'] }).notNull(),
  amountCents: integer('amount_cents').notNull(),
  reference: text('reference'),
});
```

---

## 5. Flujo de Trabajo Spec-Driven Development (SDD)

Cada nueva funcionalidad o extensión en **CajaTi POS** debe seguir estrictamente este ciclo antes de escribir código:

1. **Archivo de Especificación (`specs/NNN-nombre-feature.md`):**
   * **Contexto y Objetivo:** Qué problema resuelve en el punto de venta.
   * **Contratos de Entrada/Salida (Zod):** Definir exactamente los DTOs.
   * **Casos Borde (Edge Cases):** Ej. *¿Qué pasa si se intenta vender un producto sin stock? ¿Qué pasa si el pago mixto no cubre el total?*
   * **Criterios de Aceptación (Gherkin):** Escenarios `Dado / Cuando / Entonces`.
2. **Pruebas Unitarias del Dominio (`src/core/**/*.test.ts`):**
   * Implementar pruebas con **Vitest** sobre los Casos de Uso usando repositorios *in-memory* (sin levantar Tauri ni SQLite).
3. **Implementación del Adaptador de Infraestructura:**
   * Escribir la consulta en Drizzle ORM y la migración correspondiente.
4. **Implementación de la UI en React:**
   * Conectar la vista al Caso de Uso mediante hooks y validar responsividad (Desktop 1024px+ y Móvil/Tablet 360px+).

---

## 6. Hoja de Ruta de Escalabilidad (Ecosistema CajaTi POS)

El diseño actual permite que cualquier desarrollador o empresa adopte la edición gratuita (**CajaTi POS Community**) y **DevTiMx** o terceros puedan ofrecer módulos avanzados o despliegues a la medida sin rehacer la base:

| Fase | Arquitectura | Cambios Requeridos | Capacidades Desbloqueadas |
| :--- | :--- | :--- | :--- |
| **Fase 1: MVP Local (Actual)** | Monolito React + Tauri v2 + Drizzle (SQLite local) | Ninguno (Base del proyecto). | Operación 100% offline en Windows, Mac, Linux, Android e iOS. |
| **Fase 2: Web Offline / PWA** | React + Drizzle (`sqlite-wasm` + OPFS) | Activar adaptador Web en `client.ts`. | Uso directo desde navegadores modernos sin instalación. |
| **Fase 3: Multi-Caja / Nube** | Cliente-Servidor (Backend API + PostgreSQL / Turso) | Implementar `HttpProductRepository` y `SyncWorker` usando `syncStatus`. | Sincronización entre múltiples cajas, sucursales y dashboard web remoto. |
| **Fase 4: Extensiones México** | Plugins conectados al `EventBus` | Suscribir listeners a `onSaleCompleted`. | Timbrado **CFDI 4.0** (PACs), cobro con terminales (Clip/MercadoPago), recargas y pagos de servicios. |

---

## 7. Checklist de Inicio Rápido para el Repositorio (`devtimx/cajati-pos`)

- [ ] Inicializar proyecto con `npm create tauri-app@latest` (Template: React + TypeScript, identificador `mx.devti.cajatipos`).
- [ ] Configurar `@tauri-apps/plugin-sql` (con feature `sqlite`, archivo `cajati.sqlite`) para Desktop y Móvil.
- [ ] Configurar `drizzle-orm` y `drizzle-kit` con driver `sqlite-proxy`.
- [ ] Crear estructura de carpetas `core/`, `infrastructure/` y `ui/`.
- [ ] Implementar `specs/001-pos-checkout.md` y pruebas unitarias del cálculo de impuestos (IVA/IEPS).
- [ ] Configurar diseño responsivo con soporte de atajos de teclado (`F1` Cobrar, `F2` Buscar, `ESC` Cancelar) para velocidad en caja.
