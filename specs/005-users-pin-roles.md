# 005 — Usuarios, roles, acceso por PIN y autorización

- **Estado:** Implementado (MVP v0.2), pendiente de aprobación formal.
- **Revisión:** 2026-12-15 — nota de atomicidad SQLite actualizada a la sesión transaccional nativa (autorizada por el propietario del proyecto).
- **Revisión:** 2026-12-16 — nota de estado: persistencia SQLite Wasm/OPFS en navegador, SQLite nativo en Tauri, primer administrador y respaldo no disponible en modos persistentes; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de verificación: puente Rust compilado y probado (14 pruebas), ejecutable y migración 1 verificados; respaldo/restauración nativa Tauri implementados con validación de integridad, esquema y administrador activo; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de cierre de riesgos: sesión de UI sanitizada (`SessionUser` sin `pinHash`) y refrescada tras restaurar respaldo; `ListCustomerPayments` exige actor activo y `CompleteSale` rechaza crédito a cliente inactivo; respaldo SQLite verificado también en web OPFS y demo validado con Zod completo; suite 148 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de smoke real: verificado en navegador Chromium con SQLite Wasm y OPFS que la sesión sanitizada se mantiene tras recargar y que, tras restaurar respaldo, se relee el actor y se recalcula el turno activo; suite 148 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de revisión autorizada: descuentos manuales por línea expuestos en la UI de cobro (`CartPanel` captura y limita el descuento; `PaymentModal` exige supervisor/administrador activo y PIN 4–6 dígitos); respaldo cifrado v2 (AES-256-GCM + PBKDF2-HMAC-SHA256) con lectura legacy v1; smoke E2E web OPFS automatizado (`npm run test:e2e`); suite 158 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-17 — nota de validación: alta de supervisor, venta con descuento autorizado por PIN (incluido rechazo de PIN incorrecto) y sesión restaurada validadas en la app Tauri de escritorio vía WebView2 CDP; guardado/lectura nativo SAF de respaldo, `.sig` y CSV validado en emulador Android API 37 (manual, no CI); suite 180 pruebas/21 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-17 — nota de revisión autorizada: descuentos manuales y globales del ticket (atajos 5/10/15/20 % o importe) con autorización `ADMIN`/`SUPERVISOR` por PIN en `CompleteSale`, y cancelación total `CancelSale` con motivo y PIN de supervisor/administrador; instaladores MSI/NSIS, smoke Tauri y CI; suite 180 pruebas/21 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Módulo:** `users` / seguridad transversal (Usuarios, Roles y Seguridad Local).
- **Fuente:** `cajati-pos-sdd-spec.md` §3, Módulo 5 (RF-05.1, RF-05.2) y §7 (seguridad local).
- **Depende de:** todos los módulos; provee identidad, roles, hash de PIN y autorización de
  acciones sensibles.
- **Implementación:**
  - Dominio: `src/core/domain/entities.ts`, `src/core/domain/pin.ts`,
    `src/core/domain/authorization.ts`, `src/core/domain/errors.ts`.
  - Validadores: `src/core/validators/users.ts`, `src/core/validators/checkout.ts`,
    `src/core/validators/shifts.ts`.
  - Casos de uso: `src/core/use-cases/users/*` (`authenticate-user.ts`,
    `list-login-users.ts`, `create-user.ts`, `update-user.ts`, `reset-user-pin.ts`) y
    `src/core/use-cases/security/authorize-supervisor.ts`.
  - Puertos y adaptadores: `src/core/ports/security.ts`,
    `src/infrastructure/security/webcrypto-pin-hasher.ts`,
    `src/infrastructure/repositories/in-memory/*`, `src/infrastructure/repositories/drizzle/*`.
  - UI: `src/ui/modules/auth/LoginScreen.tsx`, `src/ui/modules/users/UsersPage.tsx`,
    `src/ui/modules/shifts/CashMovementModal.tsx`, `src/ui/components/Sidebar.tsx`,
    `src/ui/App.tsx`, `src/ui/store/session-store.ts`, `src/ui/composition-root.ts`.

---

## 1. Objetivo

Restringir el acceso y las operaciones sensibles del punto de venta sin depender de servidores
externos: cada usuario se identifica con un PIN numérico, las acciones se autorizan por rol dentro
de los casos de uso y los intentos fallidos se limitan mediante bloqueo temporal y auditoría.

## 2. Alcance

### Incluido

- Directorio local de usuarios activos para la pantalla de inicio de sesión, sin exponer hashes.
- Autenticación con PIN numérico de 4 a 6 dígitos y contraseña no implementada (ver fuera de
  alcance).
- Bloqueo temporal tras 5 intentos fallidos consecutivos durante 5 minutos; los contadores y el
  bloqueo se persisten en la misma transacción del intento.
- Roles predefinidos `ADMIN`, `SUPERVISOR` y `CASHIER`; autorización por caso de uso con
  `assertRole`, que valida existencia, estado activo y rol del actor.
- Gestión de usuarios por administrador: alta con nombre único (sin distinguir mayúsculas), rol y
  PIN inicial; edición de nombre, rol y estado activo; desactivación/reactivación; restablecimiento
  de PIN.
- Invariantes: no autodesactivarse, no dejar el sistema sin al menos un administrador activo y no
  duplicar nombres al crear o renombrar.
