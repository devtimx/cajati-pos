//! Schema migrations owned by the native Rust pool.
//!
//! Desktop/Mobile migrations use the same embedded initial schema as the web
//! build. They are recorded in a `_sqlx_migrations` table compatible with the
//! shape previously written by `tauri-plugin-sql`, so existing installations
//! are recognized as already migrated instead of re-running DDL.

use sqlx::SqlitePool;

const INITIAL_SCHEMA: &str = include_str!("../../migrations/0000_initial.sql");
const STATEMENT_BREAKPOINT: &str = "--> statement-breakpoint";
const INITIAL_VERSION: i64 = 1;

pub(super) async fn run(pool: &SqlitePool) -> Result<(), String> {
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS _sqlx_migrations (
            version BIGINT PRIMARY KEY,
            description TEXT NOT NULL,
            installed_on TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            success BOOLEAN NOT NULL,
            checksum BLOB NOT NULL,
            execution_time BIGINT NOT NULL
        )",
    )
    .execute(pool)
    .await
    .map_err(|error| format!("DATABASE_MIGRATION_FAILED: {error}"))?;

    let applied: Option<i64> =
        sqlx::query_scalar("SELECT version FROM _sqlx_migrations WHERE version = ? AND success = 1")
            .bind(INITIAL_VERSION)
            .fetch_optional(pool)
            .await
            .map_err(|error| format!("DATABASE_MIGRATION_FAILED: {error}"))?;
    if applied.is_some() {
        return Ok(());
    }

    // A database created before this bridge (or partially reused) may already
    // contain the app tables without a migration row. Treat that as baseline
    // only when the core `users` table exists; otherwise apply the schema in a
    // single transaction so a failure leaves no half-created tables.
    let has_users: Option<String> =
        sqlx::query_scalar("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'users'")
            .fetch_optional(pool)
            .await
            .map_err(|error| format!("DATABASE_MIGRATION_FAILED: {error}"))?;
    if has_users.is_none() {
        let mut transaction = pool
            .begin()
            .await
            .map_err(|error| format!("DATABASE_MIGRATION_FAILED: {error}"))?;
        for statement in INITIAL_SCHEMA.split(STATEMENT_BREAKPOINT) {
            let statement = statement.trim();
            if statement.is_empty() {
                continue;
            }
            sqlx::query(statement)
                .execute(&mut *transaction)
                .await
                .map_err(|error| format!("DATABASE_MIGRATION_FAILED: {error}"))?;
        }
        transaction
            .commit()
            .await
            .map_err(|error| format!("DATABASE_MIGRATION_FAILED: {error}"))?;
    }

    sqlx::query(
        "INSERT OR REPLACE INTO _sqlx_migrations
            (version, description, installed_on, success, checksum, execution_time)
         VALUES (?, 'initial_schema', CURRENT_TIMESTAMP, 1, ?, 0)",
    )
    .bind(INITIAL_VERSION)
    .bind(INITIAL_SCHEMA.as_bytes())
    .execute(pool)
    .await
    .map_err(|error| format!("DATABASE_MIGRATION_FAILED: {error}"))?;

    Ok(())
}
