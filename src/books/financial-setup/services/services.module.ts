import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { ServicesLookupService } from './lookups/services-lookup.service';
import { ServicesController } from './services.controller';
import { ServicesService } from './services.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [ServicesController],
  providers: [ServicesService, ServicesLookupService],
  exports: [ServicesService, ServicesLookupService],
})
export class ServicesModule {}