- Hash de PIN con PBKDF2-SHA256 vía WebCrypto: 120 000 iteraciones, sal aleatoria de 16 bytes y
  clave derivada de 256 bits; verificación en tiempo constante.
- Autorización de supervisor/administrador con PIN para acciones sensibles:
  - Retiros (`WITHDRAWAL`) y gastos (`EXPENSE`) en `RegisterCashMovement`.
  - Descuentos manuales por línea y descuento global del ticket (atajos 5/10/15/20 % o importe)
    en `CompleteSale`, expuestos en `CartPanel`/`PaymentModal` con selector de autorizador activo
    y PIN de 4–6 dígitos (actualización 2026-12-17).
  - Cancelación total de ventas del turno abierto propio (`CancelSale`) con motivo y PIN de
    supervisor/administrador (actualización 2026-12-17).
- Auditoría de accesos, autorizaciones y gestión de usuarios:
  `USER_LOGIN`, `USER_LOGIN_FAILED`, `AUTHORIZATION_GRANTED`, `AUTHORIZATION_FAILED`,
  `USER_CREATE`, `USER_UPDATE`, `USER_PIN_RESET`, `SALE_DISCOUNT_AUTHORIZED` en ventas con
  descuento manual o global y `SALE_CANCELLED` en cancelaciones totales.
- Pantalla de inicio con selección de usuario activo y teclado numérico; cierre de sesión con
  limpieza de carrito, resumen de turno y navegación; página **Usuarios** solo para `ADMIN` y
  modal de autorización con selección de supervisor/administrador y PIN en movimientos de caja.

### Fuera de alcance

- Inicio de sesión con contraseña: existe la columna `password_hash` en el esquema, pero no hay
  caso de uso, formulario ni flujo de contraseña (RF-05.1 menciona PIN **o** contraseña; se
  entrega únicamente PIN).
- Autocambio de PIN por el usuario, cambio obligatorio en primer acceso, historial de PIN o
  política de complejidad más allá de 4–6 dígitos (se permiten PIN predecibles como `1234`).
- Bloqueo por inactividad, cierre automático de sesión, sesiones concurrentes controladas o
  revocación en tiempo real de la UI.
- Devoluciones parciales por ítem, cancelación de ventas de turnos cerrados o ajenos y edición de
  ventas canceladas. La cancelación total (`CancelSale`) solo aplica a ventas `COMPLETED` del turno
  abierto propio, con motivo y PIN de supervisor/administrador (actualización 2026-12-17).
- Descuentos configurables por porcentaje libre, promociones automáticas o reglas por cliente: el
  descuento manual por línea y el descuento global del ticket (atajos 5/10/15/20 % o importe) ya
  están expuestos con autorización de supervisor/administrador (actualización 2026-12-17).
- Autenticación remota, tokens de refresco, OAuth, LDAP, recuperación de PIN por correo o
  autoservicio de alta inicial (los usuarios demo vienen en el seed).
- Impresión o exportación de la matriz de permisos; bitácora de auditoría visible en UI.

---

## 3. Actores

| Actor | Permisos |
| --- | --- |
| Administrador (`ADMIN`) | Todo lo anterior: gestiona usuarios y PIN, autoriza acciones sensibles, accede a reportes, configuración, respaldos, escritura de inventario y clientes. |
| Supervisor (`SUPERVISOR`) | Autoriza acciones sensibles con su PIN; accede a reportes, gestiona clientes y consulta inventario; no administra usuarios, configuración, respaldos ni escritura de inventario. |
| Cajero (`CASHIER`) | Inicia sesión con PIN, vende y opera su propio turno; consulta catálogo, clientes e historial; registra abonos. No autoriza acciones sensibles ni accede a reportes/configuración/usuarios. |
| Sistema | Valida roles y estado activo en cada caso de uso, hashea/verifica PIN, cuenta intentos, bloquea cuentas y registra auditoría sin guardar PIN en claro. |

Ocultar botones o secciones en la UI es solo ergonomía: la autorización efectiva ocurre en los
casos de uso mediante `assertRole` y las validaciones de `AuthorizeSupervisor`.

---

## 4. Contratos

### 4.1 Entidades y resultados

```ts
export type UserRole = 'ADMIN' | 'SUPERVISOR' | 'CASHIER';

export interface User {
  id: string;
  name: string;
  role: UserRole;
  active: boolean;
  pinHash: string;            // pbkdf2-sha256$<iteraciones>$<salHex>$<hashHex>
  failedPinAttempts: number;  // intentos fallidos consecutivos (0..5)
  lockedUntil: Date | null;   // fin del bloqueo temporal, si existe
}

export interface LoginUserSummary {
  id: string;
  name: string;
  role: UserRole;
}

export interface AuthorizationResult {
  user: User;        // supervisor/administrador que autorizó
  authorizedAt: Date;
}

export interface PinHasher {
  hash(pin: string): Promise<string>;
  verify(pin: string, storedHash: string): Promise<boolean>;
}
```

`ListLoginUsers` filtra usuarios `active` y devuelve únicamente `{ id, name, role }`, ordenados por
nombre con `localeCompare(..., 'es-MX')`, nunca `pinHash` ni contadores de bloqueo.

