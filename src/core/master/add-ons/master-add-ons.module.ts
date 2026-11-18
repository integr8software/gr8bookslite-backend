import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { AuthModule } from '../../auth/auth.module';
import { MasterAddOnsController } from './master-add-ons.controller';
import { MasterAddOnsService } from './master-add-ons.service';

@Module({
  imports: [AuthModule, AccessControlModule],
  controllers: [MasterAddOnsController],
  providers: [MasterAddOnsService],
})
export class MasterAddOnsModule {}
