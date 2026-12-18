//! Schema migrations owned by the native Rust pool.
//!
//! Desktop/Mobile migrations use the same embedded initial schema as the web
//! build. They are recorded in a `_sqlx_migrations` table compatible with the
//! shape previously written by `tauri-plugin-sql`, so existing installations
//! are recognized as already migrated instead of re-running DDL.

use sqlx::SqlitePool;

const INITIAL_SCHEMA: &str = include_str!("../../migrations/0000_initial.sql");
const SALE_RETURNS_SCHEMA: &str = include_str!("../../migrations/0001_sale_returns.sql");
const STATEMENT_BREAKPOINT: &str = "--> statement-breakpoint";
const INITIAL_VERSION: i64 = 1;
const SALE_RETURNS_VERSION: i64 = 2;

async fn is_applied(pool: &SqlitePool, version: i64) -> Result<bool, String> {
    let applied: Option<i64> =
        sqlx::query_scalar("SELECT version FROM _sqlx_migrations WHERE version = ? AND success = 1")
            .bind(version)
            .fetch_optional(pool)
            .await
            .map_err(|error| format!("DATABASE_MIGRATION_FAILED: {error}"))?;
    Ok(applied.is_some())
}

async fn record_migration(
    pool: &SqlitePool,
    version: i64,
    description: &str,
    script: &str,
) -> Result<(), String> {
    sqlx::query(
        "INSERT OR REPLACE INTO _sqlx_migrations
            (version, description, installed_on, success, checksum, execution_time)
         VALUES (?, ?, CURRENT_TIMESTAMP, 1, ?, 0)",
    )
    .bind(version)
    .bind(description)
    .bind(script.as_bytes())
    .execute(pool)
    .await
    .map_err(|error| format!("DATABASE_MIGRATION_FAILED: {error}"))?;
    Ok(())
}

async fn execute_script(pool: &SqlitePool, script: &str) -> Result<(), String> {
    let mut transaction = pool
        .begin()
        .await
        .map_err(|error| format!("DATABASE_MIGRATION_FAILED: {error}"))?;
    for statement in script.split(STATEMENT_BREAKPOINT) {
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
    Ok(())
}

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

    if !is_applied(pool, INITIAL_VERSION).await? {
        // A database created before this bridge (or partially reused) may already
        // contain the app tables without a migration row. Treat that as baseline
        // only when the core `users` table exists; otherwise apply the schema in
        // a single transaction so a failure leaves no half-created tables.
        let has_users: Option<String> = sqlx::query_scalar(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'users'",
        )
        .fetch_optional(pool)
        .await
        .map_err(|error| format!("DATABASE_MIGRATION_FAILED: {error}"))?;
        if has_users.is_none() {
            execute_script(pool, INITIAL_SCHEMA).await?;
        }
        record_migration(pool, INITIAL_VERSION, "initial_schema", INITIAL_SCHEMA).await?;
    }

    if !is_applied(pool, SALE_RETURNS_VERSION).await? {
        execute_script(pool, SALE_RETURNS_SCHEMA).await?;
        record_migration(
            pool,
            SALE_RETURNS_VERSION,
            "sale_returns_and_sale_unit",
            SALE_RETURNS_SCHEMA,
        )
        .await?;
    }

    Ok(())
}