### 4.2 Entradas (Zod)

```ts
const idSchema = z.string().trim().min(1).max(64);
const pinSchema = z
  .string()
  .trim()
  .regex(/^\d{4,6}$/, 'El PIN debe tener entre 4 y 6 dígitos numéricos.');

const authenticateSchema = z.object({
  userId: idSchema,
  pin: pinSchema,
});

const createUserSchema = z.object({
  actorUserId: idSchema,
  name: z.string().trim().min(1).max(80),
  role: z.enum(['ADMIN', 'SUPERVISOR', 'CASHIER']),
  pin: pinSchema,
});

const updateUserSchema = z.object({
  actorUserId: idSchema,
  userId: idSchema,
  name: z.string().trim().min(1).max(80),
  role: z.enum(['ADMIN', 'SUPERVISOR', 'CASHIER']),
  active: z.boolean(),
});

const resetPinSchema = z.object({
  actorUserId: idSchema,
  userId: idSchema,
  pin: pinSchema,
});

const authorizeSupervisorSchema = z.object({
  authorizerUserId: idSchema,
  pin: pinSchema,
});
```

Los casos de uso de alta y restablecimiento de PIN además invocan `assertValidPinFormat(pin)`
antes de hashear; un PIN con formato inválido produce `INVALID_PIN_FORMAT` sin escribir en la
base.

### 4.3 Contrato de hash de PIN

- Implementación: `WebCryptoPinHasher` (`crypto.subtle`), disponible en navegadores, Node y el
  WebView de Tauri.
- `hash(pin)` genera sal aleatoria de 16 bytes (`crypto.getRandomValues`), deriva 256 bits con
  PBKDF2-SHA256 y `iterations` (por defecto `120_000`) y devuelve
  `pbkdf2-sha256$<iterations>$<saltHex>$<hashHex>`.
- `verify(pin, storedHash)` exige formato de 4 partes con algoritmo `pbkdf2-sha256`, iteraciones
  enteras seguras `>= 10_000`, sal y hash hexadecimales; deriva con la sal e iteraciones
  almacenadas y compara con `timingSafeEqual` (XOR acumulado de longitud constante). Cualquier
  formato inválido devuelve `false` sin lanzar.
- El PIN en claro nunca se almacena, audita ni registra en consola; el hash tampoco se incluye en
  los detalles de auditoría.

---

## 5. Reglas de seguridad y negocio

### 5.1 Inicio de sesión y bloqueo

1. Validar con Zod (`pinSchema`); un formato inválido lanza `ZodError` antes de consultar la base
   y no audita.
2. Buscar usuario: si no existe `USER_NOT_FOUND`; si `active === false` `USER_INACTIVE`.
3. Si `lockedUntil > now` (`isLocked`), rechazar con `USER_LOCKED` y `remainingSeconds`; ni
   siquiera el PIN correcto se acepta mientras el bloqueo esté vigente.
4. Verificar PIN:
   - **Incorrecto:** `failedPinAttempts = user.failedPinAttempts + 1`. Al llegar a
     `MAX_FAILED_PIN_ATTEMPTS = 5`, se fija `lockedUntil = now + 5 minutos`
     (`PIN_LOCK_MINUTES = 5`) y se reinicia `failedPinAttempts = 0`; la operación devuelve
     `USER_LOCKED`. Con menos de 5 intentos devuelve `INVALID_PIN`. Se audita
     `USER_LOGIN_FAILED` con `failedPinAttempts` y `lockedUntil`. El intento fallido se confirma en
     su propia unidad de trabajo, por lo que persiste aunque el llamador rechace el inicio de
     sesión.
   - **Correcto:** si había intentos o bloqueo, se actualizan a `failedPinAttempts = 0` y
     `lockedUntil = null`; se audita `USER_LOGIN` con el rol (sin PIN) y se devuelve el usuario.
5. El bloqueo expira por tiempo transcurrido (`lockedUntil <= now`); el siguiente intento vuelve
   a contar desde cero si el PIN es correcto.

### 5.2 Matriz de autorización por caso de uso

| Operación | Roles permitidos | Validación adicional |
| --- | --- | --- |
| `ListLoginUsers` | Previa a sesión (directorio local) | Solo usuarios activos; salida sanitizada |
| `AuthenticateUser` | Cualquier usuario activo | PIN + bloqueo temporal |
| `CreateUser` / `UpdateUser` / `ResetUserPin` | `ADMIN` | Invariantes de unicidad, autodesactivación y último admin |
| `AuthorizeSupervisor` | `ADMIN`, `SUPERVISOR` | PIN + bloqueo temporal del autorizador |
| `CompleteSale` | Cualquier rol activo | Turno `OPEN` propio del `userId`; autorización de supervisor si hay descuento manual o global |
| `CancelSale` | Cualquier rol activo | Turno `OPEN` propio; venta `COMPLETED` del mismo turno y motivo; autorización de supervisor/administrador por PIN |
| `ListShiftSales` | Cualquier rol activo | Propiedad del turno (abierto o cerrado) |
| `OpenShift`, `CloseShift`, `GetShiftSummary` | Cualquier rol activo | Propiedad del turno |
| `RegisterCashMovement` | Cualquier rol activo | Turno `OPEN` propio; `WITHDRAWAL`/`EXPENSE` exigen autorización de supervisor/administrador; `DEPOSIT` no |
| Escritura de productos/Kardex/CSV | `ADMIN` | Ver `specs/003-inventory.md` |
| Escritura de clientes | `ADMIN`, `SUPERVISOR` | Ver `specs/004-customers-credit.md` |
| `RegisterCustomerPayment` | Cualquier usuario activo | Efectivo exige turno `OPEN` propio |
| `ListCustomerPayments` | Cualquier rol activo (`ALL_ROLES`) | Exige `actorUserId`; usuario activo según `specs/004-customers-credit.md` |
| `GetSalesReport` | `ADMIN`, `SUPERVISOR` | Ver `specs/006-reports-settings-backup.md` |
| Configuración, respaldos | `ADMIN` | Ver `specs/006-reports-settings-backup.md` |

