import type { Product, Sale, SaleReturn } from '../domain/entities';

export interface SaleCompletedEvent {
  type: 'sale.completed';
  occurredAt: Date;
  payload: {
    sale: Sale;
    lowStockProducts: Array<Pick<Product, 'id' | 'name' | 'stock' | 'minStock'>>;
  };
}

export interface SaleCancelledEvent {
  type: 'sale.cancelled';
  occurredAt: Date;
  payload: {
    sale: Sale;
  };
}

export interface SaleReturnedEvent {
  type: 'sale.returned';
  occurredAt: Date;
  payload: {
    sale: Sale;
    saleReturn: SaleReturn;
  };
}

export type DomainEvent = SaleCompletedEvent | SaleCancelledEvent | SaleReturnedEvent;

export type DomainEventHandler<TEvent extends DomainEvent = DomainEvent> = (event: TEvent) => void;

/**
 * Minimal internal event bus. Future plugins (CFDI 4.0, WhatsApp, sync)
 * subscribe here without modifying checkout use cases.
 */
export interface EventBus {
  publish(event: DomainEvent): void;
  subscribe<TType extends DomainEvent['type']>(
    type: TType,
    handler: DomainEventHandler<Extract<DomainEvent, { type: TType }>>,
  ): () => void;
}
