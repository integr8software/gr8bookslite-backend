import { Global, Module } from '@nestjs/common';
import { CorePrismaService } from './core-prisma.service';
import { BooksPrismaService } from './books-prisma.service';
import { PayrollPrismaService } from './payroll-prisma.service';
import { CrmPrismaService } from './crm-prisma.service';

@Global()
@Module({
  providers: [CorePrismaService, BooksPrismaService, PayrollPrismaService, CrmPrismaService],
  exports: [CorePrismaService, BooksPrismaService, PayrollPrismaService, CrmPrismaService],
})
export class PrismaModule {}
