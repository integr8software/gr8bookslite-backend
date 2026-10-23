import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { SalesInvoiceController } from './sales-invoice.controller';
import { SalesInvoiceService } from './sales-invoice.service';

@Module({ imports: [PrismaModule, AccessControlModule, AuthModule], controllers: [SalesInvoiceController], providers: [SalesInvoiceService] })
export class SalesInvoiceModule {}
