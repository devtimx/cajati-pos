# 005 — Usuarios, roles, acceso por PIN/contraseña y autorización

- **Estado:** Cerrado (MVP v0.2) — implementado y aprobado.
- **Revisión:** 2026-12-15 — nota de atomicidad SQLite actualizada a la sesión transaccional nativa (autorizada por el propietario del proyecto).
- **Revisión:** 2026-12-16 — nota de estado: persistencia SQLite Wasm/OPFS en navegador, SQLite nativo en Tauri, primer administrador y respaldo no disponible en modos persistentes; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de verificación: puente Rust compilado y probado (14 pruebas), ejecutable y migración 1 verificados; respaldo/restauración nativa Tauri implementados con validación de integridad, esquema y administrador activo; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de cierre de riesgos: sesión de UI sanitizada (`SessionUser` sin `pinHash`) y refrescada tras restaurar respaldo; `ListCustomerPayments` exige actor activo y `CompleteSale` rechaza crédito a cliente inactivo; respaldo SQLite verificado también en web OPFS y demo validado con Zod completo; suite 148 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de smoke real: verificado en navegador Chromium con SQLite Wasm y OPFS que la sesión sanitizada se mantiene tras recargar y que, tras restaurar respaldo, se relee el actor y se recalcula el turno activo; suite 148 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-16 — nota de revisión autorizada: descuentos manuales por línea expuestos en la UI de cobro (`CartPanel` captura y limita el descuento; `PaymentModal` exige supervisor/administrador activo y PIN 4–6 dígitos); respaldo cifrado v2 (AES-256-GCM + PBKDF2-HMAC-SHA256) con lectura legacy v1; smoke E2E web OPFS automatizado (`npm run test:e2e`); suite 158 pruebas/20 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-17 — nota de validación: alta de supervisor, venta con descuento autorizado por PIN (incluido rechazo de PIN incorrecto) y sesión restaurada validadas en la app Tauri de escritorio vía WebView2 CDP; guardado/lectura nativo SAF de respaldo, `.sig` y CSV validado en emulador Android API 37 (manual, no CI); suite 180 pruebas/21 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-17 — nota de revisión autorizada: descuentos manuales y globales del ticket (atajos 5/10/15/20 % o importe) con autorización `ADMIN`/`SUPERVISOR` por PIN en `CompleteSale`, y cancelación total `CancelSale` con motivo y PIN de supervisor/administrador; instaladores MSI/NSIS, smoke Tauri y CI; suite 180 pruebas/21 archivos y 14 Rust; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-18 — nota de revisión autorizada (deuda técnica MVP): inicio de sesión opcional con contraseña de 8–128 caracteres (al menos una letra y un número) que comparte bloqueo con el PIN; autoservicio `ChangeOwnPin`/`ChangeOwnPassword`; restablecimiento administrativo `ResetUserPassword`; `LoginUserSummary.hasPassword` y `SessionUser` sin `hasPassword`; bloqueo automático por inactividad de 15 minutos y revalidación de usuario/rol cada 60 s y en `focus`/`visibilitychange`; devoluciones parciales (`ReturnSale`), búsqueda por folio (`LookupSale`) y cancelación de ventas de cualquier turno desde el turno abierto propio (`CancelSale`) con autorización de supervisor/administrador; reactivación de productos (`ADMIN`, `ReactivateProduct`) y clientes (`ADMIN`/`SUPERVISOR`, `ReactivateCustomer`); persistencia de `sale_items.unit` en migración v2; suite 214 pruebas/23 archivos y 14 Rust; se conservan CA-01 a CA-14 y se agregan CA-15 a CA-20.
- **Revisión:** 2026-12-19 — nota de alcance: la firma de código con CA, las certificaciones y el empaquetado/firma de distribución (MSI/NSIS, APK/AAB Android de release, tiendas) no son pendientes del proyecto y son responsabilidad de quien use o distribuya el proyecto; los instaladores locales se generan sin firma; criterios de aceptación sin cambios.
- **Revisión:** 2026-12-19 — nota de cierre formal (autorizada por el propietario del proyecto): spec cerrada y aprobada sobre el MVP v0.2; CI (`.github/workflows/ci.yml`) queda como opcional y no bloqueante, con su ejecución en GitHub Actions dada por cerrada; las fases futuras (CFDI 4.0, sincronización remota, ESC/POS nativo, terminales de pago, impuestos configurables, etc.) quedan pendientes de decisión futura y no son deuda activa; criterios de aceptación sin cambios.
- **Módulo:** `users` / seguridad transversal (Usuarios, Roles y Seguridad Local).
- **Fuente:** `cajati-pos-sdd-spec.md` §3, Módulo 5 (RF-05.1, RF-05.2) y §7 (seguridad local).
- **Depende de:** todos los módulos; provee identidad, roles, hash de PIN/contraseña y autorización de
  acciones sensibles.
- **Implementación:**
  - Dominio: `src/core/domain/entities.ts`, `src/core/domain/pin.ts`,
    `src/core/domain/password.ts`, `src/core/domain/authorization.ts`,
    `src/core/domain/errors.ts`, `src/core/domain/returns.ts`.
  - Validadores: `src/core/validators/users.ts`, `src/core/validators/checkout.ts`,
    `src/core/validators/shifts.ts`, `src/core/validators/inventory.ts`,
    `src/core/validators/customers.ts`.
  - Casos de uso: `src/core/use-cases/users/*` (`authenticate-user.ts`,
    `authenticate-user-with-password.ts`, `list-login-users.ts`, `create-user.ts`,
    `create-first-admin.ts`, `update-user.ts`, `reset-user-pin.ts`,
    `reset-user-password.ts`, `change-own-pin.ts`, `change-own-password.ts`) y
    `src/core/use-cases/security/authorize-supervisor.ts`;
    `src/core/use-cases/checkout/{return-sale,lookup-sale,cancel-sale}.ts`;
    `src/core/use-cases/inventory/reactivate-product.ts` y
    `src/core/use-cases/customers/reactivate-customer.ts`.
  - Puertos y adaptadores: `src/core/ports/security.ts`,
    `src/infrastructure/security/webcrypto-pin-hasher.ts`,
    `src/infrastructure/repositories/in-memory/*`, `src/infrastructure/repositories/drizzle/*`
    (reloj inyectado vía `Clock` en `DrizzleCheckoutUnitOfWork`).
  - UI: `src/ui/modules/auth/LoginScreen.tsx`,
    `src/ui/modules/auth/AccountModal.tsx`, `src/ui/modules/auth/SetupScreen.tsx`,
    `src/ui/modules/users/UsersPage.tsx`, `src/ui/modules/shifts/ShiftSalesModal.tsx`,
    `src/ui/modules/shifts/CashMovementModal.tsx`,
    `src/ui/modules/inventory/InventoryPage.tsx`,
    `src/ui/modules/customers/CustomersPage.tsx`, `src/ui/components/Sidebar.tsx`,
    `src/ui/App.tsx`, `src/ui/store/session-store.ts`, `src/ui/composition-root.ts`.

---

## 1. Objetivo

Restringir el acceso y las operaciones sensibles del punto de venta sin depender de servidores
externos: cada usuario se identifica con un PIN numérico o, opcionalmente, con una contraseña;
las acciones se autorizan por rol dentro de los casos de uso; los intentos fallidos se limitan
mediante bloqueo temporal y auditoría; y la sesión de UI se cierra por inactividad o cuando la
cuenta deja de ser válida.

## 2. Alcance

### Incluido

- Directorio local de usuarios activos para la pantalla de inicio de sesión, sin exponer hashes:
  devuelve `{ id, name, role, hasPassword }`, donde `hasPassword = passwordHash !== null`.
- Autenticación con PIN numérico de 4 a 6 dígitos (`AuthenticateUser`) y, para usuarios que tengan
  contraseña, autenticación opcional con contraseña de 8 a 128 caracteres que incluya al menos una
  letra y un número (`AuthenticateUserWithPassword`). Ambas comparten el mismo contador de intentos
  y bloqueo.
- Bloqueo temporal tras 5 intentos fallidos consecutivos durante 5 minutos; los contadores y el
  bloqueo se persisten en la misma transacción del intento, aunque el inicio de sesión se rechace.
- Política de contraseña (`passwordSchema`/`assertValidPasswordFormat`): 8–128 caracteres, sin
  `trim`, al menos una letra ASCII y un dígito; los errores Zod son específicos por longitud,
  letra y número; el límite de contraseña de respaldo (8–200) es independiente.
- Roles predefinidos `ADMIN`, `SUPERVISOR` y `CASHIER`; autorización por caso de uso con
  `assertRole`, que valida existencia, estado activo y rol del actor.
- Gestión administrativa de usuarios (`ADMIN`): alta con nombre único (sin distinguir mayúsculas),
  rol, PIN inicial y contraseña opcional; edición de nombre, rol y estado activo;
  desactivación/reactivación; restablecimiento de PIN (`ResetUserPin`) y de contraseña
  (`ResetUserPassword`, sin conocer la anterior). Un usuario creado sin contraseña puede
  establecerla después desde su cuenta.
