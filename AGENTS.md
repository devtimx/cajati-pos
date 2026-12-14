# AGENTS.md — CajaTi POS (by DevTiMx)

Engineering rules and execution standards for AI coding agents working on **CajaTi POS** (`devtimx/cajati-pos`).
**Baseline Stack:** React 19 + TypeScript + Tauri v2 + Drizzle ORM + SQLite (Local-First, Desktop/Mobile/Web), designed for hexagonal extensibility toward future remote backends.

---

## 1. Source of Truth
Before writing code, read the assigned Task and all linked Specs (`specs/`), ADRs, RFCs, and `cajati-pos-sdd-spec.md`.
- **Priority order:** Approved Spec / Task acceptance criteria → ADR → Architecture standards → `AGENTS.md` → Current Context7 documentation → Existing repository conventions.
- Never silently resolve contradictions between documents or requirements; stop and report them as a blocker.

## 2. Preserve Project Documentation
Never delete, weaken, or rewrite original specifications or ADRs merely to fit a convenient implementation.
- Approved Specs and ADRs are immutable during implementation tasks unless explicitly authorized.
- Preserve historical architectural decisions; propose structural or contract changes through a new Spec revision or ADR.

## 3. Context7 MCP
Consult Context7 before version-sensitive work involving **React, TypeScript, Tauri v2 (`@tauri-apps/api`, `@tauri-apps/plugin-sql`, `@tauri-apps/plugin-fs`), Drizzle ORM, SQLite Wasm, Zod, Vitest, Tailwind CSS**, or external libraries.
- Prefer documentation matching pinned versions in `package.json` and `Cargo.toml`.
- Do not rely solely on pretrained knowledge or blindly copy snippets.
- Context7 informs implementation details but never overrides **CajaTi POS** Specs or ADRs.
- Report material version-dependent documentation consulted in the Completion Report.

## 4. Clean & Hexagonal Architecture
Keep dependency direction strictly inward toward `src/core`:
- **Domain & Use Cases (`src/core`):** Must remain 100% agnostic to React, Tauri, Drizzle, SQLite, browser APIs, and HTTP transport. It must be portable to a future backend without modification.
- **Ports (`src/core/ports`):** Define repository, hardware (ESC/POS printers, scales), clock/ID generators, and sync contracts.
- **Adapters (`src/infrastructure`):** Implement Ports using Drizzle ORM (`tauri-plugin-sql` or `sqlite-wasm`), Tauri plugins, or future HTTP/Sync clients.
- **Presentation (`src/ui`):** React components and hooks coordinate UI state and invoke Use Cases; zero SQL queries or tax/financial formulas inside components.
- **Capability Boundaries:** Respect module ownership (`pos`, `inventory`, `cash-shifts`, `customers`, `users`). Never bypass another module's repository/service to mutate its tables directly.
- Preserve the Local-First Modular Monolith baseline unless an ADR authorizes a distributed or backend split.

## 5. SOLID Principles
Apply SOLID pragmatically:
- Single Responsibility for use cases, hooks, and UI components.
- Open/Closed via the internal `EventBus` and Port adapters (enabling CFDI 4.0, payment terminals, or cloud sync plugins without modifying core checkout logic).
- Liskov Substitution across local (`TauriSqlite`, `WebWasmSqlite`) and future remote (`HttpApi`) repository implementations.
- Focused, capability-specific Port interfaces and Dependency Inversion at the composition root.
- Do not introduce speculative abstractions or wrapper layers merely to claim SOLID compliance.

## 6. Design Patterns
Use design patterns only to solve demonstrated architectural problems. Preferred patterns in **CajaTi POS**:
- **Ports & Adapters (Hexagonal)** & **Repository** for storage/platform portability.
- **Strategy** for Mexican tax rules (IVA 16%/0%/Exempt, IEPS rate vs. fixed quota) and payment methods (Cash, Card, SPEI, Vouchers, Credit, Mixed).
- **Adapter** for thermal printers (58mm/80mm ESC/POS), barcode scanners, and Tauri vs. Web SQLite drivers.
- **Domain Events (`EventBus`)** for decoupled post-sale hooks (`onSaleCompleted`, `onLowStock`).
- **Transactional Outbox / Idempotent Inbox** when implementing Phase 3+ cloud synchronization.
- Avoid pattern-driven overengineering.

