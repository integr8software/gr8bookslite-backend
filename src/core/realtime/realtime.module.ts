import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { AccessControlModule } from '../../common/access/access-control.module';
import { AuthModule } from '../auth/auth.module';
import { RealtimeController } from './realtime.controller';
import { RealtimeDataChangedInterceptor } from './realtime-data-changed.interceptor';
import { RealtimeGateway } from './realtime.gateway';
import { RealtimeService } from './realtime.service';

@Module({
  // AuthModule does not export JwtModule, so sign/verify with an explicit per-call secret via a bare JwtModule.
  imports: [ConfigModule, AuthModule, AccessControlModule, JwtModule.register({})],
  controllers: [RealtimeController],
  providers: [RealtimeGateway, RealtimeService, { provide: APP_INTERCEPTOR, useClass: RealtimeDataChangedInterceptor }],
  exports: [RealtimeService],
})
export class RealtimeModule {}
