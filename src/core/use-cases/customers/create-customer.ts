import type { Customer } from '../../domain/entities';
import { assertRole } from '../../domain/authorization';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { Clock, IdGenerator } from '../../ports/system';
import { createCustomerSchema, type CreateCustomerRequest } from '../../validators/customers';

export interface CreateCustomerDependencies {
  unitOfWork: CheckoutUnitOfWork;
  clock: Clock;
  idGenerator: IdGenerator;
}

export class CreateCustomer {
  constructor(private readonly dependencies: CreateCustomerDependencies) {}

  async execute(rawRequest: CreateCustomerRequest): Promise<Customer> {
    const input = createCustomerSchema.parse(rawRequest);

    return this.dependencies.unitOfWork.run(async (repositories) => {
      const actor = await repositories.users.findById(input.actorUserId);
      assertRole(actor, ['ADMIN', 'SUPERVISOR'], {
        action: 'crear clientes',
        actorUserId: input.actorUserId,
      });

      const now = this.dependencies.clock.now();
      const customer: Customer = {
        id: this.dependencies.idGenerator.newId(),
        name: input.name,
        phone: input.phone?.trim() || null,
        rfc: input.rfc?.trim() || null,
        fiscalRegime: input.fiscalRegime?.trim() || null,
        zipCode: input.zipCode?.trim() || null,
        creditLimitCents: input.creditLimitCents,
        currentDebtCents: 0,
        active: true,
        createdAt: now,
        updatedAt: now,
      };

      await repositories.customers.save(customer);
      await repositories.auditLogs.append({
        id: this.dependencies.idGenerator.newId(),
        userId: actor.id,
        authorizerUserId: null,
        action: 'CUSTOMER_CREATE',
        entityType: 'CUSTOMER',
        entityId: customer.id,
        detailsJson: JSON.stringify({
          name: customer.name,
          creditLimitCents: customer.creditLimitCents,
        }),
        createdAt: now,
      });

      return customer;
    });
  }
}
