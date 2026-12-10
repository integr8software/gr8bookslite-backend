import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { ResponsibilityCenterLookupService } from './lookups/responsibility-center-lookup.service';
import { ResponsibilityCentersController } from './responsibility-centers.controller';
import { ResponsibilityCentersService } from './responsibility-centers.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [ResponsibilityCentersController],
  providers: [ResponsibilityCentersService, ResponsibilityCenterLookupService],
  exports: [ResponsibilityCentersService, ResponsibilityCenterLookupService],
})
export class ResponsibilityCentersModule {}
