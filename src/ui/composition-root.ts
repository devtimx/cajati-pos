import { InMemoryEventBus } from '../core/events/in-memory-event-bus';
import { CompleteSale } from '../core/use-cases/checkout/complete-sale';
import { createDemoState } from '../infrastructure/database/demo-seed';
import { InMemoryDatabase } from '../infrastructure/repositories/in-memory/in-memory-database';
import { SystemClock, UuidV7Generator } from '../infrastructure/system/system-clock';

const demoDatabase = new InMemoryDatabase(createDemoState());
const eventBus = new InMemoryEventBus();

const activeUser = demoDatabase.state.users.find((user) => user.id === 'user-ana');
const activeShift = demoDatabase.state.shifts.find((shift) => shift.id === 'shift-ana-001');

if (!activeUser || !activeShift) {
  throw new Error('No se pudo inicializar el usuario y turno de demostración.');
}

export const appContainer = {
  businessName: 'Abarrotes La Esquina',
  products: demoDatabase.repositories.products,
  customers: demoDatabase.repositories.customers,
  eventBus,
  activeUser,
  activeShift,
  checkout: new CompleteSale({
    unitOfWork: demoDatabase,
    clock: new SystemClock(),
    idGenerator: new UuidV7Generator(),
    eventBus,
  }),
} as const;
