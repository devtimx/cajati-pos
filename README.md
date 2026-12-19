# CajaTi POS

Punto de venta **local-first** para comercio minorista en México, hecho por **DevTiMx**.
Funciona en navegador (SQLite Wasm + OPFS), en escritorio/móvil con Tauri v2 y SQLite nativo, y
conserva una demo en memoria con `?demo=1`.

## Qué incluye

- **Cobro (POS):** carrito, búsqueda/escaneo, pagos en efectivo, tarjeta, transferencia, vales,
  crédito y pago mixto; descuentos manuales por línea y globales del ticket con autorización de
  supervisor/administrador por PIN; cancelación total y devoluciones parciales con Kardex,
  reversión de deuda y reembolsos por método.
- **Impuestos mexicanos:** IVA 16 %, tasa 0 %, exento e IEPS porcentual o por cuota fija, con
  importes en centavos enteros y precios con/sin impuestos incluidos.
- **Inventario:** catálogo, existencias, Kardex autoritativo, ajustes, productos a granel,
  reactivación e importación/exportación CSV.
- **Caja y turnos:** apertura con fondo, depósitos, retiros y gastos con PIN, cortes X/Z, conteo
  ciego, efectivo esperado conciliado y exportación CSV.
- **Clientes:** fiado/crédito con límite y saldo, abonos, historial, reactivación y comprobante
  imprimible de abono (no fiscal).
- **Usuarios y seguridad:** roles `ADMIN`/`SUPERVISOR`/`CASHIER`, login con PIN o contraseña
  opcional, bloqueo tras intentos fallidos, cambio propio, auto-bloqueo por inactividad y
  autorización por PIN dentro de los casos de uso.
- **Reportes y configuración:** ventas netas de devoluciones, impuestos, utilidad, métodos de pago,
  productos destacados, stock bajo, exportación CSV y datos del negocio.
- **Respaldos:** cifrado v3 AES-256-GCM (PBKDF2-HMAC-SHA256 600 000 iteraciones) con llave envuelta
  por contraseña y código de recuperación, firma separada `.sig` v2 Ed25519, restauración con
  validación de integridad/esquema/administrador activo y recordatorio local. Lee respaldos legacy
  v2 con contraseña y v1 sin cifrar.
- **Arquitectura:** hexagonal/local-first con dominio agnóstico en `src/core`, puertos/adaptadores,
  Drizzle ORM, transacciones atómicas e idempotencia en el cobro.

## Stack

React 19 · TypeScript estricto · Tauri v2 · Drizzle ORM · SQLite (Wasm + OPFS / nativo) · Zod ·
Tailwind CSS v4 · Zustand · Vitest · Playwright (smoke E2E) · WebCrypto.

## Inicio rápido

Requisitos: Node.js 20+ y npm. Para la app nativa, Rust/Cargo y los requisitos de Tauri v2 de tu
sistema operativo.

```bash
npm install
npm run dev       # http://127.0.0.1:5173 — app web persistente; demo: /?demo=1
npm test          # pruebas Vitest (214 pruebas / 23 archivos)
npm run build     # typecheck + build de producción
npm run test:e2e  # smoke E2E web OPFS (requiere Chrome/Chromium/Edge)
npm run tauri dev # app de escritorio Tauri (requiere Rust/Cargo)
```

La app nativa también se compila en modo debug con
`npm run tauri -- build --debug --no-bundle` y los instaladores MSI/NSIS con
`npm run tauri -- build`. La primera vez que se abre una instalación sin usuarios pide crear el
primer administrador local.

## Estado del proyecto

- **MVP v0.2 cerrado:** módulos 1 a 6 implementados y specs `001`–`006` cerradas y aprobadas.
- **Validaciones locales en verde:** 214 pruebas Vitest / 23 archivos, 14 pruebas Rust
  (`cargo test --lib`), `npx tsc --noEmit`, `npm run build`, smoke E2E web OPFS, smoke Tauri de
  escritorio y revalidación nativa de escritorio del respaldo v3/Ed25519 (73 aserciones,
  2026-12-19).
- **Alcance Android:** hay soporte Android y la APK universal debug v3/Ed25519 se compiló
  correctamente el 2026-12-19 (4 ABIs). El guardado/lectura nativo SAF se validó manualmente el
  2026-12-17 sobre el build v2/HMAC previo; repetir esa validación con el build v3/Ed25519 es una
  verificación manual opcional no automatizada (la APK v3/Ed25519 no se instaló en emulador).
- **CI opcional:** el workflow [`.github/workflows/ci.yml`](.github/workflows/ci.yml) se conserva
  como referencia, pero es opcional y no bloqueante; su ejecución en GitHub Actions se da por
  cerrada.
- **Firmas y certificaciones:** el proyecto se publica sin firma de código ni certificaciones
  incluidas. Obtener certificados/claves propias, firmar artefactos, cumplir requisitos de
  plataformas/tiendas y cualquier certificación aplicable es responsabilidad exclusiva de quien use,
  empaquete o distribuya el proyecto. La firma `.sig` Ed25519 de los respaldos es una función
  interna de integridad/autenticación de respaldos, no una firma de código.
- **Fases futuras (pendiente de decisión, no deuda activa):** CFDI 4.0 y notas de crédito fiscales,
  sincronización remota/multisucursal, impresión ESC/POS nativa, terminales de pago, impuestos
  configurables desde la UI, tickets pausados, arqueo por denominaciones, exportación PDF/Excel y
  automatización de SAF Android, entre otras. No hay trabajo comprometido ni fechas; su alcance se
  definirá en una decisión futura.

## Documentación

- [`README.dev.md`](README.dev.md) — documentación técnica detallada (arquitectura, decisiones,
  pruebas y limitaciones).
- [`specs/`](specs/) — especificaciones de aceptación `001`–`006`.
- [`cajati-pos-sdd-spec.md`](cajati-pos-sdd-spec.md) — especificación SDD del producto.
- [`AGENTS.md`](AGENTS.md) — estándares de ingeniería para agentes.