- Autoservicio de credenciales para cualquier usuario activo: `ChangeOwnPin` y
  `ChangeOwnPassword` verifican el PIN actual (no la contraseña anterior), validan/hashean el nuevo
  valor antes de abrir la unidad de trabajo y persisten los intentos fallidos antes de rechazar.
- Invariantes: no autodesactivarse, no dejar el sistema sin al menos un administrador activo y no
  duplicar nombres al crear o renombrar.
- Hash PBKDF2-SHA256 vía WebCrypto (`WebCryptoPinHasher`): 120 000 iteraciones, sal aleatoria de
  16 bytes y clave derivada de 256 bits; verificación en tiempo constante; el mismo hasher PBKDF2
  se usa para PIN y contraseña (nunca se guarda ni audita el valor en claro).
- Autorización de supervisor/administrador con PIN para acciones sensibles:
  - Retiros (`WITHDRAWAL`) y gastos (`EXPENSE`) en `RegisterCashMovement`.
  - Descuentos manuales por línea y descuento global del ticket (atajos 5/10/15/20 % o importe)
    en `CompleteSale`, expuestos en `CartPanel`/`PaymentModal` con selector de autorizador activo
    y PIN de 4–6 dígitos (actualización 2026-12-17).
  - Devoluciones parciales (`ReturnSale`) y cancelación total (`CancelSale`) de ventas `COMPLETED`
    de cualquier turno, operadas desde un turno abierto propio y con motivo y PIN de
    supervisor/administrador (actualización 2026-12-18).
- Devoluciones parciales y operación entre turnos (actualización 2026-12-18; matemática y detalle
  de tablas en `specs/002-cash-shifts.md`):
  - `ReturnSale` exige turno `OPEN` propio, venta `COMPLETED` de cualquier turno, motivo de 3–300
    caracteres, líneas únicas con cantidad válida que no exceda lo vendido (`INVALID_QUANTITY`,
    `RETURN_QUANTITY_EXCEEDED`, `SALE_FULLY_RETURNED`), autorización de supervisor/administrador
    y efectivo suficiente para el reembolso en efectivo (`INSUFFICIENT_CASH`); registra
    `SaleReturn`/líneas/pagos `PENDING`, Kardex `RETURN` con `referenceType = 'SALE_RETURN'` y
    `referenceId = returnId`, reduce deuda por porción `CREDIT`, mueve caja con `SALE_REFUND` si hay
    efectivo y audita `SALE_RETURNED`.
  - `CancelSale` exige turno `OPEN` propio, venta `COMPLETED` de cualquier turno, motivo de 3–300
    caracteres y autorización de supervisor/administrador; bloquea con `SALE_NOT_CANCELLABLE` si la
    venta ya tiene devoluciones parciales (debe devolverse el resto con `ReturnSale`). Si la venta
    es del mismo turno registra movimiento informativo `SALE_CANCEL` (`cancelledInShiftId: null`);
    si es de otro turno registra `SALE_REFUND` y guarda `cancelledInShiftId = currentShift.id`; en
    ambos casos conserva `sale.shiftId` original, revierte stock/deuda, valida efectivo disponible
    con `calculateExpectedCash` y audita `SALE_CANCELLED`.
  - `LookupSale` exige turno `OPEN` propio y folio entero positivo (`<= 999_999_999`); devuelve
    `{ sale, returns }` de cualquier turno para consultar devoluciones acumuladas y pendientes;
    `ListShiftSales` conserva el contrato `Sale[]` solo del turno propio.
- Reactivación de entidades dadas de baja (actualización 2026-12-18):
  - `ReactivateProduct` solo `ADMIN`, con `reactivateProductSchema { actorUserId, productId }`;
    marca `active = true`, actualiza `updatedAt`, deja `syncStatus = 'PENDING'` y audita
    `PRODUCT_REACTIVATE`; sobre un producto ya activo mantiene el estado activo y actualiza la
    marca de tiempo/auditoría. Detalle en `specs/003-inventory.md`.
  - `ReactivateCustomer` para `ADMIN`/`SUPERVISOR`, con `reactivateCustomerSchema
    { actorUserId, customerId }`; marca `active = true`, actualiza `updatedAt` y audita
    `CUSTOMER_REACTIVATE`; conserva límite de crédito, deuda e historial. Detalle en
    `specs/004-customers-credit.md`.
  - `sale_items.unit` persiste la unidad de la línea (`PIECE` por defecto) en migración v2 para
    conservar el contrato de `SaleLine.unit`.
- Alto de administrador inicial (`CreateFirstAdmin`): solo cuando no existe ningún usuario, con
  nombre, PIN y contraseña opcional; auditoría `USER_CREATE` con `bootstrap: true`.
- Auditoría de accesos, autorizaciones, gestión de usuarios y operaciones sensibles:
  `USER_LOGIN`, `USER_LOGIN_FAILED`, `AUTHORIZATION_GRANTED`, `AUTHORIZATION_FAILED`,
  `USER_CREATE`, `USER_UPDATE`, `USER_PIN_RESET`, `USER_PASSWORD_RESET`, `USER_PIN_CHANGED`,
  `USER_PASSWORD_CHANGED`, `USER_CREDENTIAL_CHANGE_FAILED`, `SALE_DISCOUNT_AUTHORIZED`,
  `SALE_CANCELLED`, `SALE_RETURNED`, `PRODUCT_REACTIVATE`, `CUSTOMER_REACTIVATE`.
- Pantalla de inicio con selección de usuario activo, teclado numérico para PIN y, si el usuario
  tiene contraseña, selector de método (“Usar PIN”/“Usar contraseña”) con campo `#login-password`;
  cierre de sesión con limpieza de carrito, resumen de turno y navegación; página **Usuarios**
  solo para `ADMIN`; modal de autorización con selección de supervisor/administrador y PIN en
  movimientos de caja; modal **Mi cuenta** (“Seguridad personal”) accesible desde `Sidebar`.
- Sesión de UI endurecida (actualización 2026-12-18): `SessionUser` guarda solo
  `{ id, name, role, active }` (sin `pinHash`, `passwordHash`, `hasPassword`, intentos ni bloqueo);
  cierre automático tras 15 minutos sin actividad (`pointerdown`/`keydown`/`touchstart`); y
  revalidación periódica cada 60 s y al recuperar foco/visibilidad (`focus`/`visibilitychange`):
  actualiza nombre/rol/estado sin borrar el turno activo, cierra sesión con aviso si la cuenta fue
  desactivada, sale del módulo **Usuarios** si el rol dejó de ser `ADMIN`, e ignora fallos
  transitorios de revalidación.

### Fuera de alcance

- Cambio obligatorio de PIN/contraseña en el primer acceso, historial de credenciales,
  expiración periódica, política de PIN más allá de 4–6 dígitos (se permiten PIN predecibles como
  `1234`) o preguntas de seguridad. La contraseña es opcional y su política se limita a 8–128
  caracteres con al menos una letra y un número.
- Recuperación de contraseña por correo o autoservicio de restablecimiento: el restablecimiento es
  solo administrativo (`ADMIN`) o mediante el PIN actual en **Mi cuenta**.
- Sesiones concurrentes controladas, revocación push en tiempo real o notificación entre
  dispositivos; el bloqueo por inactividad y la revalidación son locales y periódicos (60 s o al
  recuperar foco/visibilidad), no instantáneos.
- Edición de ventas canceladas, devolución de ventas canceladas o no completadas, devoluciones sin
  turno abierto propio, devoluciones en efectivo que excedan el efectivo disponible en caja o
  restauración selectiva de un respaldo.
- Descuentos configurables por porcentaje libre fuera de los atajos/importe previstos, promociones
  automáticas o reglas por cliente: el descuento manual por línea y el descuento global del ticket
  ya están expuestos con autorización de supervisor/administrador.
- Autenticación remota, tokens de refresco, OAuth, LDAP o autoservicio de alta inicial (los
  usuarios demo vienen en el seed).
- Impresión o exportación de la matriz de permisos; bitácora de auditoría visible en UI.
- Firma asimétrica de respaldos con recuperación (cubierta en `specs/006-reports-settings-backup.md`),
  CFDI 4.0, sincronización remota e impresión ESC/POS nativa. La firma de código con CA, las
  certificaciones y el empaquetado/firma de distribución (MSI/NSIS, APK/AAB Android de release,
  tiendas) no son pendientes del proyecto: son responsabilidad de quien use o distribuya el
  proyecto.

---

## 3. Actores

