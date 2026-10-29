import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { EntitlementModule } from '../../../common/access/entitlements/entitlement.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { ModuleSettingsController } from './module-settings.controller';
import { ModuleSettingsService } from './module-settings.service';

@Module({
  imports: [PrismaModule, AccessControlModule, EntitlementModule, AuthModule],
  controllers: [ModuleSettingsController],
  providers: [ModuleSettingsService],
  exports: [ModuleSettingsService],
})
export class ModuleSettingsModule {}
