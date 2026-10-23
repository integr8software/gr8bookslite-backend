import { Module } from '@nestjs/common';
import { BooksCompanyProvisioningService } from './books-company-provisioning.service';

@Module({
  providers: [BooksCompanyProvisioningService],
  exports: [BooksCompanyProvisioningService],
})
export class BooksCompanyProvisioningModule {}
