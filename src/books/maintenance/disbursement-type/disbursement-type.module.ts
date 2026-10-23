import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { DisbursementTypeLookupService } from './lookups/disbursement-type-lookup.service';
import { DisbursementTypeController } from './disbursement-type.controller';
import { DisbursementTypeService } from './disbursement-type.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [DisbursementTypeController],
  providers: [DisbursementTypeService, DisbursementTypeLookupService],
  exports: [DisbursementTypeService, DisbursementTypeLookupService],
})
export class DisbursementTypeModule {}
