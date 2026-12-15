import type { Customer } from '../../domain/entities';
import { AppError } from '../../domain/errors';
import { assertRole } from '../../domain/authorization';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { Clock, IdGenerator } from '../../ports/system';
import { deactivateCustomerSchema } from '../../validators/customers';

export interface DeactivateCustomerDependencies {
  unitOfWork: CheckoutUnitOfWork;
  clock: Clock;
  idGenerator: IdGenerator;
}

type DeactivateCustomerRequest = { actorUserId: string; customerId: string };

export class DeactivateCustomer {
  constructor(private readonly dependencies: DeactivateCustomerDependencies) {}

  async execute(rawRequest: DeactivateCustomerRequest): Promise<Customer> {
    const input = deactivateCustomerSchema.parse(rawRequest);

    return this.dependencies.unitOfWork.run(async (repositories) => {
      const actor = await repositories.users.findById(input.actorUserId);
      assertRole(actor, ['ADMIN', 'SUPERVISOR'], {
        action: 'dar de baja clientes',
        actorUserId: input.actorUserId,
      });

      const existing = await repositories.customers.findById(input.customerId);
      if (!existing) {
        throw new AppError('CUSTOMER_NOT_FOUND', 'No se encontró el cliente.', {
          customerId: input.customerId,
        });
      }
      if (existing.currentDebtCents > 0) {
        throw new AppError(
          'CUSTOMER_HAS_DEBT',
          'No se puede dar de baja a un cliente con saldo pendiente.',
          { customerId: existing.id, currentDebtCents: existing.currentDebtCents },
        );
      }

      const now = this.dependencies.clock.now();
      const updated: Customer = { ...existing, active: false, updatedAt: now };
      await repositories.customers.update(updated);
      await repositories.auditLogs.append({
        id: this.dependencies.idGenerator.newId(),
        userId: actor.id,
        authorizerUserId: null,
        action: 'CUSTOMER_DEACTIVATE',
        entityType: 'CUSTOMER',
        entityId: updated.id,
        detailsJson: JSON.stringify({ name: updated.name }),
        createdAt: now,
      });

      return updated;
    });
  }
}
