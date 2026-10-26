import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { CreateModuleFieldDto, SaveModuleFieldsDto } from './dto/field-management.dto';
import { FieldManagementService } from './field-management.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Field Management')
@Controller({
  path: 'system-administration/field-management',
  version: '1',
})
export class FieldManagementController {
  constructor(private readonly fieldManagementService: FieldManagementService) {}

  @Get()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiOperation({ summary: 'List module field configurations' })
  @ApiOkResponse({ description: 'Module field configurations retrieved.' })
  findAll() {
    return this.fieldManagementService.findAll();
  }

  @Patch('modules/:moduleId/fields')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: 'Save module field configurations' })
  @ApiOkResponse({ description: 'Module field configurations saved.' })
  saveFields(@Param('moduleId', ParseIntPipe) moduleId: number, @Body() dto: SaveModuleFieldsDto) {
    return this.fieldManagementService.saveModuleFields(moduleId, dto);
  }

  @Post('modules/:moduleId/fields')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: 'Create a custom module field' })
  @ApiCreatedResponse({ description: 'Custom module field created.' })
  createField(@Param('moduleId', ParseIntPipe) moduleId: number, @Body() dto: CreateModuleFieldDto) {
    return this.fieldManagementService.createModuleField(moduleId, dto);
  }
}
