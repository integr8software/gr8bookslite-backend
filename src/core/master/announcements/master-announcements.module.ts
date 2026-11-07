import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../auth/auth.module';
import { NotificationsModule } from '../../notifications/notifications.module';
import { MasterAnnouncementsController } from './master-announcements.controller';
import { MasterAnnouncementsService } from './master-announcements.service';

@Module({
  imports: [PrismaModule, AuthModule, AccessControlModule, NotificationsModule],
  controllers: [MasterAnnouncementsController],
  providers: [MasterAnnouncementsService],
  exports: [MasterAnnouncementsService],
})
export class MasterAnnouncementsModule {}
