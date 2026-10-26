import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { OcrMaintenanceController } from './ocr-maintenance.controller';
import { OcrMaintenanceService } from './ocr-maintenance.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [OcrMaintenanceController],
  providers: [OcrMaintenanceService],
  exports: [OcrMaintenanceService],
})
export class OcrMaintenanceModule {}
