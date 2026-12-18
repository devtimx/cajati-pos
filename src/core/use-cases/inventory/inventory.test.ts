import { beforeEach, describe, expect, it } from 'vitest';
import { parseProductCsv, serializeProductsToCsv } from '../../domain/product-csv';
import { createDemoState } from '../../../infrastructure/database/demo-seed';
import { InMemoryDatabase } from '../../../infrastructure/repositories/in-memory/in-memory-database';
import { AdjustStock } from './adjust-stock';
import { CreateProduct } from './create-product';
import { DeactivateProduct } from './deactivate-product';
import { ExportProducts } from './export-products';
import { ImportProducts } from './import-products';
import { ReactivateProduct } from './reactivate-product';
import { UpdateProduct } from './update-product';

const FIXED_DATE = new Date('2026-12-15T12:00:00.000Z');

function sequentialIds() {
  let sequence = 0;
  return {
    newId: () => `id-${String(++sequence).padStart(6, '0')}`,
  };
}

function productPayload(overrides: Record<string, unknown> = {}) {
  return {
    actorUserId: 'user-admin',
    name: 'Producto de prueba',
    sku: 'TEST-001',
    barcode: '7509999000011',
    categoryName: 'Pruebas',
    unit: 'PIECE' as const,
    costCents: 1_000,
    priceCents: 1_500,
    taxIvaBasisPoints: 1_600 as const,
    taxIepsBasisPoints: 0,
    taxIepsFixedCentsPerUnit: 0,
    trackInventory: true,
    satProductKey: '01010101',
    satUnitKey: 'H87',
    minStock: 2,
    ...overrides,
  };
}

