import type { Category, Product } from '../../domain/entities';
import { AppError } from '../../domain/errors';
import type { CheckoutRepositories } from '../../ports/repositories';
import type { IdGenerator } from '../../ports/system';

const CATEGORY_COLORS = ['#38bdf8', '#f59e0b', '#a78bfa', '#4ade80', '#f472b6', '#2dd4bf'];

export interface ResolvedCategory {
  id: string;
  name: string;
}

/**
 * Finds a category by case-insensitive name or creates it. Category ownership
 * stays inside the inventory module so products never write category rows
 * directly.
 */
export async function resolveCategory(
  repositories: CheckoutRepositories,
  name: string | undefined,
  idGenerator: IdGenerator,
): Promise<ResolvedCategory | null> {
  const trimmed = name?.trim();
  if (!trimmed) {
    return null;
  }

  const categories = await repositories.categories.list();
  const existing = categories.find(
    (category) => category.name.toLocaleLowerCase('es-MX') === trimmed.toLocaleLowerCase('es-MX'),
  );
  if (existing) {
    return { id: existing.id, name: existing.name };
  }

  const category: Category = {
    id: idGenerator.newId(),
    name: trimmed,
    color: CATEGORY_COLORS[categories.length % CATEGORY_COLORS.length]!,
  };
  await repositories.categories.save(category);
  return { id: category.id, name: category.name };
}

export async function assertUniqueProductIdentity(
  repositories: CheckoutRepositories,
  identity: { barcode: string | null; sku: string | null },
  excludeProductId?: string,
): Promise<void> {
  const products = await repositories.products.listAll();
  const barcode = identity.barcode?.trim().toLocaleLowerCase('es-MX');
  const sku = identity.sku?.trim().toLocaleLowerCase('es-MX');

  const conflict = products.find((product) => {
    if (product.id === excludeProductId) {
      return false;
    }
    const sameBarcode =
      barcode && product.barcode?.toLocaleLowerCase('es-MX') === barcode;
    const sameSku = sku && product.sku?.toLocaleLowerCase('es-MX') === sku;
    return Boolean(sameBarcode || sameSku);
  });

  if (conflict) {
    throw new AppError(
      'PRODUCT_DUPLICATE',
      `Ya existe un producto con ese código o SKU: "${conflict.name}".`,
      { barcode: identity.barcode, sku: identity.sku, productId: conflict.id },
    );
  }
}

export function findProductByIdentity(
  products: readonly Product[],
  identity: { barcode: string | null; sku: string | null },
): Product | null {
  const barcode = identity.barcode?.trim().toLocaleLowerCase('es-MX');
  const sku = identity.sku?.trim().toLocaleLowerCase('es-MX');
  return (
    products.find((product) => {
      const sameBarcode =
        barcode && product.barcode?.toLocaleLowerCase('es-MX') === barcode;
      const sameSku = sku && product.sku?.toLocaleLowerCase('es-MX') === sku;
      return Boolean(sameBarcode || sameSku);
    }) ?? null
  );
}
