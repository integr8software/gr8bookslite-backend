import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { SaveWarehouseStockOpeningDto } from './dto/save-warehouse-stock-opening.dto';
import { WarehouseStockResponseDto } from './dto/warehouse-stock-response.dto';
import { WarehouseStockService } from './warehouse-stock.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Warehouse Stock')
@Controller({ path: 'inventory/warehouse-stock', version: '1' })
export class WarehouseStockController {
  constructor(private readonly stock: WarehouseStockService) {}

  @Get()
  @ApiOkResponse({ type: WarehouseStockResponseDto })
  findAll(@CurrentUser() user: AuthUser): Promise<WarehouseStockResponseDto> {
    return this.stock.findAll(user);
  }

  @Put('opening')
  @ApiOkResponse({ type: WarehouseStockResponseDto })
  saveOpening(@CurrentUser() user: AuthUser, @Body() dto: SaveWarehouseStockOpeningDto): Promise<WarehouseStockResponseDto> {
    return this.stock.saveOpening(user, dto);
  }
}
