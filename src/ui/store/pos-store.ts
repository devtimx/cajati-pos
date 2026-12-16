import { create } from 'zustand';
import type { Product, Sale } from '../../core/domain/entities';
import { divideRoundHalfUp, toQuantityMilli } from '../../core/domain/money';

export interface CartEntry {
  product: Product;
  quantity: number;
  discountCents: number;
}

export type NoticeTone = 'success' | 'error' | 'info';

export interface Notice {
  id: number;
  message: string;
  tone: NoticeTone;
}

interface ShiftSummary {
  saleCount: number;
  totalCents: number;
}

interface PosState {
  cart: CartEntry[];
  search: string;
  categoryId: string | null;
  paymentOpen: boolean;
  receiptOpen: boolean;
  lastSale: Sale | null;
  notice: Notice | null;
  shiftSummary: ShiftSummary;
  setSearch: (search: string) => void;
  setCategoryId: (categoryId: string | null) => void;
  addProduct: (product: Product) => void;
  setQuantity: (productId: string, quantity: number) => void;
  setLineDiscount: (productId: string, discountCents: number) => void;
  increment: (productId: string) => void;
  decrement: (productId: string) => void;
  remove: (productId: string) => void;
  clearCart: () => void;
  resetShiftSummary: () => void;
  hydrateShiftSummary: (summary: ShiftSummary) => void;
  openPayment: () => void;
  closePayment: () => void;
  closeReceipt: () => void;
  recordSale: (sale: Sale) => void;
  showNotice: (message: string, tone?: NoticeTone) => void;
  clearNotice: (id?: number) => void;
}

let noticeSequence = 0;

function stepForProduct(product: Product): number {
  return product.unit === 'KG' ? 0.25 : 1;
}

function clampQuantity(product: Product, quantity: number): number {
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return 0;
  }
  if (product.trackInventory) {
    return Math.min(quantity, product.stock);
  }
  return quantity;
}

export const usePosStore = create<PosState>()((set, get) => ({
  cart: [],
  search: '',
  categoryId: null,
  paymentOpen: false,
  receiptOpen: false,
  lastSale: null,
  notice: null,
  shiftSummary: { saleCount: 0, totalCents: 0 },

  setSearch: (search) => set({ search }),
  setCategoryId: (categoryId) => set({ categoryId }),

  addProduct: (product) => {
    if (product.trackInventory && product.stock <= 0) {
      get().showNotice(`"${product.name}" no tiene existencias.`, 'error');
      return;
    }

    const current = get().cart.find((entry) => entry.product.id === product.id);
    const nextQuantity = clampQuantity(product, (current?.quantity ?? 0) + stepForProduct(product));
    if (current && nextQuantity <= current.quantity) {
      get().showNotice(`No hay más stock disponible de "${product.name}".`, 'error');
      return;
    }

    set((state) => ({
      cart: current
        ? state.cart.map((entry) =>
            entry.product.id === product.id ? { ...entry, quantity: nextQuantity } : entry,
          )
        : [...state.cart, { product, quantity: nextQuantity, discountCents: 0 }],
    }));
  },

  setQuantity: (productId, quantity) => {
    const entry = get().cart.find((item) => item.product.id === productId);
    if (!entry) {
      return;
    }
    const next = clampQuantity(entry.product, quantity);
    if (next <= 0) {
      get().remove(productId);
      return;
    }
    const lineGrossCents = divideRoundHalfUp(
      entry.product.priceCents * toQuantityMilli(next),
      1_000,
    );
    set((state) => ({
      cart: state.cart.map((item) =>
        item.product.id === productId
          ? {
              ...item,
              quantity: next,
              discountCents: Math.min(item.discountCents, lineGrossCents),
            }
          : item,
      ),
    }));
  },

  setLineDiscount: (productId, discountCents) => {
    const entry = get().cart.find((item) => item.product.id === productId);
    if (!entry) {
      return;
    }
    const safeDiscount =
      Number.isSafeInteger(discountCents) && discountCents > 0 ? discountCents : 0;
    const lineGrossCents = divideRoundHalfUp(
      entry.product.priceCents * toQuantityMilli(entry.quantity),
      1_000,
    );
    const clamped = Math.min(safeDiscount, lineGrossCents);
    set((state) => ({
      cart: state.cart.map((item) =>
        item.product.id === productId ? { ...item, discountCents: clamped } : item,
      ),
    }));
  },

  increment: (productId) => {
    const entry = get().cart.find((item) => item.product.id === productId);
    if (!entry) {
      return;
    }
    get().setQuantity(productId, entry.quantity + stepForProduct(entry.product));
  },

  decrement: (productId) => {
    const entry = get().cart.find((item) => item.product.id === productId);
    if (!entry) {
      return;
    }
    get().setQuantity(productId, entry.quantity - stepForProduct(entry.product));
  },

  remove: (productId) =>
    set((state) => ({ cart: state.cart.filter((entry) => entry.product.id !== productId) })),

  clearCart: () => set({ cart: [] }),
  resetShiftSummary: () => set({ shiftSummary: { saleCount: 0, totalCents: 0 } }),
  hydrateShiftSummary: (summary) =>
    set({
      shiftSummary: {
        saleCount: summary.saleCount,
        totalCents: summary.totalCents,
      },
    }),
  openPayment: () => {
    if (get().cart.length > 0) {
      set({ paymentOpen: true });
    }
  },
  closePayment: () => set({ paymentOpen: false }),
  closeReceipt: () => set({ receiptOpen: false }),

  recordSale: (sale) =>
    set((state) => ({
      cart: [],
      paymentOpen: false,
      receiptOpen: true,
      lastSale: sale,
      shiftSummary: {
        saleCount: state.shiftSummary.saleCount + 1,
        totalCents: state.shiftSummary.totalCents + sale.totalCents,
      },
    })),

  showNotice: (message, tone = 'info') => {
    const id = ++noticeSequence;
    set({ notice: { id, message, tone } });
    window.setTimeout(() => {
      if (get().notice?.id === id) {
        set({ notice: null });
      }
    }, 4_500);
  },

  clearNotice: (id) =>
    set((state) => (id === undefined || state.notice?.id === id ? { notice: null } : state)),
}));
