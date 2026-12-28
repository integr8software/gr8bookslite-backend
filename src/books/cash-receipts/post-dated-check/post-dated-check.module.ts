import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { RealtimeModule } from '../../../core/realtime/realtime.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { PostDatedCheckController } from './post-dated-check.controller';
import { PostDatedCheckService } from './post-dated-check.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, RealtimeModule],
  controllers: [PostDatedCheckController],
  providers: [PostDatedCheckService],
})
export class PostDatedCheckModule {}
