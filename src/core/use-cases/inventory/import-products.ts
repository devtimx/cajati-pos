import type { InventoryMovement, Product } from '../../domain/entities';
import { AppError } from '../../domain/errors';
import { assertRole } from '../../domain/authorization';
import { parseProductCsv, type ProductCsvRow } from '../../domain/product-csv';
import type { CheckoutRepositories, CheckoutUnitOfWork } from '../../ports/repositories';
import type { Clock, IdGenerator } from '../../ports/system';
import { importProductsSchema, type ImportProductsRequest } from '../../validators/inventory';
import { findProductByIdentity, resolveCategory } from './product-helpers';

export interface ImportProductsDependencies {
  unitOfWork: CheckoutUnitOfWork;
  clock: Clock;
  idGenerator: IdGenerator;
}

export interface ImportProductsResult {
  created: number;
  updated: number;
  totalRows: number;
}

interface CategoryCache {
  get(name: string | null): Promise<{ id: string; name: string } | null>;
}

function createCategoryCache(
  repositories: CheckoutRepositories,
  idGenerator: IdGenerator,
): CategoryCache {
  const cache = new Map<string, { id: string; name: string } | null>();
  return {
    async get(name) {
      const key = name?.trim().toLocaleLowerCase('es-MX') ?? '';
      if (!cache.has(key)) {
        cache.set(key, await resolveCategory(repositories, name ?? undefined, idGenerator));
      }
      return cache.get(key) ?? null;
    },
  };
}

function productFromRow(
  row: ProductCsvRow,
  base: Pick<Product, 'id' | 'stock' | 'active'> | null,
  now: Date,
  idGenerator: IdGenerator,
  category: { id: string; name: string } | null,
): Product {
  return {
    id: base?.id ?? idGenerator.newId(),
    barcode: row.barcode,
    sku: row.sku,
    name: row.name,
    categoryId: category?.id ?? null,
    categoryName: category?.name ?? null,
    unit: row.unit,
    costCents: row.costCents,
    priceCents: row.priceCents,
    wholesalePriceCents: row.wholesalePriceCents,
    wholesaleMinQty: row.wholesaleMinQty,
    taxIvaBasisPoints: row.taxIvaBasisPoints,
    taxIepsBasisPoints: row.taxIepsBasisPoints,
    taxIepsFixedCentsPerUnit: row.taxIepsFixedCentsPerUnit,
    pricesIncludeTax: true,
    satProductKey: row.satProductKey,
    satUnitKey: row.satUnitKey,
    stock: base?.stock ?? 0,
    minStock: row.minStock,
    trackInventory: row.trackInventory,
    active: base?.active ?? true,
    updatedAt: now,
    syncStatus: 'PENDING',
  };
}

export class ImportProducts {
  constructor(private readonly dependencies: ImportProductsDependencies) {}

  async execute(rawRequest: ImportProductsRequest): Promise<ImportProductsResult> {
    const input = importProductsSchema.parse(rawRequest);

    return this.dependencies.unitOfWork.run(async (repositories) => {
      const actor = await repositories.users.findById(input.actorUserId);
      assertRole(actor, ['ADMIN'], {
        action: 'importar productos',
        actorUserId: input.actorUserId,
      });

      const parsed = parseProductCsv(input.csv);
      if (parsed.errors.length > 0) {
        throw new AppError(
          'INVALID_CSV',
          `El CSV tiene ${parsed.errors.length} error(es). Corrige las filas antes de importar.`,
          { errors: parsed.errors.slice(0, 8) },
        );
      }
      if (parsed.rows.length === 0) {
        throw new AppError('INVALID_CSV', 'El CSV no contiene productos para importar.');
      }

      const seen = new Map<string, number>();
      for (const [index, row] of parsed.rows.entries()) {
        for (const identity of [row.sku, row.barcode].filter(Boolean) as string[]) {
          const key = identity.toLocaleLowerCase('es-MX');
          if (seen.has(key)) {
            throw new AppError(
              'INVALID_CSV',
              `El SKU o código "${identity}" se repite en las filas ${seen.get(key)} y ${index + 2}.`,
              { identity },
            );
          }
          seen.set(key, index + 2);
        }
      }

      const now = this.dependencies.clock.now();
      const categories = createCategoryCache(repositories, this.dependencies.idGenerator);
      let created = 0;
      let updated = 0;
      const movements: InventoryMovement[] = [];

      for (const row of parsed.rows) {
        const products = await repositories.products.listAll();
        const existing = findProductByIdentity(products, {
          barcode: row.barcode,
          sku: row.sku,
        });
        const category = await categories.get(row.categoryName);
        const product = productFromRow(row, existing, now, this.dependencies.idGenerator, category);

        if (existing) {
          await repositories.products.update(product);
          updated += 1;
        } else {
          await repositories.products.save(product);
          created += 1;
        }

        const delta = row.stock - (existing?.stock ?? 0);
        if (Math.abs(delta) > 0.000_001) {
          const type = delta > 0 ? 'IN_PURCHASE' : 'ADJUSTMENT';
          movements.push({
            id: this.dependencies.idGenerator.newId(),
            productId: product.id,
            type,
            quantity: delta,
            unitCostCents: row.costCents,
            referenceType: 'IMPORT',
            referenceId: null,
            notes: 'Importación CSV',
            createdAt: now,
            syncStatus: 'PENDING',
          });
        }
      }

      if (movements.length > 0) {
        await repositories.inventory.applyMovements(movements);
      }

      await repositories.auditLogs.append({
        id: this.dependencies.idGenerator.newId(),
        userId: actor.id,
        authorizerUserId: null,
        action: 'PRODUCT_IMPORT',
        entityType: 'PRODUCT',
        entityId: null,
        detailsJson: JSON.stringify({ created, updated, movements: movements.length }),
        createdAt: now,
      });

      return { created, updated, totalRows: parsed.rows.length };
    });
  }
}
