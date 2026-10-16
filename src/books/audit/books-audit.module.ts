import { APP_INTERCEPTOR } from '@nestjs/core';
import { FinancialRequestContextInterceptor } from './financial-request-context';
import { Global, Module } from '@nestjs/common';
import { WorkspaceAuditLogsModule } from '../../core/workspace/audit-logs/workspace-audit-logs.module';
import { BooksAuditTransactionService } from './books-audit-transaction.service';

@Global()
@Module({
  imports: [WorkspaceAuditLogsModule],
  providers: [BooksAuditTransactionService, { provide: APP_INTERCEPTOR, useClass: FinancialRequestContextInterceptor }],
  exports: [BooksAuditTransactionService],
})
export class BooksAuditModule {}
