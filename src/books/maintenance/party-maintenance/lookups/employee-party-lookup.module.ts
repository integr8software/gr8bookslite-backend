import { Module } from '@nestjs/common';
import { EmployeePartyLookupService } from './employee-party-lookup.service';

@Module({ providers: [EmployeePartyLookupService], exports: [EmployeePartyLookupService] })
export class EmployeePartyLookupModule {}
