import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { TermsLookupService } from './lookups/terms-lookup.service';
import { PaymentTermsController } from './payment-terms.controller';
import { PaymentTermsService } from './payment-terms.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [PaymentTermsController],
  providers: [PaymentTermsService, TermsLookupService],
  exports: [PaymentTermsService, TermsLookupService],
})
export class PaymentTermsModule {}
