import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { BankReconciliationController } from './bank-reconciliation.controller';
import { BankReconciliationService } from './bank-reconciliation.service';
import { DisbursementVoucherModule } from '../../cash-disbursements/disbursement-voucher/disbursement-voucher.module';
import { OcrModule } from '../../ocr/ocr.module';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, DisbursementVoucherModule, OcrModule],
  controllers: [BankReconciliationController],
  providers: [BankReconciliationService],
})
export class BankReconciliationModule {}