`assertRole(actor, allowedRoles, { action, actorUserId })`:
- `actor === null` → `USER_NOT_FOUND`.
- `actor.active === false` → `USER_INACTIVE`.
- Rol no incluido → `PERMISSION_DENIED`.

Cada caso de uso vuelve a leer al actor desde el repositorio dentro de su unidad de trabajo; la
sesión de UI no es fuente de verdad de permisos.

### 5.3 Gestión de usuarios (solo `ADMIN`)

- **Alta (`CreateUser`)**: valida rol `ADMIN`, PIN y nombre; rechaza nombre duplicado sin
  distinguir mayúsculas/espacios (`findByName` normaliza `trim` + `toLocaleLowerCase('es-MX')`)
  con `USER_ALREADY_EXISTS`; guarda `active = true`, `failedPinAttempts = 0`,
  `lockedUntil = null`, hash PBKDF2 del PIN y audita `USER_CREATE` con nombre y rol.
- **Edición (`UpdateUser`)**:
  - Actor `ADMIN`; objetivo existente (`USER_NOT_FOUND`).
  - Si el objetivo es el propio actor y se intenta `active = false` → `SELF_DEACTIVATION`.
  - Si el objetivo es un administrador activo que pierde la condición de administrador activo
    (cambio de rol o desactivación) y no queda otro administrador activo distinto →
    `LAST_ADMIN_REQUIRED`.
  - Si el nombre cambia, se verifica unicidad contra otros usuarios (`USER_ALREADY_EXISTS`).
  - Al desactivar, se limpian `lockedUntil = null` y `failedPinAttempts = 0`; reactivar
    (`active = true`) vuelve a habilitar el acceso con el PIN existente.
  - Audita `USER_UPDATE` con nombre, rol y estado.
- **Restablecer PIN (`ResetUserPin`)**: actor `ADMIN`; objetivo existente; valida formato; hashea
  el nuevo PIN; guarda `pinHash`, limpia `failedPinAttempts` y `lockedUntil`; audita
  `USER_PIN_RESET` sin detalles. El PIN anterior deja de funcionar de inmediato. Puede aplicarse
  también a usuarios inactivos.
- La desactivación de un usuario invalida su acceso en el siguiente caso de uso que lo consulte
  como actor o autorizador (`USER_INACTIVE`), sin revertir ni cerrar automáticamente el turno de
  otros cajeros.

### 5.4 Autorización de supervisor (`AuthorizeSupervisor`)

1. Valida con Zod.
2. Busca al autorizador (`USER_NOT_FOUND`) y exige rol `ADMIN` o `SUPERVISOR` activo
   (`USER_INACTIVE` / `PERMISSION_DENIED`). Un cajero con PIN correcto se rechaza con
   `PERMISSION_DENIED` sin verificar el PIN ni consumir intentos.
3. Aplica el mismo bloqueo de 5 intentos/5 minutos y verifica el PIN:
   - Fallo: incrementa intentos, bloquea al quinto, audita `AUTHORIZATION_FAILED` con
     `failedPinAttempts` y `lockedUntil`, `userId = null`, `authorizerUserId = autorizador`,
     entidad `USER`/`entityId = autorizador`; el intento persiste en su propia transacción.
   - Éxito: limpia intentos/bloqueo, audita `AUTHORIZATION_GRANTED` con rol y devuelve
     `{ user, authorizedAt }`.
4. **Usos actuales:**
   - `RegisterCashMovement`: si `type` es `WITHDRAWAL` o `EXPENSE`, exige `authorizerUserId` y
     `authorizerPin` (`PERMISSION_DENIED` si faltan) y llama a `AuthorizeSupervisor` **antes** de
     la transacción del movimiento; el movimiento audita `authorizerUserId`. `DEPOSIT` no requiere
     autorización. Los gastos siguen exigiendo `notes` (`CASH_MOVEMENT_NOTES_REQUIRED`).
   - `CompleteSale`: si alguna línea tiene `discountCents > 0` o `globalDiscountCents > 0`, exige
     `authorizerUserId` y `authorizerPin` y autoriza antes de la transacción de venta; al confirmar
     la venta audita `SALE_DISCOUNT_AUTHORIZED` con `userId = cajero`,
     `authorizerUserId = autorizador`, `discountCents`, `manualDiscountCents` y
     `globalDiscountCents`; si la venta falla después, el descuento no se registra pero los
     intentos fallidos de PIN ya persistieron. En la UI, `CartPanel` captura el descuento por línea
     y los atajos/importe de descuento global, y `PaymentModal` exige seleccionar un autorizador
     activo e ingresar su PIN antes de habilitar el cobro; el caso de uso revalida y audita.
   - `CancelSale`: exige motivo (3–300 caracteres) y `authorizerUserId`/`authorizerPin`; llama a
     `AuthorizeSupervisor` antes de la transacción de cancelación para que los intentos fallidos
     persistan; al cancelar audita `SALE_CANCELLED` con `authorizerUserId` y el detalle de
     stock/deuda/efectivo. En la UI, **Turnos → Ventas del turno** solicita el motivo y la
     autorización por PIN.

