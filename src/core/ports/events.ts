import type { Product, Sale } from '../domain/entities';

export interface SaleCompletedEvent {
  type: 'sale.completed';
  occurredAt: Date;
  payload: {
    sale: Sale;
    lowStockProducts: Array<Pick<Product, 'id' | 'name' | 'stock' | 'minStock'>>;
  };
}

export type DomainEvent = SaleCompletedEvent;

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
