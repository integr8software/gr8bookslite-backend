import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { getActiveCompanyId } from '../../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../../common/utils/module-permissions.util';
import { PermissionAction } from '../../../../common/enums/permission-action.enum';
import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { CompanyUserDirectoryService } from '../../../../core/access/company-user-directory.service';
import type { GetWarehouseAccessDirectoryQueryDto } from '../dto/get-warehouse-access-directory-query.dto';

@Injectable()
export class WarehouseAccessLookupService {
  constructor(
    private readonly directory: CompanyUserDirectoryService,
    private readonly core: CoreLookupService,
  ) {}

  async findDirectoryUsersForCompanyUser(user: AuthUser, query: GetWarehouseAccessDirectoryQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'WA', PermissionAction.VIEW, 'You do not have permission to manage warehouse access.');
    return this.findDirectoryUsers({ companyId, query });
  }

  async findDirectoryUsers(input: { companyId: number; query: GetWarehouseAccessDirectoryQueryDto }) {
    return this.directory.findDirectoryUsers(input);
  }
}
