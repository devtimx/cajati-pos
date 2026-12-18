import { z } from 'zod';

const idSchema = z.string().trim().min(1).max(64);
const moneySchema = z.number().int().min(0).max(100_000_000);
const quantitySchema = z.number().finite().min(0).max(1_000_000);
const ivaSchema = z.union([z.literal(-1), z.literal(0), z.literal(1_600)]);

export const productWriteSchema = z.object({
  actorUserId: idSchema,
  name: z.string().trim().min(1).max(120),
  sku: z.string().trim().max(40).optional(),
  barcode: z.string().trim().max(32).optional(),
  categoryName: z.string().trim().max(60).optional(),
  unit: z.enum(['PIECE', 'KG', 'LITER', 'PACKAGE']),
  costCents: moneySchema,
  priceCents: moneySchema.positive(),
  wholesalePriceCents: moneySchema.nullable().optional(),
  wholesaleMinQty: z.number().finite().positive().max(1_000_000).nullable().optional(),
  taxIvaBasisPoints: ivaSchema,
  taxIepsBasisPoints: z.number().int().min(0).max(10_000),
  taxIepsFixedCentsPerUnit: moneySchema,
  trackInventory: z.boolean(),
  satProductKey: z.string().trim().min(1).max(8),
  satUnitKey: z.string().trim().min(1).max(8),
  minStock: quantitySchema,
});

export const createProductSchema = productWriteSchema;

export const updateProductSchema = productWriteSchema.extend({
  productId: idSchema,
});

export const deactivateProductSchema = z.object({
  actorUserId: idSchema,
  productId: idSchema,
});

export const reactivateProductSchema = z.object({
  actorUserId: idSchema,
  productId: idSchema,
});

export const inventoryAdjustmentSchema = z.object({
  actorUserId: idSchema,
  productId: idSchema,
  type: z.enum(['IN_PURCHASE', 'ADJUSTMENT', 'RETURN']),
  quantity: z
    .number()
    .finite()
    .min(-1_000_000)
    .max(1_000_000)
    .refine((value) => value !== 0, 'La cantidad no puede ser cero.'),
  unitCostCents: moneySchema.optional(),
  notes: z.string().trim().max(300).optional(),
});

export const importProductsSchema = z.object({
  actorUserId: idSchema,
  csv: z.string().min(1).max(2_000_000),
});

export const exportProductsSchema = z.object({
  actorUserId: idSchema,
});

export type ProductWriteRequest = z.input<typeof productWriteSchema>;
export type CreateProductRequest = z.input<typeof createProductSchema>;
export type UpdateProductRequest = z.input<typeof updateProductSchema>;
export type InventoryAdjustmentRequest = z.input<typeof inventoryAdjustmentSchema>;
export type ImportProductsRequest = z.input<typeof importProductsSchema>;
export type ExportProductsRequest = z.input<typeof exportProductsSchema>;
export type ProductWriteParsed = z.output<typeof productWriteSchema>;
