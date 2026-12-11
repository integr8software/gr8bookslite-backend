import type { VehicleType } from '#gr8neo/prisma/books';
import { SystemGeneratedAuditLabel } from '../../../../common/utils/audit-user.util';

export function mapVehicleType(vehicleType: VehicleType, userNames: Map<number, string>) {
  return {
    id: vehicleType.id.toString(),
    code: vehicleType.code,
    name: vehicleType.name,
    description: vehicleType.description ?? '',
    status: vehicleType.status,
    createdBy: vehicleType.createdByUserId === null ? SystemGeneratedAuditLabel : (userNames.get(vehicleType.createdByUserId) ?? null),
    createdAt: vehicleType.createdAt,
    updatedBy: (vehicleType.updatedByUserId && userNames.get(vehicleType.updatedByUserId)) ?? null,
    updatedAt: vehicleType.updatedAt,
  };
}