### 5.5 Reglas de UI

- `App` muestra `LoginScreen` mientras no haya usuario en `useSessionStore`; al autenticar guarda el
  usuario y navega a **Caja**; luego hidrata `activeShift` con `shifts.findOpenByUserId(user.id)`.
- **Cerrar sesión** limpia `user` y `activeShift` (`signOut`), vacía el carrito
  (`usePosStore.clearCart`) y el resumen de turno (`resetShiftSummary`), y navega a **Caja**.
- `LoginScreen` carga `ListLoginUsers`; si falla muestra "No se pudieron cargar los usuarios
  locales."; permite elegir usuario, captura PIN por teclado numérico (máx. 6, borrar/limpiar) o
  teclado físico, limpia el PIN tras error y muestra el mensaje de `AppError`; el envío con menos
  de 4 dígitos no se ejecuta.
- `Sidebar` muestra **Caja**, **Inventario**, **Turnos**, **Clientes**, **Reportes** y **Ajustes**
  para todos los roles, y **Usuarios** solo para `ADMIN`. `UsersPage`, `ReportsPage` y
  `SettingsPage` muestran "Acceso restringido" si el rol de la sesión no tiene permiso.
- `UsersPage` (solo `ADMIN`): lista todos los usuarios (incluidos inactivos), búsqueda por nombre
  o rol, badges de activos y administradores activos, estado (Activo / Bloqueado con segundos
  restantes / Inactivo e intentos fallidos), alta/edición con selección de rol, PIN inicial solo en
  alta, interruptor de reactivación para inactivos, confirmación antes de desactivar, botón de
  desactivar deshabilitado para la propia cuenta, y modal de restablecer PIN con confirmación.
- `CashMovementModal` para `WITHDRAWAL`/`EXPENSE` carga usuarios activos `ADMIN`/`SUPERVISOR`,
  exige selección y PIN de 4–6 dígitos para habilitar el envío, y muestra errores de autorización o
  bloqueo del caso de uso.
- `CartPanel` permite capturar o quitar un descuento manual por línea y un descuento global por
  porcentaje predefinido (5 %, 10 %, 15 %, 20 %) o importe, validados contra el bruto disponible y
  reflejados en el resumen. `PaymentModal`, cuando hay descuento, carga `ListLoginUsers` filtrado a
  `ADMIN`/`SUPERVISOR`, exige selección y PIN de 4–6 dígitos para habilitar el cobro, muestra el
  total ya descontado y presenta el error seguro del caso de uso si la autorización falla.
- `ShiftSalesModal` (desde **Turnos → Ventas del turno**) lista las ventas del turno con estado,
  total y motivo; para cancelar una venta completada exige motivo y supervisor/administrador
  activo con PIN, y muestra el error seguro si la autorización, venta o efectivo no son válidos.

---

## 6. Flujos

### 6.1 Inicio y cierre de sesión

1. Al abrir la app sin sesión, `LoginScreen` lista usuarios activos (nombre, rol).
2. El usuario se selecciona, captura PIN y envía; `AuthenticateUser` valida formato, estado,
   bloqueo y hash.
3. Si es correcto, la UI guarda la sesión sanitizada (`toSessionUser`: `id`, `name`, `role`,
   `active`, sin `pinHash` ni estado de bloqueo), navega a **Caja** y consulta el turno abierto
   del usuario. Si falla, muestra el error (PIN incorrecto, bloqueo con tiempo restante o usuario
   inactivo) y limpia el PIN.
4. Al cerrar sesión, se destruye la sesión local y el carrito; los datos en memoria permanecen
   para el siguiente usuario.

### 6.2 Administración de usuarios

1. Un administrador entra a **Usuarios** desde la barra lateral.
2. **Nuevo usuario** pide nombre, rol y PIN inicial; al guardar se hashea el PIN y se recarga la
   lista.
3. **Editar** permite cambiar nombre, rol y estado activo; los errores de dominio (nombre
   duplicado, autodesactivación, último administrador) se muestran en el modal.
4. **Desactivar/Reactivar** desde la fila: desactivar pide confirmación; reactivar ejecuta
   `UpdateUser` con `active = true`.
5. **Restablecer PIN** abre un modal con PIN nuevo y confirmación; exige coincidencia y formato
   válido antes de llamar a `ResetUserPin`.

### 6.3 Autorización en movimientos de caja y descuentos

1. En **Turnos**, un usuario registra retiro o gasto; el modal muestra el bloque de autorización
   con supervisores/administradores activos y campo PIN.
