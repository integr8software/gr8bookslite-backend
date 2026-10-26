import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { CollectionTypeLookupService } from './lookups/collection-type-lookup.service';
import { CollectionTypeController } from './collection-type.controller';
import { CollectionTypeService } from './collection-type.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [CollectionTypeController],
  providers: [CollectionTypeService, CollectionTypeLookupService],
  exports: [CollectionTypeService, CollectionTypeLookupService],
})
export class CollectionTypeModule {}