| Actor | Permisos |
| --- | --- |
| Administrador (`ADMIN`) | Todo lo anterior: gestiona usuarios, PIN y contraseñas, reactiva productos y clientes, autoriza acciones sensibles, accede a reportes, configuración, respaldos y escritura de inventario. |
| Supervisor (`SUPERVISOR`) | Autoriza acciones sensibles con su PIN; opera devoluciones/cancelaciones desde su turno abierto; accede a reportes, gestiona y reactiva clientes y consulta inventario; no administra usuarios, configuración, respaldos ni escritura de inventario. |
| Cajero (`CASHIER`) | Inicia sesión con PIN o con su contraseña si la tiene; vende y opera su propio turno; consulta catálogo, clientes e historial; registra abonos; registra devoluciones y cancelaciones de ventas de cualquier turno desde su turno abierto con autorización de supervisor/administrador. No autoriza acciones sensibles, no gestiona usuarios ni accede a reportes/configuración/usuarios. |
| Sistema | Valida roles y estado activo en cada caso de uso, hashea/verifica PIN y contraseña, cuenta intentos, bloquea cuentas, revalida la sesión de UI y registra auditoría sin guardar secretos en claro. |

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
  pinHash: string;                  // pbkdf2-sha256$<iteraciones>$<salHex>$<hashHex>
  passwordHash: string | null;      // mismo formato PBKDF2; opcional
  failedPinAttempts: number;        // intentos fallidos consecutivos (0..5), compartidos PIN/contraseña
  lockedUntil: Date | null;         // fin del bloqueo temporal, si existe
}

/** Resumen sanitizado para la pantalla de inicio de sesión (nunca expone hashes). */
export interface LoginUserSummary {
  id: string;
  name: string;
  role: UserRole;
  hasPassword: boolean;             // true cuando passwordHash !== null
}

/** Identidad de UI sanitizada: sin hashes, sin hasPassword y sin bloqueo. */
export type SessionUser = Pick<User, 'id' | 'name' | 'role' | 'active'>;

export interface AuthorizationResult {
  user: User;        // supervisor/administrador que autorizó
  authorizedAt: Date;
}

export interface PinHasher {
  hash(pin: string): Promise<string>;
  verify(pin: string, storedHash: string): Promise<boolean>;
}
```

`ListLoginUsers` filtra usuarios `active` y devuelve únicamente `{ id, name, role, hasPassword }`,
ordenados por nombre con `localeCompare(..., 'es-MX')`, nunca `pinHash`, `passwordHash` ni
contadores de bloqueo. `toSessionUser` recorta un usuario a `{ id, name, role, active }` antes de
guardarlo en `useSessionStore`; `SessionUser` no incluye `hasPassword` (solo `LoginUserSummary`).

### 4.2 Entradas (Zod)

```ts
const idSchema = z.string().trim().min(1).max(64);
export const pinSchema = z
  .string()
  .trim()
  .regex(/^\d{4,6}$/, 'El PIN debe tener entre 4 y 6 dígitos numéricos.');
export const passwordSchema = z
  .string()
  .min(8, 'La contraseña debe tener al menos 8 caracteres.')
  .max(128, 'La contraseña no puede exceder 128 caracteres.')
  .regex(/[A-Za-z]/, 'La contraseña debe incluir al menos una letra.')
  .regex(/\d/, 'La contraseña debe incluir al menos un número.');

export const authenticateSchema = z.object({
  userId: idSchema,
  pin: pinSchema,
});

export const authenticatePasswordSchema = z.object({
  userId: idSchema,
  password: passwordSchema,
});

export const createFirstAdminSchema = z.object({
  name: z.string().trim().min(1).max(80),
  pin: pinSchema,
  password: passwordSchema.optional(),
});

export const createUserSchema = z.object({
  actorUserId: idSchema,
  name: z.string().trim().min(1).max(80),
  role: z.enum(['ADMIN', 'SUPERVISOR', 'CASHIER']),
  pin: pinSchema,
  password: passwordSchema.optional(),
});

export const updateUserSchema = z.object({
  actorUserId: idSchema,
  userId: idSchema,
  name: z.string().trim().min(1).max(80),
  role: z.enum(['ADMIN', 'SUPERVISOR', 'CASHIER']),
  active: z.boolean(),
});

export const resetPinSchema = z.object({
  actorUserId: idSchema,
  userId: idSchema,
  pin: pinSchema,
});

export const resetPasswordSchema = z.object({
  actorUserId: idSchema,
  userId: idSchema,
  password: passwordSchema,
});

export const changeOwnPinSchema = z.object({
  userId: idSchema,
  currentPin: pinSchema,
  newPin: pinSchema,
});

export const changeOwnPasswordSchema = z.object({
  userId: idSchema,
  currentPin: pinSchema,
  newPassword: passwordSchema,
});