2. Al confirmar, `RegisterCashMovement` valida notas (gasto), autorización y luego propiedad del
   turno y efectivo disponible; un fallo de PIN no crea el movimiento, pero sí cuenta el intento.
3. En la UI de cobro, `CartPanel` captura el descuento manual por línea (limitado al bruto de la
   línea) y `PaymentModal` exige seleccionar un supervisor/administrador activo e ingresar su PIN
   de 4–6 dígitos cuando el ticket tiene descuento; `CompleteSale` revalida la autorización, la
   audita y no completa la venta si el PIN es incorrecto.

---

## 7. Criterios de aceptación (Gherkin)

### CA-01 — Inicio de sesión exitoso

```gherkin
Dado un usuario activo con PIN correcto
Cuando inicia sesión con su PIN
Entonces se devuelve el usuario, se limpian intentos previos y se audita USER_LOGIN con su rol
Y el detalle de auditoría no contiene el PIN
```

### CA-02 — Bloqueo tras cinco fallos

```gherkin
Dado un usuario activo
Cuando falla su PIN cinco veces consecutivas dentro de los 5 minutos
Entonces cada intento fallido se persiste y audita como USER_LOGIN_FAILED
Y al quinto fallo se rechaza con USER_LOCKED, lockedUntil queda a 5 minutos y failedPinAttempts vuelve a 0
Y mientras dure el bloqueo incluso el PIN correcto se rechaza con USER_LOCKED
Y al expirar el bloqueo el PIN correcto inicia sesión y limpia intentos y lockedUntil
```

### CA-03 — Usuarios inactivos o inexistentes

```gherkin
Dado un usuario desactivado o un identificador inexistente
Cuando intenta iniciar sesión
Entonces se rechaza con USER_INACTIVE o USER_NOT_FOUND respectivamente
Y no se crea sesión
```

### CA-04 — Formatos de PIN inválidos

```gherkin
Cuando se envía un PIN vacío, con letras, de menos de 4 dígitos o de más de 6
Entonces Zod o INVALID_PIN_FORMAT rechazan la solicitud antes de consultar o escribir
Y no se registra auditoría ni intento fallido
```

### CA-05 — Alta de usuario con nombre único

```gherkin
Dado un administrador activo
Cuando crea un usuario con nombre único, rol y PIN válido
Entonces el usuario se guarda activo, con failedPinAttempts 0, lockedUntil nulo y pinHash PBKDF2-SHA256
Y el PIN en claro no aparece en el hash ni en la auditoría
Y se audita USER_CREATE y el nuevo usuario puede iniciar sesión con su PIN
```

```gherkin
Dado un usuario existente llamado "Ana López"
Cuando se intenta crear u otro usuario con nombre "  ana lópez "
Entonces se rechaza con USER_ALREADY_EXISTS sin escribir
```

### CA-06 — Invariantes de desactivación y administradores

```gherkin
Dado un administrador autenticado
Cuando intenta desactivar su propia cuenta
Entonces se rechaza con SELF_DEACTIVATION
```

```gherkin
Dado el único administrador activo
Cuando se intenta cambiar su rol a Supervisor o desactivarlo
Entonces se rechaza con LAST_ADMIN_REQUIRED
Y si existe otro administrador activo, la operación procede
```

### CA-07 — Desactivación revoca acceso y limpia bloqueo

```gherkin
Dado un usuario con intentos fallidos acumulados
Cuando un administrador lo desactiva
Entonces active queda en false, failedPinAttempts en 0 y lockedUntil en null
Y su siguiente inicio de sesión se rechaza con USER_INACTIVE
Y puede reactivarse desde Usuarios sin asignar un PIN nuevo
```

### CA-08 — Unicidad al editar y usuario inexistente

```gherkin
Cuando un administrador intenta renombrar un usuario al nombre de otro existente
Entonces se rechaza con USER_ALREADY_EXISTS
Cuando intenta editar un usuario inexistente
Entonces se rechaza con USER_NOT_FOUND
```

### CA-09 — Restablecer PIN

```gherkin
Dado un usuario bloqueado
Cuando un administrador o supervisor no administrador intenta restablecer su PIN
Entonces se rechaza con PERMISSION_DENIED
Cuando el administrador restablece el PIN con uno válido
Entonces se guarda el nuevo hash, se limpian failedPinAttempts y lockedUntil y se audita USER_PIN_RESET
Y el PIN anterior se rechaza con INVALID_PIN y el nuevo permite iniciar sesión
```

### CA-10 — Autorización de supervisor válida

```gherkin
Dado un supervisor o administrador activo con PIN correcto
Cuando autoriza una acción sensible con su PIN
Entonces se devuelve el autorizador y se audita AUTHORIZATION_GRANTED con su rol
Y se limpian intentos fallidos previos
```

### CA-11 — Cajero no autoriza acciones sensibles

```gherkin
Dado un cajero activo con PIN correcto
Cuando intenta autorizar una acción sensible como autorizador
Entonces se rechaza con PERMISSION_DENIED sin consumir intentos de PIN
```

### CA-12 — Bloqueo del autorizador

```gherkin
Dado un supervisor activo
Cuando falla su PIN como autorizador cinco veces
Entonces cada fallo se audita como AUTHORIZATION_FAILED y persiste
Y al quinto fallo se rechaza con USER_LOCKED y el autorizador queda bloqueado 5 minutos
Y un autorizador inactivo se rechaza con USER_INACTIVE
```

