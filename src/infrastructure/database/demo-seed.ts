import type { Category, Product, User } from '../../core/domain/entities';
import type { InMemoryState } from '../repositories/in-memory/in-memory-database';

interface DemoProductInput {
  id: string;
  barcode?: string;
  sku: string;
  name: string;
  categoryId: string;
  categoryName: string;
  unit?: Product['unit'];
  costCents: number;
  priceCents: number;
  ivaBasisPoints?: number;
  iepsBasisPoints?: number;
  iepsFixedCentsPerUnit?: number;
  stock: number;
  minStock: number;
}

function createProduct(input: DemoProductInput, now: Date): Product {
  return {
    id: input.id,
    barcode: input.barcode ?? null,
    sku: input.sku,
    name: input.name,
    categoryId: input.categoryId,
    categoryName: input.categoryName,
    unit: input.unit ?? 'PIECE',
    costCents: input.costCents,
    priceCents: input.priceCents,
    wholesalePriceCents: null,
    wholesaleMinQty: null,
    taxIvaBasisPoints: input.ivaBasisPoints ?? 1_600,
    taxIepsBasisPoints: input.iepsBasisPoints ?? 0,
    taxIepsFixedCentsPerUnit: input.iepsFixedCentsPerUnit ?? 0,
    pricesIncludeTax: true,
    satProductKey: '01010101',
    satUnitKey: input.unit === 'KG' ? 'KGM' : 'H87',
    stock: input.stock,
    minStock: input.minStock,
    trackInventory: true,
    active: true,
    updatedAt: now,
    syncStatus: 'LOCAL',
  };
}

const DEMO_USERS: User[] = [
  {
    id: 'user-ana',
    name: 'Ana López',
    role: 'CASHIER',
    active: true,
    pinHash:
      'pbkdf2-sha256$120000$a1b2c3d4e5f60718293a4b5c6d7e8f90$1563ba0f34828ccdc9077a5276c16923136c56877c316864af21f385dc992466',
    passwordHash: null,
    failedPinAttempts: 0,
    lockedUntil: null,
  },
  {
    id: 'user-admin',
    name: 'Diego Ramírez',
    role: 'ADMIN',
    active: true,
    pinHash:
      'pbkdf2-sha256$120000$0f1e2d3c4b5a69788796a5b4c3d2e1f0$ab726583ffea674d6c849496cf1d86813476b323c93f2e3fbaa864b58f9ebcf9',
    passwordHash: null,
    failedPinAttempts: 0,
    lockedUntil: null,
  },
  {
    id: 'user-sofia',
    name: 'Sofía Torres',
    role: 'SUPERVISOR',
    active: true,
    pinHash:
      'pbkdf2-sha256$120000$11223344556677889900aabbccddeeff$574f9f3e13e1d68ad4fe8967119ba80d43e6817ba35dac39f5baed8bd080e20f',
    passwordHash: null,
    failedPinAttempts: 0,
    lockedUntil: null,
  },
];

const DEMO_CATEGORIES: Category[] = [
  { id: 'cat-bebidas', name: 'Bebidas', color: '#38bdf8' },
  { id: 'cat-botanas', name: 'Botanas', color: '#f59e0b' },
  { id: 'cat-panaderia', name: 'Panadería', color: '#a78bfa' },
  { id: 'cat-lacteos', name: 'Lácteos', color: '#4ade80' },
  { id: 'cat-despensa', name: 'Despensa', color: '#f472b6' },
  { id: 'cat-limpieza', name: 'Limpieza', color: '#2dd4bf' },
  { id: 'cat-frutas', name: 'Frutas y verduras', color: '#84cc16' },
];