export const authorizeSupervisorSchema = z.object({
  authorizerUserId: idSchema,
  pin: pinSchema,
});
```

Las contraseñas **no** aplican `trim`; los espacios cuentan como caracteres. Los casos de uso de
alta, restablecimiento y autocambio invocan además `assertValidPinFormat` o
`assertValidPasswordFormat` antes de hashear: un valor inválido produce `INVALID_PIN_FORMAT` o
`INVALID_PASSWORD_FORMAT` sin escribir en la base. Los esquemas de devoluciones, búsqueda por
folio, cancelación y reactivaciones viven en `validators/checkout.ts`, `validators/inventory.ts` y
`validators/customers.ts` (ver `specs/002`–`004`).

### 4.3 Contrato de hash y política de contraseña

- Implementación: `WebCryptoPinHasher` (`crypto.subtle`), disponible en navegadores, Node y el
  WebView de Tauri; se usa tanto para `pinHash` como para `passwordHash`.
- `hash(value)` genera sal aleatoria de 16 bytes (`crypto.getRandomValues`), deriva 256 bits con
  PBKDF2-SHA256 y `iterations` (por defecto `120_000`) y devuelve
  `pbkdf2-sha256$<iterations>$<saltHex>$<hashHex>`.
- `verify(value, storedHash)` exige formato de 4 partes con algoritmo `pbkdf2-sha256`, iteraciones
  enteras seguras `>= 10_000`, sal y hash hexadecimales; deriva con la sal e iteraciones
  almacenadas y compara con `timingSafeEqual` (XOR acumulado de longitud constante). Cualquier
  formato inválido devuelve `false` sin lanzar.
- `src/core/domain/password.ts`: `PASSWORD_MIN_LENGTH = 8`, `PASSWORD_MAX_LENGTH = 128`;
  `assertValidPasswordFormat(value)` exige longitud 8–128, al menos una letra y un número, sin
  `trim`, y lanza `INVALID_PASSWORD_FORMAT` con "La contraseña debe tener entre 8 y 128
  caracteres." o "La contraseña debe incluir al menos una letra y un número." (defensa en
  profundidad; en la práctica `passwordSchema` rechaza antes con mensajes específicos).
- El PIN o la contraseña en claro nunca se almacenan, auditan ni registran en consola; los hashes
  tampoco se incluyen en los detalles de auditoría ni en `SessionUser`/`LoginUserSummary`.

---

## 5. Reglas de seguridad y negocio

### 5.1 Inicio de sesión, contraseña y bloqueo

1. Validar con Zod (`pinSchema` o `passwordSchema`); un formato inválido lanza `ZodError` antes de
   consultar la base y no audita. En contraseña, los mensajes Zod distinguen longitud mínima,
   máxima, letra y número.
2. Buscar usuario: si no existe `USER_NOT_FOUND`; si `active === false` `USER_INACTIVE`.
3. Si `lockedUntil > now` (`isLocked`), rechazar con `USER_LOCKED` ("La cuenta está bloqueada
   temporalmente." con `remainingSeconds`); ni siquiera el PIN o la contraseña correctos se aceptan
   mientras el bloqueo esté vigente.
4. Verificar la credencial:
   - **PIN (`AuthenticateUser`):** contra `pinHash`. Fallo → `INVALID_PIN` ("El PIN no es
     correcto.") o `USER_LOCKED` si es el 5.º intento.
   - **Contraseña (`AuthenticateUserWithPassword`):** si `passwordHash === null` se trata como
     intento fallido (no existe código de error separado); si existe, verifica contra
     `passwordHash` con el mismo hasher. Fallo → `INVALID_PASSWORD` ("La contraseña no es
     correcta.") o `USER_LOCKED` si es el 5.º intento.
   - En ambos, un fallo hace `failedPinAttempts = user.failedPinAttempts + 1`; al llegar a
     `MAX_FAILED_PIN_ATTEMPTS = 5` fija `lockedUntil = now + 5 minutos` (`PIN_LOCK_MINUTES = 5`) y
     reinicia `failedPinAttempts = 0`; el error final es `USER_LOCKED` ("La cuenta quedó bloqueada
     por demasiados intentos." con `lockedUntil` ISO). Con menos de 5 intentos devuelve el error de
     credencial correspondiente. El intento fallido se confirma en su propia unidad de trabajo por
     lo que persiste aunque el llamador rechace el inicio de sesión.
   - **Auditoría de fallo:** `USER_LOGIN_FAILED` sin la credencial; PIN registra
     `{ failedPinAttempts, lockedUntil }`; contraseña registra
     `{ method: 'PASSWORD', failedPinAttempts, lockedUntil }`.
   - **Éxito:** si había intentos o bloqueo, se actualizan a `failedPinAttempts = 0` y
     `lockedUntil = null`; se audita `USER_LOGIN` con `{ role }` (PIN, sin `method`) o
     `{ role, method: 'PASSWORD' }` (contraseña), sin credencial, y se devuelve el usuario.
   - **Compartición:** PIN y contraseña cuentan contra el mismo `failedPinAttempts`/`lockedUntil`
     del usuario; 5 fallos alternando métodos bloquean igual.
5. El bloqueo expira por tiempo transcurrido (`lockedUntil <= now`); el siguiente intento vuelve
   a contar desde cero si la credencial es correcta.

### 5.2 Matriz de autorización por caso de uso

| Operación | Roles permitidos | Validación adicional |
| --- | --- | --- |
| `ListLoginUsers` | Previa a sesión (directorio local) | Solo usuarios activos; salida `{ id, name, role, hasPassword }` |
| `AuthenticateUser` | Cualquier usuario activo | PIN + bloqueo temporal compartido |
| `AuthenticateUserWithPassword` | Cualquier usuario activo con `passwordHash` | Contraseña + mismo bloqueo; sin contraseña cuenta como fallo |
| `CreateUser` / `UpdateUser` / `ResetUserPin` / `ResetUserPassword` | `ADMIN` | Invariantes de unicidad, autodesactivación y último admin; validación/hash previo |
| `ChangeOwnPin` / `ChangeOwnPassword` | Cualquier usuario activo (dueño de la cuenta) | PIN actual + bloqueo compartido; valida/hashea el nuevo valor antes de la unidad de trabajo |
| `AuthorizeSupervisor` | `ADMIN`, `SUPERVISOR` | PIN + bloqueo temporal del autorizador |
| `CompleteSale` | Cualquier rol activo | Turno `OPEN` propio del `userId`; autorización de supervisor si hay descuento manual o global |
| `CancelSale` | Cualquier rol activo | Turno `OPEN` propio; venta `COMPLETED` de cualquier turno; autorización de supervisor/administrador; rechaza si hay devoluciones |
| `ReturnSale` | Cualquier rol activo | Turno `OPEN` propio; venta `COMPLETED` de cualquier turno; autorización de supervisor/administrador; líneas únicas ≤ lo vendido; efectivo disponible |
| `LookupSale` | Cualquier rol activo | Turno `OPEN` propio; folio entero positivo; devuelve venta y devoluciones de cualquier turno |
| `ListShiftSales` | Cualquier rol activo | Propiedad del turno (abierto o cerrado); solo ventas de ese turno |
| `OpenShift`, `CloseShift`, `GetShiftSummary` | Cualquier rol activo | Propiedad del turno |
| `RegisterCashMovement` | Cualquier rol activo | Turno `OPEN` propio; `WITHDRAWAL`/`EXPENSE` exigen autorización de supervisor/administrador; `DEPOSIT` no |
| Escritura de productos/Kardex/CSV | `ADMIN` | Ver `specs/003-inventory.md` |
| `ReactivateProduct` | `ADMIN` | Producto existente; `active = true`, `syncStatus: 'PENDING'`, `updatedAt` y auditoría `PRODUCT_REACTIVATE` |
| Escritura de clientes | `ADMIN`, `SUPERVISOR` | Ver `specs/004-customers-credit.md` |
| `ReactivateCustomer` | `ADMIN`, `SUPERVISOR` | Cliente existente; `active = true`, `updatedAt` y auditoría `CUSTOMER_REACTIVATE`; conserva límite/deuda/historial |
| `RegisterCustomerPayment` | Cualquier usuario activo | Efectivo exige turno `OPEN` propio |
| `ListCustomerPayments` | Cualquier rol activo (`ALL_ROLES`) | Exige `actorUserId`; usuario activo según `specs/004-customers-credit.md` |
| `GetSalesReport` | `ADMIN`, `SUPERVISOR` | Ver `specs/006-reports-settings-backup.md` |
| Configuración, respaldos | `ADMIN` | Ver `specs/006-reports-settings-backup.md` |

`assertRole(actor, allowedRoles, { action, actorUserId })`:
- `actor === null` → `USER_NOT_FOUND` ("No se encontró el usuario.").
- `actor.active === false` → `USER_INACTIVE`.
- Rol no incluido → `PERMISSION_DENIED`.

Cada caso de uso vuelve a leer al actor desde el repositorio dentro de su unidad de trabajo; la
sesión de UI no es fuente de verdad de permisos. Las rutas de devolución/cancelación aceptan
cualquier rol activo como operador, pero la autorización sensible (`authorizeSupervisor`) se
resuelve con un `ADMIN`/`SUPERVISOR` activo distinto o igual al operador según el PIN ingresado; un
cajero no puede autorizar por sí mismo.

### 5.3 Gestión administrativa de usuarios y credenciales (`ADMIN`)

- **Alta (`CreateUser`)**: valida rol `ADMIN`, PIN y nombre; si `password` viene presente valida
  formato y lo hashea con el mismo `PinHasher` (nunca ambos hashes se exponen); rechaza nombre
  duplicado sin distinguir mayúsculas/espacios (`findByName` normaliza `trim` +
  `toLocaleLowerCase('es-MX')`) con `USER_ALREADY_EXISTS`; guarda `active = true`,
  `failedPinAttempts = 0`, `lockedUntil = null`, `pinHash` y `passwordHash` (o `null` si no se
  envió contraseña) y audita `USER_CREATE` con nombre y rol.
- **Primer administrador (`CreateFirstAdmin`)**: equivalente a `CreateUser` pero sin actor y solo
  si no existe ningún usuario (guardia dentro de la unidad de trabajo; si ya hay usuarios
  `SETUP_ALREADY_COMPLETED`); acepta `password?` opcional; audita `USER_CREATE` con
  `{ name, role, bootstrap: true }`.
- **Edición (`UpdateUser`)**:
  - Actor `ADMIN`; objetivo existente (`USER_NOT_FOUND`).
  - Si el objetivo es el propio actor y se intenta `active = false` → `SELF_DEACTIVATION`.
  - Si el objetivo es un administrador activo que pierde la condición de administrador activo
    (cambio de rol o desactivación) y no queda otro administrador activo distinto →
    `LAST_ADMIN_REQUIRED`.
  - Si el nombre cambia, se verifica unicidad contra otros usuarios (`USER_ALREADY_EXISTS`).
  - Al desactivar, se limpian `lockedUntil = null` y `failedPinAttempts = 0`; reactivar
    (`active = true`) vuelve a habilitar el acceso con el PIN y la contraseña existentes.
  - No modifica `pinHash` ni `passwordHash`.
  - Audita `USER_UPDATE` con nombre, rol y estado.
- **Restablecer PIN (`ResetUserPin`)**: actor `ADMIN`; objetivo existente; valida formato; hashea
  el nuevo PIN antes de la unidad de trabajo; guarda `pinHash`, limpia `failedPinAttempts` y
  `lockedUntil`; audita `USER_PIN_RESET` con `detailsJson = null`. El PIN anterior deja de
  funcionar de inmediato. Puede aplicarse también a usuarios inactivos.
- **Restablecer contraseña (`ResetUserPassword`)**: actor `ADMIN`; objetivo existente en cualquier
  estado; valida formato con `passwordSchema` y `assertValidPasswordFormat` y hashea la nueva
  contraseña antes de abrir la unidad de trabajo; guarda `passwordHash` (crea la contraseña si el
  usuario no tenía), limpia `failedPinAttempts` y `lockedUntil`; audita `USER_PASSWORD_RESET` con
  `userId = actor.id`, `entityId = target.id` y `detailsJson = null`; no requiere conocer la
  contraseña anterior ni devuelve/audita secretos. El PIN actual no se modifica.
- La desactivación de un usuario invalida su acceso en el siguiente caso de uso que lo consulte
  como actor o autorizador (`USER_INACTIVE`), sin revertir ni cerrar automáticamente el turno de
  otros cajeros.

### 5.4 Autoservicio de credenciales (`ChangeOwnPin`, `ChangeOwnPassword`)

1. Validan con Zod (`changeOwnPinSchema`/`changeOwnPasswordSchema`) y validan formato del nuevo
   PIN/contraseña; calculan el hash del nuevo valor **antes** de abrir la unidad de trabajo para no
   prolongar la transacción (los errores de formato/Zod no escriben ni auditan).
2. Dentro de la unidad de trabajo leen al usuario por `userId`: inexistente → `USER_NOT_FOUND`;
   inactivo → `USER_INACTIVE`; bloqueo vigente → `USER_LOCKED` con `remainingSeconds`.
3. Verifican `currentPin` contra `pinHash` con el hasher:
   - **Fallo:** incrementan `failedPinAttempts` y, al 5.º, fijan bloqueo de 5 minutos y reinician
     el contador; persisten el cambio, auditan `USER_CREDENTIAL_CHANGE_FAILED` con
     `{ method: 'PIN' | 'PASSWORD', failedPinAttempts, lockedUntil }` (`userId`/`entityId` del
     usuario) y devuelven `USER_LOCKED` ("La cuenta quedó bloqueada por demasiados intentos." con
     `lockedUntil`) o `INVALID_PIN` ("El PIN actual no es correcto.") sin cambiar la credencial.
   - **Éxito:** `ChangeOwnPin` reemplaza `pinHash`; `ChangeOwnPassword` crea o rota
     `passwordHash` sin pedir la contraseña anterior. Ambos limpian `failedPinAttempts` y
     `lockedUntil`, auditan `USER_PIN_CHANGED` o `USER_PASSWORD_CHANGED` con `detailsJson = null`
     y devuelven el `User` actualizado. El valor anterior deja de servir de inmediato.
4. El bloqueo compartido con el login implica que los fallos aquí también bloquean el inicio de
   sesión de la cuenta.

### 5.5 Autorización de supervisor (`AuthorizeSupervisor`)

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
     intentos fallidos de PIN ya persistieron.
   - `ReturnSale`: exige motivo (3–300), líneas válidas y `authorizerUserId`/`authorizerPin`; llama
     a `AuthorizeSupervisor` antes de la transacción de devolución para que los intentos fallidos
     persistan; al registrar audita `SALE_RETURNED` con `authorizerUserId`, motivo, folio,
     importes, stock, pagos y movimiento de caja.
   - `CancelSale`: exige motivo (3–300 caracteres) y `authorizerUserId`/`authorizerPin`; llama a
     `AuthorizeSupervisor` antes de la transacción de cancelación para que los intentos fallidos
     persistan; al cancelar audita `SALE_CANCELLED` con `authorizerUserId`, `sourceShiftId`,
     `cancelledInShiftId`, tipo/id de movimiento de caja y detalle de stock/deuda/efectivo.

### 5.6 Devoluciones, búsqueda y cancelación entre turnos

- **`ReturnSale`**: el operador debe tener un turno `OPEN` propio (`SHIFT_NOT_OPEN` y validación de
  propiedad); la venta debe existir y estar `COMPLETED` (de cualquier turno, abierto o cerrado).
  Rechaza motivo fuera de 3–300, líneas vacías/repetidas/ajenas o cantidades inválidas
  (`INVALID_QUANTITY`, `RETURN_QUANTITY_EXCEEDED`), venta ya devuelta por completo
  (`SALE_FULLY_RETURNED`) y reembolso en efectivo superior al efectivo disponible calculado con
  `calculateExpectedCash` (`INSUFFICIENT_CASH`). Calcula el prorrateo por cantidad acumulada con
  BigInt/redondeo half-up en `computeSaleReturnLines` y el reparto de pagos con
  `allocateReturnPayments`; registra devolución e ítems/pagos `PENDING`; mueve Kardex `RETURN`
  (`referenceType: 'SALE_RETURN'`, `referenceId: returnId`) solo para productos con
  `trackInventory`; reduce la deuda del cliente por la porción `CREDIT`; si hay efectivo registra
  movimiento de caja `SALE_REFUND` (`referenceType: 'SALE_RETURN'`, `referenceId: returnId`);
  audita `SALE_RETURNED` y publica `sale.returned`. La matemática completa está en
  `specs/002-cash-shifts.md`.
- **`LookupSale`**: exige turno `OPEN` propio y `folio` entero positivo
  (`lookupSaleSchema { folio: int positivo <= 999_999_999, shiftId, userId }`); busca la venta con
  `sales.findByFolio(folio)` de cualquier turno (`SALE_NOT_FOUND` si no existe) y devuelve
  `{ sale, returns }` con las devoluciones registradas. Lo usan `ShiftSalesModal` y la búsqueda por
  folio para operar ventas de turnos cerrados/ajenos.
- **`CancelSale`**: el operador necesita turno `OPEN` propio; la venta debe existir y estar
  `COMPLETED` de cualquier turno. Si tiene devoluciones parciales se rechaza con
  `SALE_NOT_CANCELLABLE` ("La venta tiene devoluciones parciales; registra el resto como
  devolución en lugar de cancelarla."). En el mismo turno registra movimiento `SALE_CANCEL` con
  `referenceType: 'SALE'` y `cancelledInShiftId: null`; en otro turno registra `SALE_REFUND` con
  `referenceType: 'SALE'` y `cancelledInShiftId: currentShift.id` (siempre agrega el movimiento de
  caja aunque el reembolso en efectivo sea 0), conserva `sale.shiftId` original, revierte
  stock/deuda según corresponda y valida el efectivo disponible (`INSUFFICIENT_CASH`). Audita
  `SALE_CANCELLED` con `sourceShiftId`, `cancelledInShiftId`, `cashMovementType`,
  `cashMovementId` y el detalle de stock/deuda/efectivo.

### 5.7 Reactivaciones

- **`ReactivateProduct`**: solo `ADMIN` (`assertRole`); objetivo existente (`PRODUCT_NOT_FOUND`);
  actualiza `active = true`, `updatedAt = clock.now()` y `syncStatus = 'PENDING'`, persiste y
  audita `PRODUCT_REACTIVATE` con `{ name, sku }`. No modifica stock, precio, costo ni Kardex; un
  producto ya activo permanece activo y registra la actualización/auditoría. La UI expone
  **Reactivar** en Inventario para productos inactivos.
- **`ReactivateCustomer`**: `ADMIN` o `SUPERVISOR`; objetivo existente (`CUSTOMER_NOT_FOUND`);
  actualiza `active = true` y `updatedAt = clock.now()`, persiste y audita `CUSTOMER_REACTIVATE`
  con `{ name }`. Conserva `creditLimitCents`, deuda pendiente e historial de abonos/ventas; un
  cliente ya activo permanece activo y registra la actualización/auditoría. La UI expone
  **Reactivar** en Clientes para clientes inactivos.

### 5.8 Reglas de UI y sesión

- `App` muestra `SetupScreen` si `setupRequired`, `LoginScreen` mientras no haya usuario en
  `useSessionStore`, o el layout principal; al autenticar guarda el usuario y navega a **Caja**,
  luego hidrata `activeShift` con `shifts.findOpenByUserId(user.id)`.
- **Cerrar sesión** limpia `user`, `activeShift` y `lastActivityAt` (`signOut`), vacía carrito
  (`usePosStore.clearCart`) y resumen de turno (`resetShiftSummary`), y navega a **Caja**.
- **`LoginScreen`**: carga `ListLoginUsers`; si falla muestra "No se pudieron cargar los usuarios
  locales."; permite elegir usuario activo; por defecto el método es PIN con teclado numérico
  (`1-9`, limpiar, `0`, borrar; máx. 6 dígitos) o teclado físico (`#login-pin`), y si el usuario
  tiene `hasPassword` muestra un selector con `role="group"`/`aria-label="Método de acceso"` y
  botones “Usar PIN”/“Usar contraseña”; en modo contraseña muestra `#login-password`
  (`maxLength={128}`, `autoComplete="current-password"`), envía `AuthenticateUserWithPassword` y
  el botón “Entrar” se deshabilita con contraseña vacía o PIN con menos de 4 dígitos. Todo error
  limpia el PIN/contraseña capturados y muestra el mensaje de `AppError`; el prop `notice` (aviso
  de cierre por inactividad/desactivación) se muestra con `role="status"`.
