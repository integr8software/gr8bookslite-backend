import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { CustomizedReportsController } from './customized-reports.controller';
import { CustomizedReportsService } from './customized-reports.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [CustomizedReportsController],
  providers: [CustomizedReportsService],
  exports: [CustomizedReportsService],
})
export class CustomizedReportsModule {}
