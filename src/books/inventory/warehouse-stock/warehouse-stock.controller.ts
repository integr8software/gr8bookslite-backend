import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { SaveWarehouseStockOpeningDto } from './dto/save-warehouse-stock-opening.dto';
import { WarehouseStockService } from './warehouse-stock.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Warehouse Stock')
@Controller({ path: 'inventory/warehouse-stock', version: '1' })
export class WarehouseStockController {
  constructor(private readonly stock: WarehouseStockService) {}

  @Get()
  findAll(@CurrentUser() user: AuthUser) {
    return this.stock.findAll(user);
  }

  @Put('opening')
  saveOpening(@CurrentUser() user: AuthUser, @Body() dto: SaveWarehouseStockOpeningDto) {
    return this.stock.saveOpening(user, dto);
  }
}
