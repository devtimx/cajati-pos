import type { Customer } from '../../domain/entities';
import { AppError } from '../../domain/errors';
import { assertRole } from '../../domain/authorization';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { Clock, IdGenerator } from '../../ports/system';
import { reactivateCustomerSchema } from '../../validators/customers';

export interface ReactivateCustomerDependencies {
  unitOfWork: CheckoutUnitOfWork;
  clock: Clock;
  idGenerator: IdGenerator;
}

export class ReactivateCustomer {
  constructor(private readonly dependencies: ReactivateCustomerDependencies) {}

  async execute(rawRequest: { actorUserId: string; customerId: string }): Promise<Customer> {
    const input = reactivateCustomerSchema.parse(rawRequest);

    return this.dependencies.unitOfWork.run(async (repositories) => {
      const actor = await repositories.users.findById(input.actorUserId);
      assertRole(actor, ['ADMIN', 'SUPERVISOR'], {
        action: 'reactivar clientes',
        actorUserId: input.actorUserId,
      });

      const existing = await repositories.customers.findById(input.customerId);
      if (!existing) {
        throw new AppError('CUSTOMER_NOT_FOUND', 'No se encontró el cliente.', {
          customerId: input.customerId,
        });
      }

      const now = this.dependencies.clock.now();
      const updated: Customer = { ...existing, active: true, updatedAt: now };
      await repositories.customers.update(updated);
      await repositories.auditLogs.append({
        id: this.dependencies.idGenerator.newId(),
        userId: actor.id,
        authorizerUserId: null,
        action: 'CUSTOMER_REACTIVATE',
        entityType: 'CUSTOMER',
        entityId: updated.id,
        detailsJson: JSON.stringify({ name: updated.name }),
        createdAt: now,
      });

      return updated;
    });
  }
}