- **`SetupScreen`**: campos `#setup-name`, `#setup-pin`, `#setup-pin-confirm` y sección
  “Contraseña (opcional)” con `#setup-password`, `#setup-password-confirm` y la pista “Mínimo 8
  caracteres, con al menos una letra y un número.”; valida coincidencia de PIN y de contraseña,
  solo envía `password` si se capturó alguno de los dos campos y el botón es “Crear
  administrador”.
- **`Sidebar`**: muestra **Caja**, **Inventario**, **Turnos**, **Clientes**, **Reportes** y
  **Ajustes** para todos los roles, **Usuarios** solo para `ADMIN`, y “Mi cuenta” (botón con
  `aria-label`/`title` “Mi cuenta”, visible en escritorio y móvil) que abre `AccountModal`.
  `UsersPage`, `ReportsPage` y `SettingsPage` muestran "Acceso restringido" si el rol de la sesión
  no tiene permiso.
- **`AccountModal`** (`ModalShell` con eyebrow “Seguridad personal” y título “Mi cuenta”):
  - Sección **Cambiar PIN**: campos “PIN actual”, “Nuevo PIN (4-6 dígitos)” y “Confirmar nuevo
    PIN”; valida 4–6 dígitos y coincidencia (“Los nuevos PIN no coinciden.”); botón “Actualizar
    PIN”; aviso de éxito “PIN actualizado correctamente.”; ejecuta `ChangeOwnPin`.
  - Sección **Contraseña de acceso**: consulta `hasPassword` con `ListLoginUsers`; campos “PIN
    actual para confirmar”, “Nueva contraseña” y “Confirmar contraseña”; valida política 8–128 con
    letra y número y coincidencia (“Las contraseñas no coinciden.”); botón “Crear contraseña” o
    “Cambiar contraseña”; avisos “Contraseña creada. Ya puedes iniciar sesión con ella.” o
    “Contraseña actualizada correctamente.”; ejecuta `ChangeOwnPassword` (sin pedir la contraseña
    anterior).
  - Nota visible: “Los intentos fallidos en estas operaciones cuentan para el bloqueo temporal de
    tu cuenta.”.
