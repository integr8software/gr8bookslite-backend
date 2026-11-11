import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../common/access/access-control.module';
import { AuthModule } from '../../core/auth/auth.module';
import { PrismaModule } from '../../prisma/prisma.module';
import { CrmLeadsController } from './crm-leads.controller';
import { CrmLeadsService } from './crm-leads.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [CrmLeadsController],
  providers: [CrmLeadsService],
  exports: [CrmLeadsService],
})
export class CrmLeadsModule {}
