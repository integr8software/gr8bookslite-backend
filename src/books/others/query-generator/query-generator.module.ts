import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { QueryGeneratorController } from './query-generator.controller';
import { QueryGeneratorService } from './query-generator.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [QueryGeneratorController],
  providers: [QueryGeneratorService],
})
export class QueryGeneratorModule {}
