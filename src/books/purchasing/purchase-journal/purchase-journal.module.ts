import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { PurchaseJournalController } from './purchase-journal.controller';
import { PurchaseJournalService } from './purchase-journal.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [PurchaseJournalController],
  providers: [PurchaseJournalService],
})
export class PurchaseJournalModule {}
