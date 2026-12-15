import { describe, expect, it } from 'vitest';
import { planMigrations, splitSqlStatements } from './migrations';

const BASELINE = {
  version: 1,
  sql: 'CREATE TABLE users (id text);--> statement-breakpoint\nCREATE TABLE sales (id text);',
};
const SECOND = {
  version: 2,
  sql: 'ALTER TABLE users ADD COLUMN active integer;',
};

describe('splitSqlStatements', () => {
  it('separa por el marcador de drizzle-kit y descarta vacíos', () => {
    expect(splitSqlStatements('A;--> statement-breakpoint\nB;')).toEqual(['A;', 'B;']);
    expect(splitSqlStatements('   ')).toEqual([]);
    expect(splitSqlStatements('A;--> statement-breakpoint--> statement-breakpoint')).toEqual(['A;']);
  });
});

describe('planMigrations', () => {
  it('aplica todas las migraciones en una base nueva', () => {
    const plan = planMigrations(0, false, [SECOND, BASELINE]);

    expect(plan.version).toBe(2);
    expect(plan.statements).toEqual([
      'CREATE TABLE users (id text);',
      'CREATE TABLE sales (id text);',
      'ALTER TABLE users ADD COLUMN active integer;',
    ]);
  });

  it('no repite el baseline en una base heredada con tablas y user_version 0', () => {
    const plan = planMigrations(0, true, [BASELINE]);

    expect(plan).toEqual({ statements: [], version: 1 });
  });

  it('aplica solo las migraciones posteriores al baseline heredado', () => {
    const plan = planMigrations(0, true, [BASELINE, SECOND]);

    expect(plan.version).toBe(2);
    expect(plan.statements).toEqual(['ALTER TABLE users ADD COLUMN active integer;']);
  });

  it('no hace nada cuando la versión ya está aplicada', () => {
    expect(planMigrations(2, true, [BASELINE, SECOND])).toEqual({ statements: [], version: 2 });
  });
});
