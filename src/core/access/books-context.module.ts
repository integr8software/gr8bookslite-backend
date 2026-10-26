import { CompanyUserDirectoryService } from './company-user-directory.service';
import { CoreLookupService } from './core-lookup.service';
import { Global, Module } from '@nestjs/common';
import { CompanyAccessResolverModule } from '../../common/access/company-access/company-access-resolver.module';
import { EntitlementModule } from '../../common/access/entitlements/entitlement.module';
import { PermissionModule } from '../../common/access/permissions/permission.module';
import { BooksContextService } from './books-context.service';

@Global()
@Module({
  imports: [CompanyAccessResolverModule, EntitlementModule, PermissionModule],
  providers: [BooksContextService, CoreLookupService, CompanyUserDirectoryService],
  exports: [BooksContextService, CoreLookupService, CompanyUserDirectoryService],
})
export class BooksContextModule {}