### CA-13 — Protección de movimientos y descuentos en casos de uso

```gherkin
Dado un turno abierto propio
Cuando se intenta un retiro o gasto sin autorización de supervisor/administrador
Entonces se rechaza con PERMISSION_DENIED sin crear movimiento
Y con autorización válida el movimiento se registra con authorizerUserId auditado
Y un depósito no requiere autorización
```

```gherkin
Dado un ticket con descuento manual
Cuando se intenta cobrar sin autorización o con un cajero autorizador
Entonces se rechaza con PERMISSION_DENIED o sin registrar la venta
Y con PIN válido de supervisor/administrador la venta se registra y audita SALE_DISCOUNT_AUTHORIZED
```

### CA-14 — Sesión y navegación en UI

```gherkin
Dada la pantalla de inicio sin sesión
Cuando se elige un usuario activo y se captura un PIN válido con el teclado numérico
Entonces la sesión muestra el usuario y navega a Caja con su turno abierto si existe
Cuando se cierra sesión
Entonces se limpian usuario, turno activo, carrito y resumen de turno y se vuelve al inicio
Y la sección Usuarios solo es visible para ADMIN y las páginas restringidas muestran Acceso restringido
```

> La verificación en navegador de estos flujos de UI queda registrada en el Completion Report de
> la tarea.

---

## 8. Errores

| Código | Causa |
| --- | --- |
| `USER_NOT_FOUND` | Actor, objetivo o autorizador inexistente |
| `USER_INACTIVE` | Actor, objetivo o autorizador desactivado |
| `PERMISSION_DENIED` | Rol insuficiente o falta de autorización de supervisor en una acción sensible |
| `INVALID_PIN` | PIN incorrecto (menos de 5 intentos) |
| `USER_LOCKED` | Cuenta o autorizador bloqueado temporalmente; incluye `remainingSeconds` o `lockedUntil` |
| `INVALID_PIN_FORMAT` | PIN fuera de 4–6 dígitos en alta o restablecimiento |
| `USER_ALREADY_EXISTS` | Nombre duplicado sin distinguir mayúsculas ni espacios |
| `SELF_DEACTIVATION` | Un administrador intenta desactivar su propia cuenta |
| `LAST_ADMIN_REQUIRED` | La operación dejaría el sistema sin administradores activos |
| `CASH_MOVEMENT_NOTES_REQUIRED` | Gasto sin motivo (ver `specs/002-cash-shifts.md`) |
| `SALE_DISCOUNT_AUTHORIZED` (auditoría) | Acción de auditoría, no código de error |

Los errores de formato de nombre, rol, identificadores o PIN distinto de 4–6 dígitos se rechazan
con `ZodError` antes de abrir la unidad de trabajo.

---

## 9. Persistencia

- Tablas existentes: `users` (`id`, `name`, `pin_hash`, `password_hash`,
  `failed_pin_attempts`, `locked_until`, `role`, `active`, `created_at`, `updated_at`,
  `sync_status`) y `audit_logs`.
- No se requiere migración nueva: la migración `0000_great_blockbuster.sql` ya incluye
  `password_hash`, `failed_pin_attempts` y `locked_until`. La columna `password_hash` permanece
  sin uso.
- `audit_logs` es solo inserción; los intentos fallidos y autorizaciones se confirman en su propia
  unidad de trabajo para sobrevivir al rechazo de la operación que los motivó.
- En memoria la unidad de trabajo serializa operaciones y revierte por snapshot; con `?demo=1` los
  usuarios/PIN/bloqueos se reinician al recargar. Los adaptadores Drizzle implementan los contratos
  y usan la sesión transaccional nativa de `specs/001-pos-checkout.md`; falta verificar la
  compilación nativa en este entorno.
- Actualización 2026-12-16: `CreateFirstAdmin` (`src/core/use-cases/users/create-first-admin.ts`)
  permite crear el primer administrador solo cuando no existe ningún usuario, con guardia dentro
  de la unidad de trabajo, hash PBKDF2 y auditoría `USER_CREATE` (`bootstrap: true`); la UI muestra
  `SetupScreen` antes del login si `setupRequired`. En modos persistentes la UI usa SQLite Wasm/OPFS
  (web) o SQLite nativo (Tauri), conservando usuarios, hashes y bloqueos al recargar; los fallos
  de backend no caen a memoria.

---

## 10. Pruebas

- `src/core/use-cases/users/users.test.ts` (15 pruebas):
  - Inicio de sesión correcto con auditoría sin PIN.
  - Incremento de intentos fallidos, bloqueo al 5.º intento, rechazo con PIN correcto durante el
    bloqueo, expiración y limpieza al éxito.
  - Usuarios inactivos/inexistentes y formatos de PIN inválidos.
  - Directorio de login solo con activos y sin hashes.
  - Alta solo por administrador, hash PBKDF2, nombre duplicado case-insensitive y PIN inválido.
  - Autodesactivación, último administrador, desactivación con revocación y limpieza de bloqueo,
    nombres duplicados al editar y usuario inexistente.
  - Restablecimiento de PIN por administrador, invalidación del PIN anterior y limpieza de bloqueo.
  - Autorización de supervisor/administrador, rechazo a cajero, persistencia de intentos fallidos
    con bloqueo y rechazo de supervisor inactivo.
