import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { CreateVehicleTypeDto } from './dto/create-vehicle-type.dto';
import { GetVehicleTypeListQueryDto } from './dto/get-vehicle-type-list-query.dto';
import { UpdateVehicleTypeStatusDto } from './dto/update-vehicle-type-status.dto';
import { UpdateVehicleTypeDto } from './dto/update-vehicle-type.dto';
import {
  SaveVehicleTypeResponseDto,
  VehicleTypeContainerResponseDto,
  VehicleTypeListResponseDto,
  VehicleTypeOptionsResponseDto,
} from './dto/vehicle-type-response.dto';
import { VehicleTypeService } from './vehicle-type.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Vehicle Types')
@Controller({
  path: 'delivery-vehicle-management/vehicle-types',
  version: '1',
})
export class VehicleTypeController {
  constructor(private readonly vehicleTypeService: VehicleTypeService) {}

  @Get()
  @ApiOperation({ summary: 'Get paginated list of vehicle types' })
  @ApiOkResponse({ type: VehicleTypeListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetVehicleTypeListQueryDto) {
    return this.vehicleTypeService.findAll(user, query);
  }

  @Get('options')
  @ApiOperation({ summary: 'Get active vehicle type options' })
  @ApiOkResponse({ type: VehicleTypeOptionsResponseDto })
  findOptions(@CurrentUser() user: AuthUser) {
    return this.vehicleTypeService.findOptions(user);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get vehicle type details by ID' })
  @ApiOkResponse({ type: VehicleTypeContainerResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.vehicleTypeService.findOne(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a vehicle type' })
  @ApiCreatedResponse({ type: SaveVehicleTypeResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateVehicleTypeDto) {
    return this.vehicleTypeService.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a vehicle type' })
  @ApiOkResponse({ type: SaveVehicleTypeResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateVehicleTypeDto) {
    return this.vehicleTypeService.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Activate or deactivate a vehicle type' })
  @ApiOkResponse({ type: SaveVehicleTypeResponseDto })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateVehicleTypeStatusDto) {
    return this.vehicleTypeService.updateStatus(user, id, dto);
  }
}
