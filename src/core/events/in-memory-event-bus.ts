import type { DomainEvent, DomainEventHandler, EventBus } from '../ports/events';

type Handler = (event: DomainEvent) => void;

export class InMemoryEventBus implements EventBus {
  private readonly handlers = new Map<DomainEvent['type'], Set<Handler>>();

  publish(event: DomainEvent): void {
    const subscribers = this.handlers.get(event.type);
    if (!subscribers) {
      return;
    }

    for (const handler of subscribers) {
      try {
        handler(event);
      } catch (error) {
        // A plugin failure must never roll back or block a committed sale.
        console.error(`Error en listener de ${event.type}:`, error);
      }
    }
  }

  subscribe<TType extends DomainEvent['type']>(
    type: TType,
    handler: DomainEventHandler<Extract<DomainEvent, { type: TType }>>,
  ): () => void {
    const subscribers = this.handlers.get(type) ?? new Set<Handler>();
    const typedHandler = handler as Handler;
    subscribers.add(typedHandler);
    this.handlers.set(type, subscribers);

    return () => {
      subscribers.delete(typedHandler);
      if (subscribers.size === 0) {
        this.handlers.delete(type);
      }
    };
  }
}
