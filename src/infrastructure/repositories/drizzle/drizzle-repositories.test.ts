import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDrizzleProxy, type TauriSqlDatabase } from '../../database/client';
import migrationSql from '../../database/migrations/0000_great_blockbuster.sql?raw';
import { splitSqlStatements } from '../../database/web/migrations';
import { DrizzleProductRepository } from './drizzle-repositories';

/**
 * Mirrors the real Tauri/Web adapters: rows travel as objects keyed by column
 * label, so duplicate labels in a join collapse and the last value wins.
 */
function createNodeSqliteDatabase(sqlite: DatabaseSync): TauriSqlDatabase {
  return {
    async select<T>(query: string, bindValues: unknown[] = []): Promise<T> {
      return sqlite
        .prepare(query)
        .all(...(bindValues as SQLInputValue[])) as unknown as T;
    },
    async execute(query: string, bindValues: unknown[] = []) {
      const result = sqlite.prepare(query).run(...(bindValues as SQLInputValue[]));
      return { rowsAffected: Number(result.changes) };
    },
  };
}

describe('DrizzleProductRepository category join', () => {
  let sqlite: DatabaseSync;
  let repository: DrizzleProductRepository;

  beforeEach(() => {
    sqlite = new DatabaseSync(':memory:');
    sqlite.exec('PRAGMA foreign_keys = ON');
    for (const statement of splitSqlStatements(migrationSql)) {
      sqlite.exec(statement);
    }

    sqlite
      .prepare(
        'insert into categories (id, name, color, created_at, updated_at) values (?, ?, ?, ?, ?)',
      )
      .run('cat-bebidas', 'Bebidas', '#38bdf8', 1, 1);
    sqlite
      .prepare(
        `insert into products (
          id, barcode, sku, name, category_id, unit, cost_cents, price_cents,
          tax_iva_basis_points, tax_ieps_basis_points, tax_ieps_fixed_cents_per_unit,
          prices_include_tax, sat_product_key, sat_unit_key, stock, min_stock,
          track_inventory, active, created_at, updated_at, sync_status
        ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        'prod-refresco',
        '7501055300075',
        'REF-600',
        'Refresco Cola 600ml',
        'cat-bebidas',
        'PIECE',
        1_000,
        1_800,
        1_600,
        0,
        0,
        1,
        '01010101',
        'H87',
        12,
        5,
        1,
        1,
        1,
        1,
        'PENDING',
      );

    repository = new DrizzleProductRepository(
      createDrizzleProxy(createNodeSqliteDatabase(sqlite)),
    );
  });

  afterEach(() => {
    sqlite.close();
  });

  it('keeps the product name separate from the joined category name in every product query', async () => {
    const [listed] = await repository.listAll();
    expect(listed).toMatchObject({
      name: 'Refresco Cola 600ml',
      categoryName: 'Bebidas',
      sku: 'REF-600',
    });

    const found = await repository.findById('prod-refresco');
    expect(found).toMatchObject({
      name: 'Refresco Cola 600ml',
      categoryName: 'Bebidas',
    });

    const byIds = await repository.findByIds(['prod-refresco']);
    expect(byIds).toHaveLength(1);
    expect(byIds[0]).toMatchObject({
      name: 'Refresco Cola 600ml',
      categoryName: 'Bebidas',
    });

    const searched = await repository.search({ text: 'Refresco' });
    expect(searched).toHaveLength(1);
    expect(searched[0]).toMatchObject({
      name: 'Refresco Cola 600ml',
      categoryName: 'Bebidas',
    });
  });
});
