import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { ResponsibilityCenterLookupService } from './lookups/responsibility-center-lookup.service';
import { ResponsibilityCenterController } from './responsibility-center.controller';
import { ResponsibilityCenterService } from './responsibility-center.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [ResponsibilityCenterController],
  providers: [ResponsibilityCenterService, ResponsibilityCenterLookupService],
  exports: [ResponsibilityCenterService, ResponsibilityCenterLookupService],
})
export class ResponsibilityCenterModule {}