- **`UsersPage`** (solo `ADMIN`): lista todos los usuarios (incluidos inactivos), búsqueda con
  placeholder “Buscar usuario o rol”, badges de activos y administradores activos, estado
  `Activo` / `Bloqueado Ns` (con `title="Bloqueado hasta …"`) / `Inactivo` e intentos fallidos;
  columnas Usuario/Rol/Estado/Acciones. Acciones por fila con `title`: “Restablecer PIN”
  (`ResetUserPin`), “Restablecer contraseña” (`ResetUserPassword`), “Editar” (`UpdateUser`),
  “Desactivar”/“Reactivar” (deshabilitado para la propia cuenta; confirmación
  `¿Desactivar a "${name}"? No podrá iniciar sesión.`). Alta/edición en `ModalShell` con PIN
  inicial (4–6 dígitos) solo en alta y bloque “Contraseña (opcional)” con contraseña y
  confirmación; el modal de PIN pide nuevo PIN y confirmación; el modal
  `Restablecer contraseña de ${name}` pide “Nueva contraseña” y confirmación; ambos exigen
  coincidencia antes de llamar al caso de uso.
- **Sesión de UI (`session-store.ts`/`App.tsx`)**:
  - `setUser` sanitiza con `toSessionUser`, reinicia `activeShift` y fija `lastActivityAt` (o
    `null` si cierra); `refreshUser` sanitiza y conserva `activeShift` y `lastActivityAt`;
    `touchActivity` solo actualiza si hay usuario; `isInactive(now)` es
    `now - lastActivityAt >= SESSION_INACTIVITY_LIMIT_MS` (15 min); `signOut` limpia
    usuario/turno/`lastActivityAt` y deja `hydrated: true`; `requireSessionUser` lanza "No hay una
    sesión activa.".
  - `App` escucha `pointerdown`/`keydown`/`touchstart` y ejecuta `touchActivity`; un temporizador
    cada 15 s comprueba `isInactive()` y, si procede, cierra sesión con el aviso “Sesión cerrada
    automáticamente tras 15 minutos de inactividad.”.
  - Revalidación cada 60 s y en `focus`/`visibilitychange`: lee `users.findById(user.id)`; si no
    existe o está inactivo cierra sesión con el aviso “Tu cuenta fue desactivada. Vuelve a iniciar
    sesión con un usuario activo.”; si sigue activo llama `refreshUser` (conserva turno); si el
    rol dejó de ser `ADMIN` y el módulo actual es `users`, navega a `pos`; los errores
    transitorios de la consulta se ignoran.
- **`CashMovementModal`** para `WITHDRAWAL`/`EXPENSE` carga usuarios activos `ADMIN`/`SUPERVISOR`,
  exige selección y PIN de 4–6 dígitos para habilitar el envío, y muestra errores de autorización o
  bloqueo del caso de uso.
- **`CartPanel`/`PaymentModal`**: descuento manual por línea y global con atajos 5/10/15/20 % o
  importe, limitados al bruto disponible; `PaymentModal` exige seleccionar un
  supervisor/administrador activo e ingresar su PIN de 4–6 dígitos cuando hay descuento; muestra
  el total ya descontado y el error seguro si la autorización falla.
- **`ShiftSalesModal`** (desde **Turnos → Ventas del turno**): lista las ventas del turno con
  estado, total y motivo; al abrir una acción consulta `LookupSale` para obtener devoluciones y
  cantidades pendientes; permite “Buscar venta por folio (cualquier turno)” con botón “Buscar
  folio” y ofrece “Devolver productos”, “Cancelar venta” y “Volver”, con etiquetas “Motivo de
  cancelación”/“Motivo de devolución”, selector “Supervisor que autoriza”, campo “PIN del
  autorizador” y botones “Confirmar cancelación”/“Confirmar devolución”; conserva el botón “Cancelar
  venta” en la lista y muestra el error seguro del caso de uso. `ShiftPage` refresca el resumen y
  avisa “Devolución registrada en la venta #N por $X.XX.” al completar una devolución.
- **Inventario/Clientes**: `InventoryPage` muestra acciones de fila `Reactivar`/`title` para
  productos inactivos; `CustomersPage` muestra `Reactivar` para clientes inactivos.

---

## 6. Flujos

### 6.1 Inicio y cierre de sesión

1. Al abrir la app sin sesión ni usuarios, `SetupScreen` crea el primer administrador (nombre, PIN
   y contraseña opcional) con `CreateFirstAdmin` y guarda la sesión sanitizada.
2. En `LoginScreen`, el usuario se selecciona (se muestran solo activos; si tiene contraseña
   aparece el selector de método). Con PIN captura por teclado numérico o físico; con contraseña
   escribe en `#login-password`; envía con “Entrar”.
3. `AuthenticateUser` o `AuthenticateUserWithPassword` valida formato, estado, bloqueo y hash
   (compartiendo intentos). Si falla, la UI limpia el secreto, muestra el error y conserva los
   intentos/bloqueo persistidos.
4. Si es correcto, la UI guarda la sesión sanitizada (`toSessionUser`: `id`, `name`, `role`,
   `active`), navega a **Caja** y consulta el turno abierto del usuario. El temporizador de
   inactividad y la revalidación quedan activos.
5. Al cerrar sesión, la sesión local y el carrito se destruyen; los datos permanecen para el
   siguiente usuario. Si pasan 15 minutos sin actividad, o la revalidación detecta cuenta
   desactivada/inexistente, la sesión se cierra automáticamente con el aviso correspondiente en el
   login.

### 6.2 Administración de usuarios

1. Un administrador entra a **Usuarios** desde la barra lateral.
2. **Nuevo usuario** pide nombre, rol, PIN inicial y contraseña opcional con confirmación; al
   guardar se hashean los valores capturados (PIN y, si existe, contraseña) y se recarga la lista.
3. **Editar** permite cambiar nombre, rol y estado activo; los errores de dominio (nombre
   duplicado, autodesactivación, último administrador) se muestran en el modal.
4. **Desactivar/Reactivar** desde la fila: desactivar pide confirmación; reactivar ejecuta
   `UpdateUser` con `active = true`.
5. **Restablecer PIN** abre un modal con PIN nuevo y confirmación; exige coincidencia y formato
   válido antes de llamar a `ResetUserPin`.
6. **Restablecer contraseña** abre un modal con nueva contraseña y confirmación; valida política
   y coincidencia, llama a `ResetUserPassword` (no pide la anterior) y muestra el error seguro si
   falla.

### 6.3 Cuenta propia

1. El usuario abre **Mi cuenta** desde `Sidebar` y ve “Seguridad personal”.
2. En **Cambiar PIN** ingresa PIN actual, nuevo PIN y confirmación; la UI valida 4–6 dígitos y
   coincidencia y llama a `ChangeOwnPin`. Un PIN actual incorrecto muestra el error y cuenta para
   el bloqueo; el éxito muestra “PIN actualizado correctamente.”.
3. En **Contraseña de acceso** ingresa el PIN actual, la nueva contraseña y su confirmación; la UI
   valida la política 8–128 con letra y número y coincidencia y llama a `ChangeOwnPassword`. El
   botón dice “Crear contraseña” si aún no existía o “Cambiar contraseña” si ya existía; el éxito
   muestra el aviso correspondiente y habilita el login por contraseña.

### 6.4 Autorización en movimientos de caja, descuentos, devoluciones y cancelaciones

1. En **Turnos**, un usuario registra retiro o gasto; el modal muestra el bloque de autorización
   con supervisores/administradores activos y campo PIN. Al confirmar, `RegisterCashMovement`
   valida notas (gasto), autorización y luego propiedad del turno y efectivo disponible; un fallo
   de PIN no crea el movimiento, pero sí cuenta el intento.
2. En la UI de cobro, `CartPanel` captura el descuento manual por línea y el global;
   `PaymentModal` exige seleccionar un supervisor/administrador activo e ingresar su PIN de 4–6
   dígitos cuando el ticket tiene descuento; `CompleteSale` revalida, audita y no completa la
   venta si el PIN es incorrecto.
3. Desde **Turnos → Ventas del turno**, o buscando cualquier venta por folio, se abre el detalle
   de una venta: “Devolver productos” captura cantidades a devolver y motivo; “Cancelar venta”
   captura motivo; ambos exigen “Supervisor que autoriza” y “PIN del autorizador”. `ReturnSale` o
   `CancelSale` revalidan todo dentro de la transacción; si el efectivo en caja no alcanza para el
   reembolso se rechaza sin escribir.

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
Cuando se intenta crear otro usuario con nombre "  ana lópez "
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

### CA-15 — Inicio de sesión con contraseña opcional