## 7. Security (Local-First & Extensible)
Treat security as a core functional requirement. Review changes against OWASP Top 10 and OWASP Mobile/Desktop guidelines:
- Validate all untrusted inputs at boundaries using shared **Zod** schemas (barcodes, CSV imports, manual discounts, PINs, Tauri IPC payloads).
- Use parameterized queries exclusively via Drizzle ORM; never concatenate raw SQL strings.
- Enforce role-based authorization (`ADMIN`, `SUPERVISOR`, `CASHIER`) inside Use Cases, never solely by hiding UI buttons.
- Preserve store/branch (`branch_id` / `tenant_id`) isolation readiness in schemas and queries.
- Apply least privilege in Tauri v2 capabilities (`src-tauri/capabilities/`): grant only required filesystem and SQL permissions.
- Never commit secrets, PAC credentials, or signing keys; never log PINs, password hashes, tokens, or sensitive customer fiscal data.
- Hash user PINs and passwords using approved cryptographic libraries (Argon2id / bcrypt / WebCrypto PBKDF2); never implement custom cryptography.
- Fail safely without leaking internal stack traces or database paths to end-user receipts or error dialogs.
- Audit security-sensitive actions (sale cancellations, manual discounts, cash drops, shift closures, PIN overrides, DB backup/restore).

## 8. Identity, PIN Access & Offline Sessions
Local identity and supervisor overrides are security-critical:
- Revoking or deactivating a user must take effect immediately without affecting other active cashiers.
- Supervisor PIN overrides for sensitive actions (voiding an item, applying a discount, opening cash drawer) must validate the authorizer's active role and record an audit trail without replacing the active shift's cashier session.
- Enforce rate limiting / cooldown lockouts on consecutive failed PIN attempts.
- When extending to Phase 3+ remote authentication: store refresh tokens only as hashes, rotate refresh tokens atomically with reuse detection, prioritize security revocation events over normal sync backlogs, and preserve Offline Authorization Lease behavior.
- Identity and authorization changes require negative and concurrency tests.

## 9. SQLite, Drizzle ORM & Financial Data Integrity
- **Immutable Migrations:** Always generate schema changes via `drizzle-kit`; never edit already-released migration files.
- **Identifiers & Timestamps:** Use UUIDv7 (time-ordered) for all synchronizable entities (`sales`, `sale_items`, `inventory_movements`, `cash_shifts`) and UTC epoch/ISO timestamps.
- **Monetary Precision:** Store all currency amounts as **integers in centavos** (`integer`, e.g., `$15.50 MXN` = `1550`). **Never use floating-point (`real`/`number` decimals) for money or tax totals.** Use integer rounding rules consistently for IVA/IEPS calculations.
- **Transactions & Idempotency:** Wrap multi-step operations (sale creation + payment records + inventory ledger entries + customer debt update) in a single atomic SQLite transaction (`db.transaction`). Enforce idempotency keys on sale completion to prevent duplicate tickets on double-clicks or UI retries.
- Make foreign keys, `NOT NULL` constraints, and default values explicit.

## 10. Inventory Ledger & Sync Readiness
- **Ledger is Authoritative:** Inventory Kardex movements (`IN_PURCHASE`, `OUT_SALE`, `ADJUSTMENT`, `RETURN`) are the single source of truth. Current `stock` on `products` is a derived projection updated atomically with the ledger entry.
- **Sync Rules:** Never synchronize mutable stock totals as authoritative state in future multi-register/cloud sync; synchronize immutable ledger movements and sales events.
- Track `syncStatus` (`LOCAL`, `PENDING`, `SYNCED`) and outbox checkpoints reliably so future sync workers are idempotent, duplicate-safe, and restart-safe.
- Ensure backup/restore operations of `cajati.sqlite` verify database integrity (`PRAGMA integrity_check`) before replacing active data.