export function createDemoState(now = new Date()): InMemoryState {
  const products: Product[] = [
    createProduct(
      {
        id: 'prod-refresco-cola-600',
        barcode: '7501055300016',
        sku: 'BEB-001',
        name: 'Refresco de cola 600 ml',
        categoryId: 'cat-bebidas',
        categoryName: 'Bebidas',
        costCents: 1_150,
        priceCents: 1_900,
        iepsBasisPoints: 800,
        stock: 48,
        minStock: 8,
      },
      now,
    ),
    createProduct(
      {
        id: 'prod-agua-natural-1l',
        barcode: '7501055300023',
        sku: 'BEB-002',
        name: 'Agua natural 1 L',
        categoryId: 'cat-bebidas',
        categoryName: 'Bebidas',
        unit: 'LITER',
        costCents: 650,
        priceCents: 1_200,
        ivaBasisPoints: 0,
        stock: 60,
        minStock: 12,
      },
      now,
    ),
    createProduct(
      {
        id: 'prod-refresco-2l',
        barcode: '7501055300030',
        sku: 'BEB-003',
        name: 'Refresco saborizado 2 L',
        categoryId: 'cat-bebidas',
        categoryName: 'Bebidas',
        unit: 'LITER',
        costCents: 2_800,
        priceCents: 4_200,
        iepsFixedCentsPerUnit: 322,
        stock: 20,
        minStock: 6,
      },
      now,
    ),
    createProduct(
      {
        id: 'prod-sabritas-45g',
        barcode: '7501011100019',
        sku: 'BOT-001',
        name: 'Botana de papa 45 g',
        categoryId: 'cat-botanas',
        categoryName: 'Botanas',
        costCents: 1_050,
        priceCents: 1_800,
        iepsBasisPoints: 800,
        stock: 24,
        minStock: 6,
      },
      now,
    ),
    createProduct(
      {
        id: 'prod-pan-blanco-680',
        barcode: '7501000110016',
        sku: 'PAN-001',
        name: 'Pan blanco 680 g',
        categoryId: 'cat-panaderia',
        categoryName: 'Panadería',
        costCents: 3_850,
        priceCents: 5_200,
        ivaBasisPoints: 0,
        stock: 10,
        minStock: 4,
      },
      now,
    ),
    createProduct(
      {
        id: 'prod-leche-entera-1l',
        barcode: '7501055900018',
        sku: 'LAC-001',
        name: 'Leche entera 1 L',
        categoryId: 'cat-lacteos',
        categoryName: 'Lácteos',
        unit: 'LITER',
        costCents: 2_100,
        priceCents: 2_850,
        ivaBasisPoints: 0,
        stock: 18,
        minStock: 6,
      },
      now,
    ),
    createProduct(
      {
        id: 'prod-cafe-molido-500',
        barcode: '7501020300015',
        sku: 'DES-001',
        name: 'Café molido 500 g',
        categoryId: 'cat-despensa',
        categoryName: 'Despensa',
        costCents: 9_450,
        priceCents: 12_900,
        stock: 7,
        minStock: 3,
      },
      now,
    ),
    createProduct(
      {
        id: 'prod-galleta-marias-170',
        barcode: '7501000100010',
        sku: 'DES-002',
        name: 'Galletas Marías 170 g',
        categoryId: 'cat-despensa',
        categoryName: 'Despensa',
        costCents: 1_050,
        priceCents: 1_550,
        ivaBasisPoints: 0,
        stock: 30,
        minStock: 8,
      },
      now,
    ),
    createProduct(
      {
        id: 'prod-atun-140g',
        barcode: '7501017000013',
        sku: 'DES-003',
        name: 'Atún en agua 140 g',
        categoryId: 'cat-despensa',
        categoryName: 'Despensa',
        costCents: 1_650,
        priceCents: 2_290,
        ivaBasisPoints: 0,
        stock: 16,
        minStock: 6,
      },
      now,
    ),
    createProduct(
      {
        id: 'prod-yogurt-natural-900',
        barcode: '7501030400012',
        sku: 'LAC-002',
        name: 'Yogurt natural 900 g',
        categoryId: 'cat-lacteos',
        categoryName: 'Lácteos',
        costCents: 2_750,
        priceCents: 3_850,
        ivaBasisPoints: 0,
        stock: 6,
        minStock: 3,
      },
      now,
    ),
    createProduct(
      {
        id: 'prod-jabon-barra-400',
        barcode: '7501025400011',
        sku: 'LIM-001',
        name: 'Jabón de barra 400 g',
        categoryId: 'cat-limpieza',
        categoryName: 'Limpieza',
        costCents: 1_850,
        priceCents: 2_650,
        stock: 3,
        minStock: 5,
      },
      now,
    ),
    createProduct(
      {
        id: 'prod-platano-kg',
        sku: 'FRU-001',
        name: 'Plátano macho',
        categoryId: 'cat-frutas',
        categoryName: 'Frutas y verduras',
        unit: 'KG',
        costCents: 1_890,
        priceCents: 3_290,
        ivaBasisPoints: 0,
        stock: 12.5,
        minStock: 2,
      },
      now,
    ),
  ];

  return {
    users: structuredClone(DEMO_USERS),
    categories: structuredClone(DEMO_CATEGORIES),
    products,
    customers: [
      {
        id: 'customer-maria',
        name: 'María González',
        phone: '555 123 4567',
        rfc: 'GOMA850101ABC',
        fiscalRegime: '612',
        zipCode: '06700',
        creditLimitCents: 20_000,
        currentDebtCents: 0,
        active: true,
        createdAt: now,
        updatedAt: now,
      },
    ],
    customerPayments: [],
    shifts: [
      {
        id: 'shift-ana-001',
        userId: 'user-ana',
        openedAt: now,
        closedAt: null,
        openingCashCents: 50_000,
        expectedCashCents: null,
        declaredCashCents: null,
        differenceCents: null,
        notes: null,
        status: 'OPEN',
      },
    ],
    sales: [],
    saleReturns: [],
    inventoryMovements: [],
    cashMovements: [
      {
        id: 'cash-opening-ana-001',
        shiftId: 'shift-ana-001',
        userId: 'user-ana',
        type: 'OPENING',
        amountCents: 50_000,
        referenceType: 'SHIFT',
        referenceId: 'shift-ana-001',
        notes: null,
        createdAt: now,
        syncStatus: 'LOCAL',
      },
    ],
    auditLogs: [],
    settings: {
      businessName: 'Abarrotes La Esquina',
      rfc: 'XAXX010101000',
      address: 'Av. Reforma 123, Col. Centro, Ciudad de México',
      phone: '555 000 0000',
      ticketFooter: '¡Gracias por su compra!',
    },
    nextFolio: 1,
  };
}
