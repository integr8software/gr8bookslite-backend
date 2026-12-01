import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { AuthModule } from '../../auth/auth.module';
import { RealtimeModule } from '../../realtime/realtime.module';
import { MasterAnnouncementsController } from './master-announcements.controller';
import { MasterAnnouncementsService } from './master-announcements.service';

@Module({
  imports: [AuthModule, AccessControlModule, RealtimeModule],
  controllers: [MasterAnnouncementsController],
  providers: [MasterAnnouncementsService],
})
export class MasterAnnouncementsModule {}
