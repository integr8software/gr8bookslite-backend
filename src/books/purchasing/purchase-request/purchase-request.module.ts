import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { PurchaseRequestController } from './purchase-request.controller';
import { PurchaseRequestService } from './purchase-request.service';
import { PurchaseRequestImportAnalysisService } from './purchase-request-import-analysis.service';

@Module({
  imports: [ConfigModule, PrismaModule, AccessControlModule, AuthModule],
  controllers: [PurchaseRequestController],
  providers: [PurchaseRequestService, PurchaseRequestImportAnalysisService],
})
export class PurchaseRequestModule {}
