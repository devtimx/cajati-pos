import type { BusinessSettings } from '../../domain/entities';
import { assertRole } from '../../domain/authorization';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { Clock, IdGenerator } from '../../ports/system';
import {
  updateBusinessSettingsSchema,
  type UpdateBusinessSettingsRequest,
} from '../../validators/settings';

export interface UpdateBusinessSettingsDependencies {
  unitOfWork: CheckoutUnitOfWork;
  clock: Clock;
  idGenerator: IdGenerator;
}

export class UpdateBusinessSettings {
  constructor(private readonly dependencies: UpdateBusinessSettingsDependencies) {}

  async execute(rawRequest: UpdateBusinessSettingsRequest): Promise<BusinessSettings> {
    const input = updateBusinessSettingsSchema.parse(rawRequest);

    return this.dependencies.unitOfWork.run(async (repositories) => {
      const actor = await repositories.users.findById(input.actorUserId);
      assertRole(actor, ['ADMIN'], {
        action: 'editar la configuración del negocio',
        actorUserId: input.actorUserId,
      });

      const current = await repositories.settings.get();
      const updated: BusinessSettings = {
        businessName: input.businessName,
        rfc: input.rfc?.trim() || '',
        address: input.address?.trim() || '',
        phone: input.phone?.trim() || '',
        ticketFooter: input.ticketFooter?.trim() || current.ticketFooter,
      };

      await repositories.settings.save(updated);
      await repositories.auditLogs.append({
        id: this.dependencies.idGenerator.newId(),
        userId: actor.id,
        authorizerUserId: null,
        action: 'SETTINGS_UPDATE',
        entityType: 'SETTINGS',
        entityId: null,
        detailsJson: JSON.stringify({
          businessName: updated.businessName,
          rfc: updated.rfc,
        }),
        createdAt: this.dependencies.clock.now(),
      });

      return updated;
    });
  }
}
