import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { CollectionTypeLookupService } from './lookups/collection-type-lookup.service';
import { CollectionTypesController } from './collection-types.controller';
import { CollectionTypesService } from './collection-types.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [CollectionTypesController],
  providers: [CollectionTypesService, CollectionTypeLookupService],
  exports: [CollectionTypesService, CollectionTypeLookupService],
})
export class CollectionTypesModule {}
