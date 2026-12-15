import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../common/access/access-control.module';
import { PrismaModule } from '../../prisma/prisma.module';
import { AddressModule } from '../../core/address/address.module';
import { AuthModule } from '../../core/auth/auth.module';
import { PartyLookupService } from './lookups/party-lookup.service';
import { PartiesController } from './parties.controller';
import { PartiesService } from './parties.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, AddressModule],
  controllers: [PartiesController],
  providers: [PartiesService, PartyLookupService],
  exports: [PartiesService, PartyLookupService],
})
export class PartiesModule {}
