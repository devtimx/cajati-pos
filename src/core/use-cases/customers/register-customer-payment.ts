import { ALL_ROLES, assertRole } from '../../domain/authorization';
import type { CustomerPayment } from '../../domain/entities';
import { AppError } from '../../domain/errors';
import type { CashMovement } from '../../domain/entities';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { Clock, IdGenerator } from '../../ports/system';
import {
  customerPaymentSchema,
  listCustomerPaymentsSchema,
  type CustomerPaymentRequest,
} from '../../validators/customers';
import { loadOwnedShift } from '../shifts/shift-access';

export interface RegisterCustomerPaymentDependencies {
  unitOfWork: CheckoutUnitOfWork;
  clock: Clock;
  idGenerator: IdGenerator;
}

/**
 * Registers an abono against a customer's store credit. Cash abonos also write
 * a DEPOSIT cash movement so the shift's expected cash reconciles correctly.
 */
export class RegisterCustomerPayment {
  constructor(private readonly dependencies: RegisterCustomerPaymentDependencies) {}

  async execute(rawRequest: CustomerPaymentRequest): Promise<CustomerPayment> {
    const input = customerPaymentSchema.parse(rawRequest);

    return this.dependencies.unitOfWork.run(async (repositories) => {
      const [customer, user] = await Promise.all([
        repositories.customers.findById(input.customerId),
        repositories.users.findById(input.userId),
      ]);

      if (!customer) {
        throw new AppError('CUSTOMER_NOT_FOUND', 'No se encontró el cliente.', {
          customerId: input.customerId,
        });
      }
      if (!customer.active) {
        throw new AppError('CUSTOMER_INACTIVE', 'El cliente está dado de baja.', {
          customerId: customer.id,
        });
      }
      if (!user) {
        throw new AppError('USER_NOT_FOUND', 'No se encontró el usuario.', {
          userId: input.userId,
        });
      }
      if (!user.active) {
        throw new AppError('USER_INACTIVE', 'El usuario está desactivado.', {
          userId: user.id,
        });
      }
      if (input.amountCents > customer.currentDebtCents) {
        throw new AppError(
          'CUSTOMER_PAYMENT_EXCEEDS_DEBT',
          'El abono no puede ser mayor al saldo pendiente del cliente.',
          {
            customerId: customer.id,
            amountCents: input.amountCents,
            currentDebtCents: customer.currentDebtCents,
          },
        );
      }

      let shiftId: string | null = null;
      if (input.method === 'CASH') {
        if (!input.shiftId) {
          throw new AppError(
            'CUSTOMER_PAYMENT_SHIFT_REQUIRED',
            'Un abono en efectivo requiere un turno de caja abierto.',
            { customerId: customer.id },
          );
        }
        const { shift } = await loadOwnedShift(repositories, input.shiftId, input.userId, {
          requireOpen: true,
        });
        shiftId = shift.id;
      }

      const now = this.dependencies.clock.now();
      const payment: CustomerPayment = {
        id: this.dependencies.idGenerator.newId(),
        customerId: customer.id,
        userId: user.id,
        shiftId,
        amountCents: input.amountCents,
        method: input.method,
        reference: input.reference?.trim() || null,
        createdAt: now,
        syncStatus: 'PENDING',
      };

      await repositories.customers.applyPayment(payment);

      if (payment.method === 'CASH' && shiftId) {
        const movement: CashMovement = {
          id: this.dependencies.idGenerator.newId(),
          shiftId,
          userId: user.id,
          type: 'DEPOSIT',
          amountCents: payment.amountCents,
          referenceType: 'CUSTOMER_PAYMENT',
          referenceId: payment.id,
          notes: `Abono de ${customer.name}`,
          createdAt: now,
          syncStatus: 'PENDING',
        };
        await repositories.cashMovements.append(movement);
      }

      await repositories.auditLogs.append({
        id: this.dependencies.idGenerator.newId(),
        userId: user.id,
        authorizerUserId: null,
        action: 'CUSTOMER_PAYMENT',
        entityType: 'CUSTOMER',
        entityId: customer.id,
        detailsJson: JSON.stringify({
          paymentId: payment.id,
          amountCents: payment.amountCents,
          method: payment.method,
          shiftId,
        }),
        createdAt: now,
      });

      return payment;
    });
  }
}

export class ListCustomerPayments {
  constructor(private readonly unitOfWork: CheckoutUnitOfWork) {}

  async execute(rawRequest: {
    actorUserId: string;
    customerId: string;
  }): Promise<CustomerPayment[]> {
    const input = listCustomerPaymentsSchema.parse(rawRequest);
    return this.unitOfWork.run(async (repositories) => {
      const actor = await repositories.users.findById(input.actorUserId);
      assertRole(actor, ALL_ROLES, {
        action: 'consultar el historial de abonos',
        actorUserId: input.actorUserId,
      });
      return repositories.customers.listPayments(input.customerId);
    });
  }
}
