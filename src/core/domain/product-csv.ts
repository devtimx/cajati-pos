import type { Product, ProductUnit } from './entities';

export const PRODUCT_CSV_HEADERS = [
  'sku',
  'codigo_barras',
  'nombre',
  'categoria',
  'unidad',
  'costo',
  'precio',
  'precio_mayoreo',
  'mayoreo_desde',
  'iva',
  'ieps',
  'ieps_cuota',
  'stock',
  'stock_minimo',
  'controlar_inventario',
  'clave_producto_sat',
  'clave_unidad_sat',
] as const;

export interface ProductCsvRow {
  sku: string | null;
  barcode: string | null;
  name: string;
  categoryName: string | null;
  unit: ProductUnit;
  costCents: number;
  priceCents: number;
  wholesalePriceCents: number | null;
  wholesaleMinQty: number | null;
  taxIvaBasisPoints: number;
  taxIepsBasisPoints: number;
  taxIepsFixedCentsPerUnit: number;
  stock: number;
  minStock: number;
  trackInventory: boolean;
  satProductKey: string;
  satUnitKey: string;
}

export interface ProductCsvParseResult {
  rows: ProductCsvRow[];
  errors: Array<{ line: number; message: string }>;
}

const HEADER_ALIASES: Record<string, string> = {
  sku: 'sku',
  codigo: 'codigo_barras',
  codigo_barras: 'codigo_barras',
  barcode: 'codigo_barras',
  nombre: 'nombre',
  name: 'nombre',
  categoria: 'categoria',
  category: 'categoria',
  unidad: 'unidad',
  unit: 'unidad',
  costo: 'costo',
  cost: 'costo',
  precio: 'precio',
  price: 'precio',
  precio_mayoreo: 'precio_mayoreo',
  mayoreo: 'precio_mayoreo',
  mayoreo_desde: 'mayoreo_desde',
  iva: 'iva',
  ieps: 'ieps',
  ieps_cuota: 'ieps_cuota',
  stock: 'stock',
  existencia: 'stock',
  stock_minimo: 'stock_minimo',
  minimo: 'stock_minimo',
  controlar_inventario: 'controlar_inventario',
  inventariable: 'controlar_inventario',
  clave_producto_sat: 'clave_producto_sat',
  clave_sat: 'clave_producto_sat',
  clave_unidad_sat: 'clave_unidad_sat',
  unidad_sat: 'clave_unidad_sat',
};

function normalizeHeader(value: string): string {
  return value
    .replace(/^\uFEFF/, '')
    .trim()
    .toLocaleLowerCase('es-MX')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/\s+/g, '_');
}

/** Minimal RFC 4180 parser: quotes, escaped quotes, CRLF and trailing lines. */
export function parseCsvRows(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]!;
    if (inQuotes) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
      continue;
    }
    if (char === ',') {
      row.push(field);
      field = '';
      continue;
    }
    if (char === '\n' || char === '\r') {
      if (char === '\r' && source[index + 1] === '\n') {
        index += 1;
      }
      row.push(field);
      field = '';
      if (row.some((cell) => cell.trim() !== '')) {
        rows.push(row);
      }
      row = [];
      continue;
    }
    field += char;
  }

  row.push(field);
  if (row.some((cell) => cell.trim() !== '')) {
    rows.push(row);
  }
  return rows;
}

export function parseDecimalCents(value: string): number | null {
  const normalized = value.trim().replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
    return null;
  }
  const [integerPart, decimalPart = ''] = normalized.split('.');
  return Number(integerPart) * 100 + Number(decimalPart.padEnd(2, '0'));
}

function parseQuantity(value: string): number | null {
  const normalized = value.trim().replace(',', '.');
  if (!/^-?\d+(\.\d{1,3})?$/.test(normalized)) {
    return null;
  }
  return Number(normalized);
}

function parseBasisPoints(value: string): number | null {
  const normalized = value.trim().toLocaleLowerCase('es-MX');
  if (normalized === '' || normalized === 'exento' || normalized === 'exempt') {
    return -1;
  }
  const numeric = Number(normalized.replace('%', ''));
  if (!Number.isFinite(numeric) || numeric < 0 || numeric > 100) {
    return null;
  }
  return Math.round(numeric * 100);
}

