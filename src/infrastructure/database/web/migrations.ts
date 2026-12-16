/**
 * Pure migration planning for the browser (Wasm/OPFS) database.
 *
 * The Rust native bridge owns migrations on Desktop/Mobile. The web build has
 * no native runtime, so it runs the same generated SQL once and records the
 * applied version in `PRAGMA user_version`.
 */

export interface SqlMigration {
  version: number;
  sql: string;
}

export interface MigrationPlan {
  statements: string[];
  /** Schema version after applying the plan. */
  version: number;
}

const STATEMENT_BREAKPOINT = '--> statement-breakpoint';

export function splitSqlStatements(sql: string): string[] {
  return sql
    .split(STATEMENT_BREAKPOINT)
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
}

/**
 * Decides which statements to run.
 *
 * A database created before version tracking (has tables but
 * `user_version = 0`) already contains the baseline schema, so the baseline is
 * marked as applied instead of re-created.
 */
export function planMigrations(
  appliedVersion: number,
  hasTables: boolean,
  migrations: readonly SqlMigration[],
): MigrationPlan {
  const pending = [...migrations]
    .filter((migration) => migration.version > appliedVersion)
    .sort((left, right) => left.version - right.version);

  if (pending.length === 0) {
    return { statements: [], version: appliedVersion };
  }

  const baselineAlreadyPresent =
    appliedVersion === 0 && hasTables && pending[0]?.version === 1;

  const effective = baselineAlreadyPresent ? pending.slice(1) : pending;

  return {
    statements: effective.flatMap((migration) => splitSqlStatements(migration.sql)),
    version: pending[pending.length - 1]?.version ?? appliedVersion,
  };
}
