import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { CreditDebitTypesController } from './credit-debit-types.controller';
import { CreditDebitTypesService } from './credit-debit-types.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [CreditDebitTypesController],
  providers: [CreditDebitTypesService],
  exports: [CreditDebitTypesService],
})
export class CreditDebitTypesModule {}
