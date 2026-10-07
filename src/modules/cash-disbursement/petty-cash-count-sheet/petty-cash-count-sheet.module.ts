import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { CompanyCurrencyModule } from '../../../common/currency/company-currency.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../auth/auth.module';
import { TablePreferencesModule } from '../../table-preferences/table-preferences.module';
import { PettyCashCountSheetController } from './petty-cash-count-sheet.controller';
import { PettyCashCountSheetService } from './petty-cash-count-sheet.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, CompanyCurrencyModule, TablePreferencesModule],
  controllers: [PettyCashCountSheetController],
  providers: [PettyCashCountSheetService],
  exports: [PettyCashCountSheetService],
})
export class PettyCashCountSheetModule {}