```gherkin
Dado un administrador que crea un usuario con contraseña válida de 8–128 con letra y número
Cuando el usuario abre la pantalla de inicio
Entonces el directorio indica hasPassword = true sin exponer hashes
Y al elegir "Usar contraseña" e ingresar la contraseña correcta inicia sesión y se audita USER_LOGIN con method PASSWORD
Cuando ingresa una contraseña incorrecta o un usuario sin contraseña intenta ese método
Entonces se rechaza con INVALID_PASSWORD y el intento cuenta para el mismo bloqueo del PIN
Y al quinto fallo compartido la cuenta queda bloqueada con USER_LOCKED
Y una contraseña con formato inválido se rechaza con Zod antes de consultar la base
```

### CA-16 — Autocambio de PIN y contraseña

```gherkin
Dado un usuario activo autenticado
Cuando cambia su PIN ingresando el PIN actual correcto y un nuevo PIN válido
Entonces se guarda el nuevo hash, el PIN anterior deja de funcionar, se auditan USER_PIN_CHANGED y el nuevo PIN permite iniciar sesión
Cuando establece o cambia su contraseña con el PIN actual correcto y una contraseña válida
Entonces se guarda el nuevo hash, se audita USER_PASSWORD_CHANGED y puede iniciar sesión con ella
Cuando el PIN actual es incorrecto cinco veces en estas operaciones
Entonces cada fallo persiste y audita USER_CREDENTIAL_CHANGE_FAILED con el método correspondiente
Y al quinto fallo se rechaza con USER_LOCKED y no se modifica la credencial
```

### CA-17 — Restablecimiento administrativo de contraseña

```gherkin
Dado un administrador activo y un usuario sin contraseña o bloqueado
Cuando el administrador restablece la contraseña con una nueva válida
Entonces se guarda passwordHash, se limpian intentos y bloqueo y se audita USER_PASSWORD_RESET sin secretos
Y el usuario puede iniciar sesión con la nueva contraseña y su PIN no cambia
Cuando un supervisor o cajero intenta restablecerla
Entonces se rechaza con PERMISSION_DENIED
```

### CA-18 — Bloqueo por inactividad y revalidación de sesión

```gherkin
Dado un usuario con sesión activa y sin interacción durante 15 minutos
Cuando vence el temporizador de inactividad
Entonces la UI cierra sesión, limpia carrito y resumen y muestra el aviso de cierre automático en el login
Cuando la revalidación periódica o al recuperar foco detecta que la cuenta fue desactivada o eliminada
Entonces la UI cierra sesión con el aviso de cuenta desactivada
Cuando el usuario sigue activo
Entonces la UI actualiza su identidad sanitizada sin borrar el turno activo y, si perdió el rol ADMIN estando en Usuarios, navega a Caja
Y los fallos transitorios de revalidación no cierran la sesión
```

### CA-19 — Devoluciones y cancelación de ventas entre turnos

```gherkin
Dado un usuario con turno abierto propio y una venta COMPLETED de otro turno
Cuando registra una devolución parcial con líneas y cantidades válidas y autorización de supervisor/administrador
Entonces se crea la devolución con sus ítems/pagos, se mueve el Kardex RETURN con referenceType SALE_RETURN, se reduce la deuda de crédito, se registra SALE_REFUND si hay efectivo y se audita SALE_RETURNED
Y LookupSale por folio devuelve la venta y sus devoluciones solo desde un turno abierto propio
Cuando intenta cancelar una venta que ya tiene devoluciones parciales
Entonces se rechaza con SALE_NOT_CANCELLABLE sin modificar nada
Cuando cancela una venta de otro turno sin devoluciones
Entonces conserva sale.shiftId, registra SALE_REFUND con cancelledInShiftId del turno actual, revierte stock/deuda y audita SALE_CANCELLED
Y sin turno abierto propio o sin autorización válida se rechaza sin escribir
```

### CA-20 — Reactivaciones y unidad de línea

