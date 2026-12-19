# CajaTi POS

&lt;!-- Opcional: cuando agregues README.en.md, descomenta la siguiente línea --&gt;
&lt;!-- **Español** | [English](https://www.google.com/search?q=README.en.md) --&gt;




&lt;!-- Opcional: descomenta y ajusta el badge cuando confirmes tu licencia --&gt;
&lt;!--  --&gt;

Punto de venta (**POS**) de **código abierto**, **offline / local-first** y gratuito para abarrotes y comercio minorista en México. Opera sin depender de internet ni suscripciones: funciona en navegador (SQLite Wasm + OPFS), escritorio y Android (Tauri v2 + SQLite nativo).

&lt;!-- Recomendado: reemplaza por un GIF o captura limpia (15-30 s, sin barra de tareas ni metadatos EXIF) --&gt;
&lt;!--  --&gt;

## Características principales

- **Cobro (POS):** carrito con escaneo y búsqueda, pagos en efectivo, tarjeta, transferencia, vales, crédito y pago mixto; descuentos manuales por línea y globales del ticket con autorización de supervisor/administrador por PIN.
- **Cancelaciones y devoluciones:** cancelación total (incluidos turnos cerrados o ajenos desde el turno abierto propio) y devoluciones parciales con Kardex, reversión de deuda y reembolso proporcional por método.
- **Impuestos mexicanos:** IVA 16 %, tasa 0 %, exento e IEPS porcentual o por cuota fija, con importes en centavos enteros y precios con o sin impuestos incluidos.
- **Inventario:** catálogo, existencias, Kardex autoritativo, ajustes, productos a granel, reactivación e importación/exportación CSV.
- **Caja y turnos:** apertura con fondo, depósitos, retiros y gastos con autorización por PIN, cortes X/Z, conteo ciego, efectivo esperado conciliado y exportación CSV.
- **Clientes y fiado:** directorio fiscal (RFC/régimen/CP), límite de crédito, abonos, historial, reactivación y comprobante imprimible de abono (no fiscal).
- **Usuarios y seguridad:** roles `ADMIN`, `SUPERVISOR` y `CASHIER`; login con PIN o contraseña opcional (PBKDF2-SHA256), bloqueo tras intentos fallidos, cambio propio y auto-bloqueo por inactividad.
- **Reportes y configuración:** ventas netas de devoluciones, impuestos, utilidad estimada, métodos de pago, top 10 productos, stock bajo, exportación CSV y datos del negocio.
- **Respaldos cifrados:** sobre v3 AES-256-GCM (PBKDF2-HMAC-SHA256, 600 000 iteraciones) con llave envuelta por contraseña y código de recuperación, firma separada `.sig` v2 Ed25519 y recordatorio local configurable. Compatible con lectura de respaldos v2 (contraseña) y v1 (sin cifrar).

## Demo rápida (en memoria)

Puedes explorar la aplicación con datos precargados abriendo `http://127.0.0.1:5173/?demo=1` tras iniciar el servidor local. En modo demo los datos se reinician al recargar la página.

| Usuario | Rol | PIN | Uso principal |
| --- | --- | --- | --- |
| Ana López | Cajero (`CASHIER`) | `1234` | Venta, turno abierto y abonos |
| Diego Ramírez | Administrador (`ADMIN`) | `2468` | Acceso total, ajustes, usuarios y respaldos |
| Sofía Torres | Supervisor (`SUPERVISOR`) | `9999` | Autorizaciones, reportes y clientes |

## Inicio rápido

**Requisitos:** Node.js 20+ y npm. Para compilar la app nativa también se requiere Rust/Cargo y los requisitos de Tauri v2 para tu sistema operativo.

```bash
npm install
npm run dev       # http://127.0.0.1:5173 — app web persistente (demo: /?demo=1)
npm test          # suite de pruebas Vitest
npm run build     # verificación de tipos + build de producción
npm run test:e2e  # smoke E2E web OPFS (requiere Chrome/Chromium/Edge)
npm run tauri dev # app de escritorio Tauri (requiere Rust/Cargo)
```

- La primera vez que se abre una instalación persistente sin usuarios, el asistente solicita crear el primer administrador local.
- Para compilar ejecutables nativos: `npm run tauri -- build --debug --no-bundle` (debug) o `npm run tauri -- build` (instaladores MSI/NSIS en Windows).
- **Nota para despliegue web:** para habilitar SQLite Wasm con OPFS (`SharedArrayBuffer`), el servidor debe enviar cabeceras `Cross-Origin-Opener-Policy: same-origin` y `Cross-Origin-Embedder-Policy: require-corp`.

## Stack

React 19 · TypeScript estricto · Tailwind CSS v4 · Zustand · Zod · Drizzle ORM · SQLite (Wasm + OPFS / nativo) · Tauri v2 · WebCrypto · Vite · Vitest · Playwright.

## Estado y alcance

- **MVP v0.2 cerrado:** módulos 1 a 6 funcionales y especificaciones `001`–`006` aprobadas.
- **Validaciones locales:** pruebas unitarias e integración (`Vitest` y `cargo test --lib`), build web, smoke E2E sobre OPFS y smoke de escritorio en Tauri. El detalle de pruebas, plataformas y hoja de ruta está en [README.dev.md](https://www.google.com/search?q=README.dev.md).
- **Sin firma de código ni certificaciones:** los binarios generados localmente no incluyen firma de código ni certificaciones fiscales/legales; gestionar firmas y cumplimiento para distribución corresponde a quien empaquete o publique el proyecto.

## Documentación

- [README.dev.md](https://www.google.com/search?q=README.dev.md) — arquitectura, decisiones técnicas, pruebas, limitaciones y fases futuras.
- [specs/](https://www.google.com/search?q=specs%2F) — especificaciones de aceptación `001`–`006`.
- [cajati-pos-sdd-spec.md](https://www.google.com/search?q=cajati-pos-sdd-spec.md) — especificación técnica y de producto.
- [AGENTS.md](https://www.google.com/search?q=AGENTS.md) — estándares de ingeniería para agentes.

## Contribuir

Los reportes de errores, mejoras y Pull Requests son bienvenidos. Antes de enviar cambios, ejecuta `npm test` y `npm run build` y revisa las convenciones en [README.dev.md](https://www.google.com/search?q=README.dev.md).

## Licencia

Consulta el archivo `LICENSE` en la raíz del repositorio para conocer los términos de uso y distribución.
