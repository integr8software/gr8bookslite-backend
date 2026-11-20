import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { SaveDeliveryReceiptDto } from './dto/save-delivery-receipt.dto';
import { UpdateDeliveryReceiptStatusDto } from './dto/update-delivery-receipt-status.dto';
import { ReverseDeliveryReceiptDto } from './dto/reverse-delivery-receipt.dto';
import { DeliveryReceiptService } from './delivery-receipt.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Delivery Receipt')
@Controller({ path: 'inventory/delivery-receipt', version: '1' })
export class DeliveryReceiptController {
  constructor(private readonly deliveryReceiptService: DeliveryReceiptService) {}

  @Get()
  @ApiOperation({ summary: 'List delivery receipts for the active company' })
  @ApiOkResponse({ description: 'Delivery receipts retrieved.' })
  findAll(@CurrentUser() user: AuthUser) {
    return this.deliveryReceiptService.findAll(user);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a delivery receipt by ID' })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.deliveryReceiptService.findOne(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a delivery receipt' })
  @ApiCreatedResponse({ description: 'Delivery receipt created.' })
  create(@CurrentUser() user: AuthUser, @Body() dto: SaveDeliveryReceiptDto) {
    return this.deliveryReceiptService.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a delivery receipt' })
  @ApiOkResponse({ description: 'Delivery receipt updated.' })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: SaveDeliveryReceiptDto) {
    return this.deliveryReceiptService.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update a delivery receipt status' })
  @ApiOkResponse({ description: 'Delivery receipt status updated.' })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateDeliveryReceiptStatusDto) {
    return this.deliveryReceiptService.updateStatus(user, id, dto);
  }

  @Post(':id/reverse')
  @ApiOperation({ summary: 'Reverse a posted delivery receipt (one time, audited); restores the deliverable Sales Order qty and stock' })
  @ApiOkResponse({ description: 'Delivery receipt reversed.' })
  reverse(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReverseDeliveryReceiptDto) {
    return this.deliveryReceiptService.reverse(user, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a delivery receipt' })
  @ApiOkResponse({ description: 'Delivery receipt deleted.' })
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.deliveryReceiptService.remove(user, id);
  }
}
