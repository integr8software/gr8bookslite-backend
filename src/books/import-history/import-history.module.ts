import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../common/access/access-control.module';
import { AuthModule } from '../../core/auth/auth.module';
import { PrismaModule } from '../../prisma/prisma.module';
import { ImportHistoryController } from './import-history.controller';
import { ImportHistoryService } from './import-history.service';
import { TransactionUploadHeaderAnalysisService } from './transaction-upload-header-analysis.service';
import { MasterImportHeaderAnalysisService } from './master-import-header-analysis.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [ImportHistoryController],
  providers: [ImportHistoryService, TransactionUploadHeaderAnalysisService, MasterImportHeaderAnalysisService],
})
export class ImportHistoryModule {}