```gherkin
Dado un producto inactivo
Cuando un administrador ejecuta ReactivateProduct
Entonces el producto queda activo, con syncStatus PENDING y se audita PRODUCT_REACTIVATE
Y un supervisor o cajero se rechaza con PERMISSION_DENIED
Dado un cliente inactivo con límite, deuda e historial
Cuando un administrador o supervisor ejecuta ReactivateCustomer
Entonces el cliente queda activo y se audita CUSTOMER_REACTIVATE conservando límite, deuda e historial
Y un cajero se rechaza con PERMISSION_DENIED
Y las ventas nuevas persisten la unidad de cada línea en sale_items.unit (migración v2)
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
| `INVALID_PIN` | PIN incorrecto (menos de 5 intentos); en autocambio, "El PIN actual no es correcto." |
| `INVALID_PASSWORD` | Contraseña incorrecta o cuenta sin contraseña al usar el método de contraseña (menos de 5 intentos) |
| `USER_LOCKED` | Cuenta o autorizador bloqueado temporalmente; incluye `remainingSeconds` o `lockedUntil` |
| `INVALID_PIN_FORMAT` | PIN fuera de 4–6 dígitos en alta, restablecimiento o autocambio |
| `INVALID_PASSWORD_FORMAT` | Contraseña fuera de la política 8–128 con letra y número (defensa de dominio) |
| `USER_ALREADY_EXISTS` | Nombre duplicado sin distinguir mayúsculas ni espacios |
| `SELF_DEACTIVATION` | Un administrador intenta desactivar su propia cuenta |
| `LAST_ADMIN_REQUIRED` | La operación dejaría el sistema sin administradores activos |
| `SETUP_ALREADY_COMPLETED` | `CreateFirstAdmin` cuando ya existe algún usuario |
| `CASH_MOVEMENT_NOTES_REQUIRED` | Gasto sin motivo (ver `specs/002-cash-shifts.md`) |
| `SHIFT_NOT_OPEN`, `INSUFFICIENT_CASH`, `SALE_NOT_FOUND`, `SALE_NOT_CANCELLABLE`, `INVALID_QUANTITY`, `RETURN_QUANTITY_EXCEEDED`, `SALE_FULLY_RETURNED` | Reglas de turnos, devoluciones y cancelación (ver `specs/002-cash-shifts.md`) |
| `PRODUCT_NOT_FOUND` | Reactivación de producto inexistente (ver `specs/003-inventory.md`) |
| `CUSTOMER_NOT_FOUND` | Reactivación de cliente inexistente (ver `specs/004-customers-credit.md`) |
| `SALE_DISCOUNT_AUTHORIZED` (auditoría) | Acción de auditoría, no código de error |
| `USER_CREDENTIAL_CHANGE_FAILED` (auditoría) | Acción de auditoría de fallo de PIN actual en autocambio, no código de error |

Los errores de formato de nombre, rol, identificadores, contraseña o PIN distinto de 4–6 dígitos
se rechazan con `ZodError` antes de abrir la unidad de trabajo; `INVALID_PIN_FORMAT`/
`INVALID_PASSWORD_FORMAT` son la defensa de dominio. Los mensajes de error son estáticos y no
exponen hashes, secretos ni rutas internas.

---

## 9. Persistencia

- Tablas: **16** en la base SQLite (migraciones Drizzle `0000_great_blockbuster` y
  `0001_deep_scarecrow`; migración Rust v2). `users` conserva `id`, `name`, `pin_hash`,
  `password_hash`, `failed_pin_attempts`, `locked_until`, `role`, `active`, `created_at`,
  `updated_at`, `sync_status`; `audit_logs` es solo inserción.
- La columna `password_hash` (existente desde la migración v1) ahora se usa para el login y
  autoservicio de contraseña; no se requirió migración para usuarios. La migración v2
  (`0001_deep_scarecrow.sql`) agrega `sale_returns`, `sale_return_items`,
  `sale_return_payments`, `sale_items.unit` (default `PIECE`) y
  `sales.cancelled_in_shift_id` (FK nullable a `cash_shifts`), totalizando 16 tablas.
- Los intentos fallidos y autorizaciones se confirman en su propia unidad de trabajo para
  sobrevivir al rechazo de la operación que los motivó; en `ChangeOwnPin`/`ChangeOwnPassword` el
  fallo del PIN actual persiste intentos/bloqueo y auditoría, y éxito actualiza credencial y
  limpia bloqueo en la misma transacción.
- En memoria la unidad de trabajo serializa operaciones y revierte por snapshot; con `?demo=1`
  los usuarios/PIN/contraseñas/bloqueos se reinician al recargar. Los adaptadores Drizzle usan la
  sesión transaccional nativa de `specs/001-pos-checkout.md` y un `Clock` inyectado
  (`DrizzleCheckoutUnitOfWork(db, transactions?, clock?)`, con `SystemClock` en el composition
  root); las escrituras Drizzle no llaman a `new Date()` directamente.
- `CreateFirstAdmin` permite crear el primer administrador solo cuando no existe ningún usuario,
  con guardia dentro de la unidad de trabajo, hash PBKDF2 y auditoría `USER_CREATE`
  (`bootstrap: true`); la UI muestra `SetupScreen` antes del login si `setupRequired`. En modos
  persistentes la UI usa SQLite Wasm/OPFS (web) o SQLite nativo (Tauri), conservando usuarios,
  hashes, contraseñas y bloqueos al recargar; los fallos de backend no caen a memoria.

---

## 10. Pruebas

- `src/core/use-cases/users/users.test.ts` (21 pruebas):
  - Login PIN correcto con auditoría sin PIN; intentos fallidos, bloqueo al 5.º, rechazo durante
    bloqueo, expiración y limpieza al éxito; usuarios inactivos/inexistentes; formatos de PIN
    inválidos; login con contraseña opcional y auditoría sin exponerla; contraseña incorrecta o
    ausente compartiendo bloqueo con el PIN; validación de formato de contraseña; directorio de
    login solo con activos y sin hashes.
  - Alta solo por administrador con hashes PBKDF2; nombre duplicado case-insensitive y PIN
    inválido; autodesactivación y último administrador; desactivación con revocación y limpieza de
    bloqueo; nombres duplicados al editar y usuario inexistente; restablecimiento de PIN por
    administrador; restablecimiento administrativo de contraseña sin conocer la anterior;
    autocambio de PIN con PIN actual; autoservicio de contraseña con PIN actual y validación de
    formato.
  - Autorización de supervisor/administrador, rechazo a cajero, persistencia de intentos fallidos
    con bloqueo y rechazo de supervisor inactivo.
- `src/core/use-cases/users/create-first-admin.test.ts` (5 pruebas): bootstrap único, PIN/hash,
  contraseña opcional y rechazo cuando ya hay usuarios.
- `src/ui/store/session-store.test.ts` (5 pruebas): sanitización de `SessionUser` (sin `pinHash`,
  `passwordHash`, `hasPassword` ni bloqueo), `setUser` resistente a campos extra, limpieza de turno
  al iniciar/cerrar sesión, seguimiento de inactividad con reinicio en actividad y
  `refreshUser` que revalida identidad sin borrar el turno activo.
- Devoluciones/cancelación: `src/core/domain/returns.test.ts` (8 pruebas: mili-unidades,
  prorrateo acumulado BigInt/half-up, reparto proporcional/mayor residuo, reembolso por método,
  devolución total, sucesivas sin desviar centavos y reconciliación subtotal+impuestos=total);
  `src/core/use-cases/checkout/return-sale.test.ts` (8 pruebas: `LookupSale` con turno propio
  abierto, devolución parcial en efectivo con Kardex/caja/auditoría/evento, devoluciones sucesivas
  y bloqueo total, reembolso proporcional y reducción de crédito, venta inexistente/cancelada,
  cantidades/líneas/motivo/autorización inválidos, turno ajeno/cerrado/efectivo insuficiente y
  rollback); `src/core/use-cases/checkout/cancel-sale.test.ts` (12 pruebas: cancelación en
  efectivo, crédito, rechazos de autorización/motivo/venta cancelada/turno cerrado, cancelación de
  venta de otro turno con `SALE_REFUND` y `cancelledInShiftId`, venta mixta, bloqueo por
  devoluciones parciales, efectivo insuficiente, rollback y `ListShiftSales`).
- Autorización y turnos: `src/core/use-cases/checkout/complete-sale.test.ts` (21 pruebas) cubre
  descuentos manuales/globales, autorización con PIN, persistencia de fallos, idempotencia y
  crédito; `src/core/use-cases/shifts/shifts.test.ts` (9 pruebas) cubre retiros/gastos con PIN de
  supervisor, depósitos sin autorización y resumen conciliado; `src/core/domain/shift.test.ts` (5).
- Reactivaciones y persistencia: `src/core/use-cases/inventory/inventory.test.ts` (16 pruebas)
  incluye reactivación de producto solo `ADMIN`, inexistente y `syncStatus: 'PENDING'`;
  `src/core/use-cases/customers/customers.test.ts` (11 pruebas) incluye reactivación por
  `ADMIN`/`SUPERVISOR`, rechazo a cajero y conservación de límite/deuda/historial;
  `src/infrastructure/repositories/drizzle/drizzle-repositories.test.ts` (1 prueba) y la suite
  Rust verifican migración v2 y reloj inyectado.
- Suite completa (actualización 2026-12-19): **214 pruebas en verde en 23 archivos** (`npm test`),
  14 pruebas Rust (`cargo test --lib`), `npx tsc --noEmit`, `npm run build`, smoke Tauri de
  escritorio y revalidación nativa del respaldo v3/Ed25519 (73 aserciones) sobre el build Tauri
  debug actual.
- Smoke E2E web OPFS automatizado (`npm run test:e2e`, `scripts/e2e-smoke.mjs`): cubre respaldo
  v3/Ed25519/recuperación y persistencia; **no** cubre devoluciones parciales, reactivaciones,
  login con contraseña, comprobante de abono ni CSV. La revalidación nativa de escritorio del
  build v3/Ed25519 cubrió respaldo, `.sig`, código de recuperación, rechazos y restauración; la
  repetición manual de la validación SAF Android con ese build no está automatizada y queda como
  verificación manual opcional (la validación documentada corresponde al build v2/HMAC previo).

---

## 11. Riesgos

1. **Contraseña opcional acotada (actualizado 2026-12-18).** El login por contraseña existe para
   usuarios con `passwordHash` y comparte bloqueo con el PIN; la política exige 8–128 caracteres
   con letra y número, pero no exige cambio obligatorio, historial ni expiración, y no hay
   recuperación por correo (solo `ADMIN` restablece o el propio usuario con su PIN actual). Un
   usuario sin contraseña sigue entrando solo con PIN de 4–6 dígitos, cuya entropía es baja y
   depende del bloqueo temporal y PBKDF2 (120 000 iteraciones, sin política de PIN no trivial).
2. **Sesión de UI acotada (actualizado 2026-12-18).** `SessionUser` guarda solo
   `{ id, name, role, active }` (sin `pinHash`, `passwordHash`, `hasPassword`, intentos ni
   bloqueo). El auto-lock a los 15 minutos y la revalidación cada 60 s / en `focus`/`visibilitychange`
   reducen el riesgo de sesión obsoleta, pero no son revocación instantánea ni notificación push:
   entre revalidaciones la UI puede seguir mostrando módulos hasta que el siguiente caso de uso
   consulte la base (`USER_INACTIVE`/`PERMISSION_DENIED`). La sesión de UI no se persiste al
   recargar y con `?demo=1` o fallback sin OPFS se pierden los datos.
3. **Directorio de usuarios visible antes de autenticar.** `ListLoginUsers` expone nombres, roles y
   `hasPassword` de usuarios activos; es intencional para el login local, pero debe considerarse en
   despliegues compartidos.
4. **Bloqueo compartido y autoservicio.** Los fallos del PIN actual en **Mi cuenta** cuentan para
   el mismo bloqueo que el login; un usuario puede autobloquearse y requerir espera o
   restablecimiento administrativo. `ResetUserPassword` y `ResetUserPin` permiten a un `ADMIN`
   tomar una cuenta; deben protegerse las credenciales del administrador.
5. **Descuentos y autorizaciones.** `CartPanel` captura descuentos manuales por línea y global
   (atajos 5/10/15/20 % o importe) limitados al bruto; `PaymentModal` exige supervisor/administrador
   activo y PIN de 4–6 dígitos; `CompleteSale` revalida y audita. Un cajero no puede autorizar por
   sí mismo.
6. **Devoluciones y cancelación entre turnos (actualizado 2026-12-18).** `ReturnSale` permite
   devoluciones parciales por ítem de ventas `COMPLETED` de cualquier turno desde el turno abierto
   propio y con PIN de supervisor/administrador; `CancelSale` permite cancelar ventas completas de
   cualquier turno, bloquea si hay devoluciones parciales (`SALE_NOT_CANCELLABLE`) y registra
   `SALE_CANCEL`/`SALE_REFUND` según el turno. Quedan fuera: devolución de ventas canceladas o no
   completadas, edición de ventas canceladas y reembolsos por encima del efectivo disponible.
7. **Reactivaciones.** `ReactivateProduct` (`ADMIN`) y `ReactivateCustomer`
   (`ADMIN`/`SUPERVISOR`) devuelven la entidad al estado activo conservando stock/Kardex e
   historial; no restauran stock ni saldos por sí mismas. Llamarlas sobre una entidad ya activa
   mantiene el estado activo, actualiza `updatedAt` y audita.
8. **Atomicidad SQLite nativa verificada.** Los adaptadores Drizzle usan la sesión transaccional
   nativa de `specs/001-pos-checkout.md` y un `Clock` inyectado; `cargo test --lib` (14 pruebas)
   cubre migración idempotente, sesiones, rollback y respaldo. La UI usa persistencia SQLite en web
   (Wasm/OPFS) y Tauri, con memoria solo en `?demo=1` o fallback sin OPFS.
9. **Dependencia de WebCrypto y compatibilidad de datos.** `WebCryptoPinHasher` requiere
   `crypto.subtle` (contexto seguro o WebView con WebCrypto). Los respaldos legacy v1/v2 y la firma
   v1 siguen siendo legibles por retrocompatibilidad; los respaldos creados ahora son v3 con
   recuperación y firma Ed25519 v2 (ver `specs/006-reports-settings-backup.md`).
