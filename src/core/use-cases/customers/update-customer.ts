import type { Customer } from '../../domain/entities';
import { AppError } from '../../domain/errors';
import { assertRole } from '../../domain/authorization';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { Clock, IdGenerator } from '../../ports/system';
import { updateCustomerSchema, type UpdateCustomerRequest } from '../../validators/customers';

export interface UpdateCustomerDependencies {
  unitOfWork: CheckoutUnitOfWork;
  clock: Clock;
  idGenerator: IdGenerator;
}

export class UpdateCustomer {
  constructor(private readonly dependencies: UpdateCustomerDependencies) {}

  async execute(rawRequest: UpdateCustomerRequest): Promise<Customer> {
    const input = updateCustomerSchema.parse(rawRequest);

    return this.dependencies.unitOfWork.run(async (repositories) => {
      const actor = await repositories.users.findById(input.actorUserId);
      assertRole(actor, ['ADMIN', 'SUPERVISOR'], {
        action: 'editar clientes',
        actorUserId: input.actorUserId,
      });

      const existing = await repositories.customers.findById(input.customerId);
      if (!existing) {
        throw new AppError('CUSTOMER_NOT_FOUND', 'No se encontró el cliente.', {
          customerId: input.customerId,
        });
      }

      if (input.creditLimitCents < existing.currentDebtCents) {
        throw new AppError(
          'INVALID_CREDIT_LIMIT',
          'El límite de crédito no puede ser menor al saldo pendiente actual.',
          {
            customerId: existing.id,
            creditLimitCents: input.creditLimitCents,
            currentDebtCents: existing.currentDebtCents,
          },
        );
      }

      const now = this.dependencies.clock.now();
      const updated: Customer = {
        ...existing,
        name: input.name,
        phone: input.phone?.trim() || null,
        rfc: input.rfc?.trim() || null,
        fiscalRegime: input.fiscalRegime?.trim() || null,
        zipCode: input.zipCode?.trim() || null,
        creditLimitCents: input.creditLimitCents,
        updatedAt: now,
      };

      await repositories.customers.update(updated);
      await repositories.auditLogs.append({
        id: this.dependencies.idGenerator.newId(),
        userId: actor.id,
        authorizerUserId: null,
        action: 'CUSTOMER_UPDATE',
        entityType: 'CUSTOMER',
        entityId: updated.id,
        detailsJson: JSON.stringify({
          name: updated.name,
          creditLimitCents: updated.creditLimitCents,
          currentDebtCents: updated.currentDebtCents,
        }),
        createdAt: now,
      });

      return updated;
    });
  }
}
