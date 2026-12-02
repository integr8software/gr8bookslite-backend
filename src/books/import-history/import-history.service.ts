import { BadRequestException, Injectable } from '@nestjs/common';
import { PermissionAction } from '../../common/enums/permission-action.enum';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { getActiveCompanyId } from '../../common/utils/module-access.util';
import { canAccessModuleAction, ensureModuleAction } from '../../common/utils/module-permissions.util';
import { CoreLookupService } from '../../core/access/core-lookup.service';
import { RecordImportHistoryDto } from './dto/record-import-history.dto';
import { ImportHistoryModules, type ImportHistoryModuleKey } from './import-history.constants';

@Injectable()
export class ImportHistoryService {
  constructor(private readonly core: CoreLookupService) {}

  private async authorize(user: AuthUser, moduleKey: string, action: PermissionAction) {
    if (!(moduleKey in ImportHistoryModules)) throw new BadRequestException('Unknown import module.');
    const module = ImportHistoryModules[moduleKey as ImportHistoryModuleKey];
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const canEditMaterialRequest =
      moduleKey === 'material-request' && action === PermissionAction.CREATE && canAccessModuleAction(user, companyId, module.code, PermissionAction.UPDATE);
    if (!canEditMaterialRequest) {
      ensureModuleAction(user, companyId, module.code, action, `You do not have permission to access ${module.name} imports.`);
    }
    return { companyId, module };
  }

  async findAll(user: AuthUser, moduleKey: string) {
    const { companyId } = await this.authorize(user, moduleKey, PermissionAction.VIEW);
    const logs = await this.core.findManyAuditLogs({
      where: { companyId, entityType: 'ModuleImport', entityId: moduleKey },
      include: { actorUser: { select: { name: true, email: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 100,
    });
    return {
      uploads: logs.map((log) => {
        const metadata = log.metadata && typeof log.metadata === 'object' && !Array.isArray(log.metadata) ? log.metadata : {};
        const records = Array.isArray(metadata.records) ? metadata.records.filter((value): value is string => typeof value === 'string') : [];
        return {
          id: log.id.toString(),
          fileName: typeof metadata.fileName === 'string' ? metadata.fileName : 'Unknown source',
          mode: typeof metadata.mode === 'string' ? metadata.mode : 'all-rows',
          attemptedCount: typeof metadata.attemptedCount === 'number' ? metadata.attemptedCount : 0,
          importedCount: records.length,
          records,
          failureReason: typeof metadata.failureReason === 'string' ? metadata.failureReason : null,
          actorName:
            (typeof metadata.actorName === 'string' && metadata.actorName.trim()) || log.actorUser?.name?.trim() || log.actorUser?.email || 'Unknown user',
          actorEmail: (typeof metadata.actorEmail === 'string' && metadata.actorEmail.trim()) || log.actorUser?.email || null,
          createdAt: log.createdAt.toISOString(),
        };
      }),
    };
  }

  async record(user: AuthUser, moduleKey: string, dto: RecordImportHistoryDto) {
    const { companyId, module } = await this.authorize(user, moduleKey, PermissionAction.CREATE);
    if (dto.records.length > dto.attemptedCount) throw new BadRequestException('Imported count exceeds attempted count.');
    const [uploader] = await this.core.users([user.id]);
    const log = await this.core.createAuditLog({
      data: {
        companyId,
        actorUserId: user.id,
        action: dto.failureReason ? (dto.records.length ? 'UPLOAD_PARTIAL' : 'UPLOAD_FAILED') : 'UPLOAD',
        entityType: 'ModuleImport',
        entityId: moduleKey,
        metadata: {
          module: module.name,
          actorName: uploader?.name?.trim() || uploader?.email || null,
          actorEmail: uploader?.email || null,
          fileName: dto.fileName.trim() || 'Manual entry',
          mode: dto.mode,
          attemptedCount: dto.attemptedCount,
          records: dto.records.map((record) => record.trim().slice(0, 150)),
          failureReason: dto.failureReason?.trim() || null,
        },
      },
    });
    return { id: log.id.toString() };
  }
}
