import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { PcfRfFundController } from './pcf-rf-fund.controller';
import { PcfRfFundService } from './pcf-rf-fund.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [PcfRfFundController],
  providers: [PcfRfFundService],
  exports: [PcfRfFundService],
})
export class PcfRfFundModule {}
