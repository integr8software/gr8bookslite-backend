import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { Injectable } from '@nestjs/common';
import { ProjectMaintenanceStatus } from '#gr8neo/prisma/books';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { getActiveCompanyId } from '../../../../common/utils/module-access.util';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { GetProjectMaintenanceListQueryDto } from '../dto/get-project-maintenance-list-query.dto';

@Injectable()
export class ProjectMaintenanceLookupService {
  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  private get prisma() {
    return this.prismaProvider.persistence;
  }

  async findOptionsForCompanyUser(user: AuthUser, query: Pick<GetProjectMaintenanceListQueryDto, 'search'>) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);

    return {
      projects: await this.findOptions({
        companyId,
        search: query.search,
      }),
    };
  }

  async findOptions({ companyId, search }: { companyId: number; search?: string }) {
    const normalizedSearch = search?.trim();
    const projects = await this.prisma.projectMaintenance.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: ProjectMaintenanceStatus.ACTIVE,
        ...(normalizedSearch
          ? {
              OR: [
                { projectCode: { contains: normalizedSearch, mode: 'insensitive' } },
                { projectName: { contains: normalizedSearch, mode: 'insensitive' } },
                { address: { contains: normalizedSearch, mode: 'insensitive' } },
                { projectDescription: { contains: normalizedSearch, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        projectCode: true,
        projectName: true,
        address: true,
        projectDescription: true,
        status: true,
      },
      orderBy: [{ projectName: 'asc' }, { id: 'asc' }],
    });

    return projects.map((project) => ({
      id: project.id.toString(),
      projectCode: project.projectCode,
      projectName: project.projectName,
      name: project.projectName,
      address: project.address,
      description: project.projectDescription ?? '',
      status: project.status,
    }));
  }
}
