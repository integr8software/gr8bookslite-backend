import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../common/access/access-control.module';
import { PrismaModule } from '../../prisma/prisma.module';
import { AuthModule } from '../../core/auth/auth.module';
import { AddressModule } from '../../core/address/address.module';
import { AccountDefaultsModule } from '../financial-setup/account-defaults/account-defaults.module';
import { ChartOfAccountsModule } from '../financial-setup/chart-of-accounts/chart-of-accounts.module';
import { CollectionTypesModule } from '../financial-setup/collection-types/collection-types.module';
import { DisbursementTypesModule } from '../financial-setup/disbursement-types/disbursement-types.module';
import { ServicesModule } from '../financial-setup/services/services.module';
import { CashAdvanceTypesModule } from '../financial-setup/cash-advance-types/cash-advance-types.module';
import { CreditDebitTypesModule } from '../financial-setup/credit-debit-types/credit-debit-types.module';
import { DiscountsModule } from '../financial-setup/discounts/discounts.module';
import { ModuleSettingsModule } from '../system-administration/module-settings/module-settings.module';
import { AccountingSetupController } from './accounting-setup.controller';
import { AccountingSetupService } from './accounting-setup.service';

@Module({
  imports: [
    PrismaModule,
    AccessControlModule,
    AuthModule,
    AddressModule,
    AccountDefaultsModule,
    ChartOfAccountsModule,
    DisbursementTypesModule,
    CollectionTypesModule,
    ServicesModule,
    CashAdvanceTypesModule,
    DiscountsModule,
    CreditDebitTypesModule,
    ModuleSettingsModule,
  ],
  controllers: [AccountingSetupController],
  providers: [AccountingSetupService],
})
export class AccountingSetupModule {}
