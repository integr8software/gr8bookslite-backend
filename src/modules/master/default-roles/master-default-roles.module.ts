import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../auth/auth.module';
import { MasterDefaultRolesController } from './master-default-roles.controller';
import { MasterDefaultRolesService } from './master-default-roles.service';

@Module({
  imports: [PrismaModule, AuthModule, AccessControlModule],
  controllers: [MasterDefaultRolesController],
  providers: [MasterDefaultRolesService],
  exports: [MasterDefaultRolesService],
})
export class MasterDefaultRolesModule {}