- Pruebas de autorización en `src/core/use-cases/checkout/complete-sale.test.ts` (descuento
  manual y global: rechazo sin autorización, rechazo con cajero, persistencia de intentos fallidos
  y venta autorizada con auditoría), `src/core/use-cases/checkout/cancel-sale.test.ts`
  (cancelación con PIN, rechazo y persistencia de intentos fallidos) y en
  `src/core/use-cases/shifts/shifts.test.ts` (retiros/gastos con PIN de supervisor y depósitos sin
  autorización).
- Suite completa (actualización 2026-12-17): **180 pruebas en verde** en 21 archivos
  (`npm test`), 14 pruebas Rust (`cargo test --lib`), `npx tsc --noEmit`, `npm run build`, build
  Tauri debug/release, instaladores MSI/NSIS y smoke web/Tauri limpios.
- `src/ui/store/session-store.test.ts` (3 pruebas): `toSessionUser` elimina `pinHash` y campos de
  bloqueo, `setUser` sanitiza aunque reciba campos extra y `signOut`/`setUser` limpian el turno;
  `src/ui/store/pos-store.test.ts` cubre descuentos manuales/globales con clamp y reparto;
  ampliaciones en `customers.test.ts` para autorización de historial y `complete-sale.test.ts` para
  crédito con cliente inactivo.
- Smoke E2E web OPFS automatizado (`npm run test:e2e`, `scripts/e2e-smoke.mjs`) y smoke Tauri de
  escritorio (`scripts/tauri-smoke.mjs`): creación de supervisor, venta con descuento manual,
  rechazo de PIN incorrecto de supervisor, cobro exitoso con PIN correcto, venta con descuento
  global predefinido (10 %) y cancelación total con PIN de supervisor.

---

## 11. Riesgos

1. **Sin inicio por contraseña.** RF-05.1 contempla PIN o contraseña; solo se implementó PIN. La
   columna `password_hash` existe pero no hay flujo, caso de uso ni UI de contraseña.
2. **PIN de baja entropía (4–6 dígitos).** La defensa depende del bloqueo temporal y de PBKDF2;
   no hay política de PIN no trivial, cambio obligatorio ni autoservicio de cambio.
3. **Sesión de UI acotada (actualización 2026-12-16).** `useSessionStore` guarda solo
   `SessionUser` (`id`, `name`, `role`, `active`) y lo refresca al iniciar sesión o tras restaurar
   un respaldo (`SettingsPage` relee actor/rol y recalcula turno abierto). Si otro administrador
   cambia el rol o desactiva a un usuario con sesión abierta, la UI puede seguir mostrando módulos
   hasta que el siguiente caso de uso consulte la base y falle con
   `USER_INACTIVE`/`PERMISSION_DENIED`. No hay notificación push ni cierre forzado de UI; la
   sesión de UI no se persiste al recargar (y con `?demo=1` o fallback sin OPFS además se pierden
   los datos).
4. **Hash de PIN fuera del estado de UI (resuelto 2026-12-16).** `AuthenticateUser` y
   `CreateFirstAdmin` conservan el contrato de dominio (`User`), pero `LoginScreen`,
   `SetupScreen`, `App` y `SettingsPage` mapean con `toSessionUser` antes de guardar; el store
   vuelve a sanitizar en `setUser`. `pinHash`, intentos fallidos y bloqueo no llegan al estado de
   sesión de UI.
5. **Directorio de usuarios visible antes de autenticar.** `ListLoginUsers` expone nombres y roles
   de usuarios activos; es intencional para el login local, pero debe considerarse en despliegues
   compartidos.
6. **Descuentos expuestos en UI (actualizado 2026-12-17).** `CartPanel` captura descuentos
   manuales por línea y un descuento global con atajos predefinidos de 5/10/15/20 % o importe,
   limitados al bruto disponible; `PaymentModal` exige supervisor o administrador activo y PIN de
   4–6 dígitos; `CompleteSale` revalida y audita. Un cajero no puede autorizar descuentos por sí
   mismo.
7. **Cancelación total de ventas (actualizado 2026-12-17).** `CancelSale` permite cancelar ventas
   `COMPLETED` únicamente del turno abierto propio, con motivo y PIN de supervisor/administrador;
   no hay cancelación de ventas de turnos cerrados/ajenos ni devoluciones parciales por ítem.
8. **Atomicidad SQLite nativa verificada para PIN y bloqueos.** Los adaptadores Drizzle usan la
   sesión transaccional nativa de `specs/001-pos-checkout.md`, verificada 2026-12-16 con `cargo
   test --lib` (14 pruebas), build Tauri debug y arranque del ejecutable con base nueva íntegra.
   La UI usa persistencia SQLite en web (Wasm/OPFS) y Tauri, con memoria solo en `?demo=1` o
   fallback sin OPFS (donde usuarios, PIN y bloqueos se pierden al recargar).
9. **Dependencia de WebCrypto.** `WebCryptoPinHasher` requiere `crypto.subtle` (contexto seguro o
   WebView con WebCrypto). El seed y los tests dependen de esta API en Node moderno/navegador.
