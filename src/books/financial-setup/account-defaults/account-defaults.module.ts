import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { AccountDefaultsController } from './account-defaults.controller';
import { AccountDefaultsService } from './account-defaults.service';
import { ModuleSettingsModule } from '../../system-administration/module-settings/module-settings.module';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, ModuleSettingsModule],
  controllers: [AccountDefaultsController],
  providers: [AccountDefaultsService],
  exports: [AccountDefaultsService],
})
export class AccountDefaultsModule {}
