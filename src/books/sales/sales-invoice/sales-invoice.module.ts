import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { SalesInvoiceController } from './sales-invoice.controller';
import { SalesInvoiceService } from './sales-invoice.service';
import { ModuleSettingsModule } from '../../system-administration/module-settings/module-settings.module';
import { SalesInvoiceSettingsController } from './settings/sales-invoice-settings.controller';
import { SalesInvoiceSettingsService } from './settings/sales-invoice-settings.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, ModuleSettingsModule],
  controllers: [SalesInvoiceController, SalesInvoiceSettingsController],
  providers: [SalesInvoiceService, SalesInvoiceSettingsService],
})
export class SalesInvoiceModule {}
