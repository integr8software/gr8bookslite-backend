import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { DisbursementTypeLookupService } from './lookups/disbursement-type-lookup.service';
import { DisbursementTypesController } from './disbursement-types.controller';
import { DisbursementTypesService } from './disbursement-types.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [DisbursementTypesController],
  providers: [DisbursementTypesService, DisbursementTypeLookupService],
  exports: [DisbursementTypesService, DisbursementTypeLookupService],
})
export class DisbursementTypesModule {}