function parseBoolean(value: string, fallback: boolean): boolean {
  const normalized = value.trim().toLocaleLowerCase('es-MX');
  if (['1', 'si', 'sí', 'true', 'yes', 'x'].includes(normalized)) {
    return true;
  }
  if (['0', 'no', 'false', 'n'].includes(normalized)) {
    return false;
  }
  return fallback;
}

function parseUnit(value: string): ProductUnit | null {
  const normalized = value.trim().toLocaleLowerCase('es-MX');
  const map: Record<string, ProductUnit> = {
    pza: 'PIECE',
    pieza: 'PIECE',
    piece: 'PIECE',
    kg: 'KG',
    kilo: 'KG',
    kilogramo: 'KG',
    l: 'LITER',
    lt: 'LITER',
    litro: 'LITER',
    liter: 'LITER',
    paq: 'PACKAGE',
    paquete: 'PACKAGE',
    package: 'PACKAGE',
  };
  return map[normalized] ?? null;
}

function cell(row: Record<string, string>, key: string): string {
  return row[key]?.trim() ?? '';
}

/**
 * Parses a migration CSV into validated rows. The caller decides whether to
 * create or update each product, but malformed money/tax values are rejected
 * before any write so a partial import cannot corrupt prices.
 */
export function parseProductCsv(text: string): ProductCsvParseResult {
  const matrix = parseCsvRows(text);
  if (matrix.length === 0) {
    return { rows: [], errors: [{ line: 1, message: 'El archivo CSV está vacío.' }] };
  }

  const headerRow = matrix[0]!;
  const headerMap = new Map<number, string>();
  headerRow.forEach((header, index) => {
    const canonical = HEADER_ALIASES[normalizeHeader(header)];
    if (canonical) {
      headerMap.set(index, canonical);
    }
  });

  const present = new Set(headerMap.values());
  if (!present.has('nombre') || !present.has('precio')) {
    return {
      rows: [],
      errors: [
        {
          line: 1,
          message: 'El encabezado debe incluir al menos "nombre" y "precio".',
        },
      ],
    };
  }

  const rows: ProductCsvRow[] = [];
  const errors: ProductCsvParseResult['errors'] = [];

  for (let index = 1; index < matrix.length; index += 1) {
    const line = index + 1;
    const values = matrix[index]!;
    const record: Record<string, string> = {};
    for (const [columnIndex, key] of headerMap.entries()) {
      record[key] = values[columnIndex] ?? '';
    }

    const name = cell(record, 'nombre');
    if (!name) {
      errors.push({ line, message: 'El nombre es obligatorio.' });
      continue;
    }

    const priceCents = parseDecimalCents(cell(record, 'precio'));
    if (priceCents === null || priceCents <= 0) {
      errors.push({ line, message: `Precio inválido: "${cell(record, 'precio')}".` });
      continue;
    }

    const costRaw = cell(record, 'costo');
    const costCents = costRaw === '' ? 0 : parseDecimalCents(costRaw);
    if (costCents === null) {
      errors.push({ line, message: `Costo inválido: "${costRaw}".` });
      continue;
    }

    const wholesaleRaw = cell(record, 'precio_mayoreo');
    const wholesalePriceCents = wholesaleRaw === '' ? null : parseDecimalCents(wholesaleRaw);
    if (wholesalePriceCents === null && wholesaleRaw !== '') {
      errors.push({ line, message: `Precio de mayoreo inválido: "${wholesaleRaw}".` });
      continue;
    }

    const wholesaleMinQtyRaw = cell(record, 'mayoreo_desde');
    const wholesaleMinQty =
      wholesaleMinQtyRaw === '' ? null : parseQuantity(wholesaleMinQtyRaw);
    if (wholesaleMinQty === null && wholesaleMinQtyRaw !== '') {
      errors.push({ line, message: `Cantidad de mayoreo inválida: "${wholesaleMinQtyRaw}".` });
      continue;
    }

    const ivaRaw = cell(record, 'iva');
    const taxIvaBasisPoints = ivaRaw === '' ? 1_600 : parseBasisPoints(ivaRaw);
    if (taxIvaBasisPoints === null) {
      errors.push({ line, message: `Tasa de IVA inválida: "${ivaRaw}".` });
      continue;
    }

    const iepsRaw = cell(record, 'ieps');
    const taxIepsBasisPoints = iepsRaw === '' ? 0 : parseBasisPoints(iepsRaw);
    if (taxIepsBasisPoints === null) {
      errors.push({ line, message: `Tasa de IEPS inválida: "${iepsRaw}".` });
      continue;
    }

    const iepsFixedRaw = cell(record, 'ieps_cuota');
    const taxIepsFixedCentsPerUnit =
      iepsFixedRaw === '' ? 0 : parseDecimalCents(iepsFixedRaw);
    if (taxIepsFixedCentsPerUnit === null) {
      errors.push({ line, message: `Cuota de IEPS inválida: "${iepsFixedRaw}".` });
      continue;
    }

    const stockRaw = cell(record, 'stock');
    const stock = stockRaw === '' ? 0 : parseQuantity(stockRaw);
    if (stock === null || stock < 0) {
      errors.push({ line, message: `Stock inválido: "${stockRaw}".` });
      continue;
    }

    const minStockRaw = cell(record, 'stock_minimo');
    const minStock = minStockRaw === '' ? 0 : parseQuantity(minStockRaw);
    if (minStock === null || minStock < 0) {
      errors.push({ line, message: `Stock mínimo inválido: "${minStockRaw}".` });
      continue;
    }

    const unitRaw = cell(record, 'unidad');
    const unit = unitRaw === '' ? 'PIECE' : parseUnit(unitRaw);
    if (!unit) {
      errors.push({ line, message: `Unidad inválida: "${unitRaw}".` });
      continue;
    }

    const sku = cell(record, 'sku') || null;
    const barcode = cell(record, 'codigo_barras') || null;
    if (!sku && !barcode) {
      errors.push({ line, message: 'Cada producto necesita SKU o código de barras.' });
      continue;
    }

    rows.push({
      sku,
      barcode,
      name,
      categoryName: cell(record, 'categoria') || null,
      unit,
      costCents,
      priceCents,
      wholesalePriceCents,
      wholesaleMinQty,
      taxIvaBasisPoints,
      taxIepsBasisPoints,
      taxIepsFixedCentsPerUnit,
      stock,
      minStock,
      trackInventory: parseBoolean(cell(record, 'controlar_inventario'), true),
      satProductKey: cell(record, 'clave_producto_sat') || '01010101',
      satUnitKey: cell(record, 'clave_unidad_sat') || (unit === 'KG' ? 'KGM' : 'H87'),
    });
  }

  return { rows, errors };
}

function formatMoney(cents: number): string {
  return (cents / 100).toFixed(2);
}

function formatRate(basisPoints: number): string {
  return basisPoints === -1 ? 'exento' : (basisPoints / 100).toFixed(2);
}

function escapeCsv(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function serializeProductsToCsv(products: readonly Product[]): string {
  const lines = [PRODUCT_CSV_HEADERS.join(',')];
  for (const product of products) {
    const values = [
      product.sku ?? '',
      product.barcode ?? '',
      product.name,
      product.categoryName ?? '',
      product.unit,
      formatMoney(product.costCents),
      formatMoney(product.priceCents),
      product.wholesalePriceCents === null ? '' : formatMoney(product.wholesalePriceCents),
      product.wholesaleMinQty === null ? '' : String(product.wholesaleMinQty),
      formatRate(product.taxIvaBasisPoints),
      formatRate(product.taxIepsBasisPoints),
      formatMoney(product.taxIepsFixedCentsPerUnit),
      String(product.stock),
      String(product.minStock),
      product.trackInventory ? 'si' : 'no',
      product.satProductKey,
      product.satUnitKey,
    ];
    lines.push(values.map((value) => escapeCsv(String(value))).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}
