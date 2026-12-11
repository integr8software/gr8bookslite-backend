import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { CompanyCurrencyModule } from '../../../common/currency/company-currency.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { CurrencyDenominationController } from './currency-denomination.controller';
import { CurrencyDenominationService } from './currency-denomination.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, CompanyCurrencyModule],
  controllers: [CurrencyDenominationController],
  providers: [CurrencyDenominationService],
  exports: [CurrencyDenominationService],
})
export class CurrencyDenominationModule {}
