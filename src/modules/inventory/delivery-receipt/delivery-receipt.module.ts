import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../auth/auth.module';
import { DeliveryReceiptController } from './delivery-receipt.controller';
import { DeliveryReceiptService } from './delivery-receipt.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [DeliveryReceiptController],
  providers: [DeliveryReceiptService],
})
export class DeliveryReceiptModule {}
