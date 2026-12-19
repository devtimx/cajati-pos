# CajaTi POS

![Versión](https://img.shields.io/badge/versi%C3%B3n-0.1.0-blue)
![Plataformas](https://img.shields.io/badge/plataformas-Web%20%7C%20Desktop%20%7C%20Android-2ea44f)
![Local-first](https://img.shields.io/badge/offline-local--first-orange)
![Licencia MIT](https://img.shields.io/badge/licencia-MIT-3da639)

![Demo de CajaTi POS](docs/assets/demo.gif)

<!-- Versión en inglés: cuando exista README.en.md, descomenta el enlace. -->
<!-- **Español** | [English](README.en.md) -->

Punto de venta (**POS**) de código abierto (open source), gratuito y **offline / local-first** para abarrotes y comercio minorista en México. Opera sin internet ni suscripciones: funciona en navegador (SQLite Wasm + OPFS), escritorio y Android (Tauri v2 + SQLite nativo).

## Características principales

- **Cobro (POS):** carrito con escaneo y búsqueda, pagos en efectivo, tarjeta, transferencia, vales, crédito y pago mixto; descuentos manuales por línea y globales del ticket con autorización de supervisor/administrador por PIN.
- **Cancelaciones y devoluciones:** cancelación total y devoluciones parciales con Kardex, reversión de deuda y reembolso proporcional por método.
- **Impuestos mexicanos:** IVA 16 %, tasa 0 %, exento e IEPS porcentual o por cuota fija, con importes en centavos enteros y precios con o sin impuestos incluidos.
- **Inventario:** catálogo, existencias, Kardex autoritativo, ajustes, productos a granel, reactivación e importación/exportación CSV.
- **Caja y turnos:** apertura con fondo, depósitos, retiros y gastos con autorización por PIN, cortes X/Z, conteo ciego, efectivo esperado conciliado y exportación CSV.
- **Clientes y fiado:** directorio fiscal, límite de crédito, abonos, historial, reactivación y comprobante imprimible de abono (no fiscal).
- **Usuarios y seguridad:** roles `ADMIN`, `SUPERVISOR` y `CASHIER`; login con PIN o contraseña opcional, bloqueo tras intentos fallidos, cambio propio y auto-bloqueo por inactividad.
- **Reportes y configuración:** ventas netas de devoluciones, impuestos, utilidad estimada, métodos de pago, productos destacados, stock bajo, exportación CSV y datos del negocio.
- **Respaldos cifrados:** sobre v3 AES-256-GCM (PBKDF2-HMAC-SHA256, 600 000 iteraciones) con llave envuelta por contraseña y código de recuperación, firma separada `.sig` v2 Ed25519 y recordatorio local configurable. Lee respaldos v2 con contraseña y v1 sin cifrar.

## Demo rápida (en memoria)

Explora la aplicación con datos precargados en `http://127.0.0.1:5173/?demo=1` después de iniciar el servidor local. En modo demo los datos se reinician al recargar; los usuarios y PIN son ficticios.

| Usuario | Rol | PIN | Uso principal |
| --- | --- | --- | --- |
| Ana López | Cajero (`CASHIER`) | `1234` | Venta, turno abierto y abonos |
| Diego Ramírez | Administrador (`ADMIN`) | `2468` | Acceso total, ajustes, usuarios y respaldos |
| Sofía Torres | Supervisor (`SUPERVISOR`) | `9999` | Autorizaciones, reportes y clientes |

## Inicio rápido

**Requisitos:** Node.js 20+ y npm. Para la app nativa también se requiere Rust/Cargo y los requisitos de Tauri v2 de tu sistema operativo.

```bash
npm install
npm run dev       # http://127.0.0.1:5173 (demo: /?demo=1)
npm test          # pruebas Vitest
npm run build     # verificación de tipos + build de producción
npm run test:e2e  # smoke E2E web OPFS (requiere Chrome/Chromium/Edge)
npm run tauri dev # app de escritorio Tauri (requiere Rust/Cargo)
```

- La primera vez que se abre una instalación persistente sin usuarios, el asistente solicita crear el primer administrador local.
- Para binarios nativos: `npm run tauri -- build --debug --no-bundle` (debug) o `npm run tauri -- build` (instaladores MSI/NSIS en Windows).
- **Despliegue web con OPFS:** el servidor debe enviar las cabeceras `Cross-Origin-Opener-Policy: same-origin` y `Cross-Origin-Embedder-Policy: require-corp` para habilitar `SharedArrayBuffer`.

## Stack

React 19 · TypeScript estricto · Tailwind CSS v4 · Zustand · Zod · Drizzle ORM · SQLite (Wasm + OPFS / nativo) · Tauri v2 · WebCrypto · Vite · Vitest · Playwright (smoke E2E).

## Estado y alcance

- **MVP v0.2:** módulos de cobro, caja y turnos, inventario, clientes, usuarios/seguridad y reportes/configuración implementados; especificaciones `001`–`006` cerradas.
- **Versión de paquete `0.1.0`:** los manifiestos (`package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`) usan `0.1.0`, correspondiente al hito de producto MVP v0.2.
- **Sin firma de código ni certificaciones:** los binarios generados localmente no incluyen firma de código ni certificaciones; firmar y cumplir los requisitos de distribución corresponde a quien empaquete o publique el proyecto.

## Documentación

- [`README.dev.md`](README.dev.md) — documentación técnica detallada: arquitectura, decisiones, pruebas y limitaciones.
- [`specs/`](specs/) — especificaciones de aceptación `001`–`006`.
- [`cajati-pos-sdd-spec.md`](cajati-pos-sdd-spec.md) — especificación técnica y de producto (SDD).
- [`AGENTS.md`](AGENTS.md) — estándares de ingeniería para agentes.

## Contribuir

Los reportes de errores, mejoras y Pull Requests son bienvenidos. Antes de enviar cambios, ejecuta `npm test` y `npm run build`, y revisa las convenciones en [`README.dev.md`](README.dev.md) y [`AGENTS.md`](AGENTS.md). No incluyas secretos, datos personales ni capturas con información sensible.

## Licencia

Proyecto de código abierto distribuido bajo la licencia **MIT**. Consulta [`LICENSE`](LICENSE) para los términos completos.