describe('inventory module (Kardex, CSV)', () => {
  let database: InMemoryDatabase;
  let createProduct: CreateProduct;
  let updateProduct: UpdateProduct;
  let deactivateProduct: DeactivateProduct;
  let reactivateProduct: ReactivateProduct;
  let adjustStock: AdjustStock;
  let importProducts: ImportProducts;
  let exportProducts: ExportProducts;

  beforeEach(() => {
    database = new InMemoryDatabase(createDemoState(FIXED_DATE));
    const clock = { now: () => FIXED_DATE };
    const idGenerator = sequentialIds();
    createProduct = new CreateProduct({ unitOfWork: database, clock, idGenerator });
    updateProduct = new UpdateProduct({ unitOfWork: database, clock, idGenerator });
    deactivateProduct = new DeactivateProduct({ unitOfWork: database, clock, idGenerator });
    reactivateProduct = new ReactivateProduct({ unitOfWork: database, clock, idGenerator });
    adjustStock = new AdjustStock({ unitOfWork: database, clock, idGenerator });
    importProducts = new ImportProducts({ unitOfWork: database, clock, idGenerator });
    exportProducts = new ExportProducts({ unitOfWork: database, clock });
  });

  describe('product maintenance', () => {
    it('solo un administrador puede crear productos y el stock inicial siempre es cero', async () => {
      await expect(
        createProduct.execute(productPayload({ actorUserId: 'user-ana' })),
      ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });

      const created = await createProduct.execute(productPayload());

      expect(created.stock).toBe(0);
      expect(created.active).toBe(true);
      expect(created.priceCents).toBe(1_500);
      expect(created.categoryName).toBe('Pruebas');
      expect(created.syncStatus).toBe('PENDING');
      expect(database.state.categories.some((category) => category.name === 'Pruebas')).toBe(true);
      expect(database.state.auditLogs.at(-1)?.action).toBe('PRODUCT_CREATE');
    });

    it('reutiliza una categoría existente sin duplicarla (sin distinguir mayúsculas)', async () => {
      const created = await createProduct.execute(productPayload({ categoryName: 'bebidas' }));

      expect(created.categoryId).toBe('cat-bebidas');
      expect(created.categoryName).toBe('Bebidas');
      expect(
        database.state.categories.filter((category) => category.name.toLowerCase() === 'bebidas'),
      ).toHaveLength(1);
    });

    it('rechaza SKU o código de barras duplicados sin distinguir mayúsculas', async () => {
      await expect(
        createProduct.execute(productPayload({ sku: 'beb-001', barcode: undefined })),
      ).rejects.toMatchObject({ code: 'PRODUCT_DUPLICATE' });

      await expect(
        createProduct.execute(productPayload({ sku: 'NUEVO-1', barcode: '7501055300016' })),
      ).rejects.toMatchObject({ code: 'PRODUCT_DUPLICATE' });

      expect(database.state.products).toHaveLength(12);
    });

    it('actualiza un producto sin tocar el stock ni permitir identidades ajenas', async () => {
      const updated = await updateProduct.execute({
        ...productPayload({
          productId: 'prod-refresco-cola-600',
          name: 'Refresco de cola 600 ml (editado)',
          sku: 'BEB-001',
          barcode: '7501055300016',
          priceCents: 2_100,
        }),
      } as never);

      expect(updated.name).toBe('Refresco de cola 600 ml (editado)');
      expect(updated.priceCents).toBe(2_100);
      expect(updated.stock).toBe(48);
      expect(database.state.auditLogs.at(-1)?.action).toBe('PRODUCT_UPDATE');

      await expect(
        updateProduct.execute({
          ...productPayload({
            productId: 'prod-refresco-cola-600',
            sku: 'BEB-002',
            barcode: '7501055300016',
          }),
        } as never),
      ).rejects.toMatchObject({ code: 'PRODUCT_DUPLICATE' });

      await expect(
        updateProduct.execute({
          ...productPayload({ actorUserId: 'user-sofia', productId: 'prod-refresco-cola-600' }),
        } as never),
      ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
    });

    it('da de baja un producto y lo oculta del catálogo activo', async () => {
      await expect(
        deactivateProduct.execute({ actorUserId: 'user-ana', productId: 'prod-atun-140g' }),
      ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });

      const deactivated = await deactivateProduct.execute({
        actorUserId: 'user-admin',
        productId: 'prod-atun-140g',
      });

      expect(deactivated.active).toBe(false);
      const activeCatalog = await database.repositories.products.search();
      expect(activeCatalog.some((product) => product.id === 'prod-atun-140g')).toBe(false);
      const all = await database.repositories.products.listAll();
      expect(all.some((product) => product.id === 'prod-atun-140g')).toBe(true);

      await expect(
        adjustStock.execute({
          actorUserId: 'user-admin',
          productId: 'prod-atun-140g',
          type: 'IN_PURCHASE',
          quantity: 1,
        }),
      ).rejects.toMatchObject({ code: 'PRODUCT_INACTIVE' });
    });

    it('solo un administrador puede reactivar un producto y vuelve al catálogo activo', async () => {
      await deactivateProduct.execute({
        actorUserId: 'user-admin',
        productId: 'prod-atun-140g',
      });

      await expect(
        reactivateProduct.execute({ actorUserId: 'user-ana', productId: 'prod-atun-140g' }),
      ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
      await expect(
        reactivateProduct.execute({ actorUserId: 'user-admin', productId: 'prod-inexistente' }),
      ).rejects.toMatchObject({ code: 'PRODUCT_NOT_FOUND' });

      const reactivated = await reactivateProduct.execute({
        actorUserId: 'user-admin',
        productId: 'prod-atun-140g',
      });
      expect(reactivated.active).toBe(true);
      expect(reactivated.syncStatus).toBe('PENDING');
      expect(
        (await database.repositories.products.search()).some(
          (product) => product.id === 'prod-atun-140g',
        ),
      ).toBe(true);
      expect(database.state.auditLogs.at(-1)?.action).toBe('PRODUCT_REACTIVATE');
    });
  });

  describe('stock adjustments', () => {
    it('registra una entrada en el Kardex, actualiza stock y costo, y audita', async () => {
      const result = await adjustStock.execute({
        actorUserId: 'user-admin',
        productId: 'prod-jabon-barra-400',
        type: 'IN_PURCHASE',
        quantity: 10,
        unitCostCents: 1_950,
        notes: 'Compra a proveedor',
      });

      expect(result.product.stock).toBe(13);
      expect(result.product.costCents).toBe(1_950);
      expect(result.movement).toMatchObject({
        type: 'IN_PURCHASE',
        quantity: 10,
        notes: 'Compra a proveedor',
        syncStatus: 'PENDING',
      });

      const movement = database.state.inventoryMovements.find(
        (item) => item.id === result.movement.id,
      );
      expect(movement?.productId).toBe('prod-jabon-barra-400');
      expect(database.state.auditLogs.at(-1)?.action).toBe('INVENTORY_ADJUSTMENT');
      expect(database.state.auditLogs.at(-1)?.detailsJson).toContain('"resultingStock":13');
    });

    it('acepta mermas negativas y rechaza dejar el stock en negativo', async () => {
      const merma = await adjustStock.execute({
        actorUserId: 'user-admin',
        productId: 'prod-refresco-cola-600',
        type: 'ADJUSTMENT',
        quantity: -3,
        notes: 'Producto dañado',
      });
      expect(merma.product.stock).toBe(45);

      await expect(
        adjustStock.execute({
          actorUserId: 'user-admin',
          productId: 'prod-refresco-cola-600',
          type: 'ADJUSTMENT',
          quantity: -46,
        }),
      ).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' });

      expect(database.state.inventoryMovements.filter((m) => m.quantity === -46)).toHaveLength(0);
      expect(database.state.products.find((p) => p.id === 'prod-refresco-cola-600')?.stock).toBe(45);
    });

    it('valida cantidades, permisos y productos sin control de inventario', async () => {
      await expect(
        adjustStock.execute({
          actorUserId: 'user-ana',
          productId: 'prod-refresco-cola-600',
          type: 'IN_PURCHASE',
          quantity: 1,
        }),
      ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });

      await expect(
        adjustStock.execute({
          actorUserId: 'user-admin',
          productId: 'prod-refresco-cola-600',
          type: 'IN_PURCHASE',
          quantity: 0,
        }),
      ).rejects.toThrow();

      await expect(
        adjustStock.execute({
          actorUserId: 'user-admin',
          productId: 'prod-refresco-cola-600',
          type: 'RETURN',
          quantity: -1,
        }),
      ).rejects.toMatchObject({ code: 'INVALID_INVENTORY_MOVEMENT' });

      await expect(
        adjustStock.execute({
          actorUserId: 'user-admin',
          productId: 'prod-inexistente',
          type: 'IN_PURCHASE',
          quantity: 1,
        }),
      ).rejects.toMatchObject({ code: 'PRODUCT_NOT_FOUND' });

      const created = await createProduct.execute(productPayload({ trackInventory: false }));
      await expect(
        adjustStock.execute({
          actorUserId: 'user-admin',
          productId: created.id,
          type: 'IN_PURCHASE',
          quantity: 1,
        }),
      ).rejects.toMatchObject({ code: 'INVALID_INVENTORY_MOVEMENT' });
      expect(database.state.inventoryMovements).toHaveLength(0);
    });

    it('soporta cantidades fraccionadas para productos a granel', async () => {
      const result = await adjustStock.execute({
        actorUserId: 'user-admin',
        productId: 'prod-platano-kg',
        type: 'IN_PURCHASE',
        quantity: 2.75,
      });

      expect(result.product.stock).toBeCloseTo(15.25, 6);
      expect(result.product.unit).toBe('KG');
    });
  });

  describe('CSV import/export', () => {
    it('importa productos nuevos, actualiza existentes y registra movimientos de Kardex', async () => {
      const csv = [
        'sku,codigo_barras,nombre,categoria,unidad,costo,precio,iva,stock,stock_minimo,controlar_inventario',
        'NEW-001,7509999000028,Galletas nuevas,Panadería,pieza,10.50,18.00,0,24,4,si',
        'BEB-001,,Refresco de cola 600 ml actualizado,Bebidas,pieza,11.50,19.50,16,50,8,si',
      ].join('\r\n');

      const result = await importProducts.execute({ actorUserId: 'user-admin', csv });

      expect(result).toEqual({ created: 1, updated: 1, totalRows: 2 });

      const created = database.state.products.find((product) => product.sku === 'NEW-001');
      expect(created).toBeDefined();
      expect(created?.priceCents).toBe(1_800);
      expect(created?.costCents).toBe(1_050);
      expect(created?.taxIvaBasisPoints).toBe(0);
      expect(created?.stock).toBe(24);

      const updated = database.state.products.find((product) => product.id === 'prod-refresco-cola-600');
      expect(updated?.name).toBe('Refresco de cola 600 ml actualizado');
      expect(updated?.stock).toBe(50);
      expect(updated?.priceCents).toBe(1_950);

      const movements = database.state.inventoryMovements;
      expect(movements).toHaveLength(2);
      expect(movements.find((m) => m.productId === created?.id)).toMatchObject({
        type: 'IN_PURCHASE',
        quantity: 24,
        referenceType: 'IMPORT',
      });
      expect(movements.find((m) => m.productId === updated?.id)).toMatchObject({
        type: 'IN_PURCHASE',
        quantity: 2,
      });
      expect(database.state.auditLogs.at(-1)?.action).toBe('PRODUCT_IMPORT');
    });

    it('rechaza el CSV completo si alguna fila es inválida y no escribe nada', async () => {
      const before = structuredClone(database.state.products);
      const csv = [
        'nombre,precio,sku,stock',
        'Producto válido,10.00,OK-001,5',
        'Producto malo,abc,BAD-001,5',
      ].join('\n');

      await expect(importProducts.execute({ actorUserId: 'user-admin', csv })).rejects.toMatchObject(
        { code: 'INVALID_CSV' },
      );

      expect(database.state.products).toEqual(before);
      expect(database.state.inventoryMovements).toHaveLength(0);

      await expect(
        importProducts.execute({ actorUserId: 'user-sofia', csv }),
      ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
    });

    it('rechaza encabezados incompletos, SKU repetidos y stock negativo', async () => {
      expect(
        parseProductCsv('nombre,categoria\nRefresco,Bebidas').errors[0]?.message,
      ).toContain('precio');

      const duplicate = [
        'nombre,precio,sku',
        'Uno,10.00,DUP-1',
        'Dos,20.00,dup-1',
      ].join('\n');
      await expect(
        importProducts.execute({ actorUserId: 'user-admin', csv: duplicate }),
      ).rejects.toMatchObject({ code: 'INVALID_CSV' });

      const negativeStock = ['nombre,precio,sku,stock', 'Uno,10.00,NEG-1,-2'].join('\n');
      await expect(
        importProducts.execute({ actorUserId: 'user-admin', csv: negativeStock }),
      ).rejects.toMatchObject({ code: 'INVALID_CSV' });
    });

    it('soporta comillas, comas y saltos de línea escapados en el CSV', () => {
      const parsed = parseProductCsv(
        [
          'nombre,precio,sku,categoria',
          '"Refresco ""Premium"", 600 ml",19.00,ESC-001,"Bebidas, frías"',
        ].join('\r\n'),
      );

      expect(parsed.errors).toEqual([]);
      expect(parsed.rows).toHaveLength(1);
      expect(parsed.rows[0]).toMatchObject({
        name: 'Refresco "Premium", 600 ml',
        priceCents: 1_900,
        sku: 'ESC-001',
        categoryName: 'Bebidas, frías',
      });
    });

    it('exporta el catálogo completo (incluidos inactivos) y puede reimportarse', async () => {
      await deactivateProduct.execute({ actorUserId: 'user-admin', productId: 'prod-atun-140g' });

      await expect(
        exportProducts.execute({ actorUserId: 'user-ana' }),
      ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });

      const exported = await exportProducts.execute({ actorUserId: 'user-admin' });

      expect(exported.fileName).toBe('productos-2026-12-15.csv');
      expect(exported.productCount).toBe(12);
      expect(exported.content).toContain('nombre,');
      expect(exported.content).toContain('Atún en agua 140 g');

      const reparsed = parseProductCsv(exported.content);
      expect(reparsed.errors).toEqual([]);
      expect(reparsed.rows).toHaveLength(12);
      const refresco = reparsed.rows.find((row) => row.sku === 'BEB-001');
      expect(refresco).toMatchObject({
        name: 'Refresco de cola 600 ml',
        priceCents: 1_900,
        costCents: 1_150,
        taxIvaBasisPoints: 1_600,
        taxIepsBasisPoints: 800,
        stock: 48,
      });
      const agua = reparsed.rows.find((row) => row.sku === 'BEB-002');
      expect(agua?.taxIvaBasisPoints).toBe(0);
    });

    it('serializa correctamente un producto con IVA exento y comillas', async () => {
      const created = await createProduct.execute(
        productPayload({
          name: 'Servicio "especial", exento',
          sku: 'SERV-001',
          barcode: undefined,
          categoryName: 'Servicios',
          unit: 'PACKAGE',
          taxIvaBasisPoints: -1,
        }),
      );
      const csv = serializeProductsToCsv([created]);
      const parsed = parseProductCsv(csv);

      expect(parsed.errors).toEqual([]);
      expect(parsed.rows[0]).toMatchObject({
        name: 'Servicio "especial", exento',
        unit: 'PACKAGE',
        taxIvaBasisPoints: -1,
        sku: 'SERV-001',
      });
    });
  });
});