## 11. Contracts & Extensibility Boundaries (Local & Future API)
- Keep `src/core` DTOs, Zod schemas, and application error codes stable and transport-agnostic so they map cleanly to future `/api/v1` REST/OpenAPI endpoints and RFC 9457 Problem Details.
- Use stable, documented application error codes (e.g., `INSUFFICIENT_STOCK`, `SHIFT_NOT_OPEN`, `INVALID_SUPERVISOR_PIN`, `PAYMENT_AMOUNT_MISMATCH`).
- Do not introduce silent breaking changes to internal `EventBus` payloads, local storage schemas, or CSV import/export formats.

## 12. React, TypeScript & Tauri Frontend
- **Strict TypeScript:** Avoid `any`; derive types from Drizzle schemas (`$inferSelect`, `$inferInsert`) and Zod schemas (`z.infer`).
- **State Management:** Prefer local component state and lightweight stores (Zustand) or query caches (TanStack Query) scoped cleanly to features. Do not introduce heavy global state libraries without an approved ADR.
- **Platform Abstraction:** Isolate Tauri-specific calls (`@tauri-apps/plugin-sql`, `@tauri-apps/plugin-fs`, native printing) behind `src/infrastructure/` adapters so the app runs seamlessly across Desktop, Mobile, and Web builds.
- **POS Ergonomics:** Preserve keyboard shortcuts (`F1`–`F12`, `ESC`, barcode scanner Enter-key capture) alongside touch-friendly mobile/tablet layouts. UI role checks never replace Use Case authorization.

## 13. Code Quality
- Prefer simple, readable, explicit code over clever abstractions.
- Keep functions, hooks, and components focused on a single concern.
- Avoid duplicated tax/discount/subtotal logic—centralize all financial math in `src/core/domain`.
- Follow project linter/formatter rules (ESLint, Prettier, TypeScript strict mode).
- Comments must explain *why* (e.g., SAT rounding rules, SQLite Wasm OPFS locking behavior), never *what* the code obviously does.
- Do not leave unexplained `TODO` or `FIXME` markers.

## 14. Testing
No Task is complete without automated tests:
- **Core Domain & Use Cases (`Vitest`):** Test all business logic using fast in-memory repositories without requiring Tauri or DOM overhead.
- **Required Coverage:** Happy path, Mexican tax calculations (IVA 16%/0%/Exempt + IEPS edge cases, bulk weight quantities, mixed payments), Zod validation failures, role/PIN authorization & negative security cases, idempotent sale submission, atomic transaction rollback on failure, and SQLite migration/persistence behavior.
- Never delete, skip, or weaken a failing test merely to make CI green.

## 15. Agent Scope
- Implement strictly the assigned Task.
- Do not broaden scope, alter architecture implicitly, rename public contracts/tables casually, refactor unrelated modules, or invent unrequested features.
- If prerequisite work or an architectural decision is missing, stop and raise a clear blocker or follow-up Task.

## 16. Completion Report
Every completed Task must include a concise structured report covering:
1. **Task / Spec Reference**
2. **Files Created / Modified**
3. **Architecture & Patterns Applied**
4. **Context7 Documentation & Versions Consulted**
5. **Tests Added & Execution Results**
6. **Security & Financial Integrity Considerations**
7. **Database / Migration Impact**
8. **Offline / Multi-Platform / Sync Readiness Impact**
9. **Remaining Risks or Follow-Up Tasks**

## 17. Definition of Done
A Task is Done only when:
- All Spec acceptance criteria are met.
- Hexagonal dependency rules and `AGENTS.md` standards are respected.
- All unit, integration, and negative security tests pass.
- Financial calculations use integer centavos with verified rounding.
- Drizzle migrations and Zod contracts are valid and consistent.
- Documentation/traceability is current without unauthorized edits.
- When uncertain, preserve the approved architecture and request a decision rather than inventing one.

## 18. ui-ux-pro-max MCP
Use **ui-ux-pro-max MCP** for UI/UX creation, design systems, and layout refinement, ensuring high contrast, fast touch/keyboard POS ergonomics, and responsive adaptation across Desktop, Tablet, and Mobile viewports.
