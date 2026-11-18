import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { WarehouseStockController } from './warehouse-stock.controller';
import { WarehouseStockService } from './warehouse-stock.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [WarehouseStockController],
  providers: [WarehouseStockService],
})
export class WarehouseStockModule {}
