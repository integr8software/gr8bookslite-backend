import { BooksPrismaService } from '../../src/prisma/books-prisma.service';
import { CorePrismaService } from '../../src/prisma/core-prisma.service';
import { CoreLookupService } from '../../src/core/access/core-lookup.service';
import { BooksContextService } from '../../src/core/access/books-context.service';
import { CompanyAccessResolver } from '../../src/common/access/company-access/company-access-resolver.service';
import { EntitlementService } from '../../src/common/access/entitlements/entitlement.service';
import { PermissionService } from '../../src/common/access/permissions/permission.service';

/** Keep existing query fixtures while exercising real Core authorization/name lookup helpers. */
export function booksPersistence(prisma: unknown): [BooksPrismaService, CoreLookupService] {
  const core = { persistence: prisma } as CorePrismaService;
  const context = new BooksContextService({} as CompanyAccessResolver, new EntitlementService(), new PermissionService(), core);
  return [{ persistence: prisma } as BooksPrismaService, new CoreLookupService(core, context)];
}
