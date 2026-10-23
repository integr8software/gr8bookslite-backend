import { Body, Controller, Delete, Get, Param, Patch, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { OcrModuleConfigContainerResponseDto, OcrModuleConfigListResponseDto } from './dto/ocr-module-config-response.dto';
import { SaveOcrModuleConfigDto } from './dto/save-ocr-module-config.dto';
import { UpdateOcrStatusDto } from './dto/update-ocr-status.dto';
import { OcrMaintenanceService } from './ocr-maintenance.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('OCR Maintenance')
@Controller({
  path: 'system-administration/ocr-maintenance',
  version: '1',
})
export class OcrMaintenanceController {
  constructor(private readonly service: OcrMaintenanceService) {}

  @Get()
  @ApiOperation({ summary: 'Get all OCR module configurations for the active company' })
  @ApiOkResponse({ type: OcrModuleConfigListResponseDto })
  findAll(@CurrentUser() user: AuthUser) {
    return this.service.findAll(user);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get single OCR module configuration by ID' })
  @ApiOkResponse({ type: OcrModuleConfigContainerResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.findOne(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create new OCR module configuration' })
  @ApiCreatedResponse({ type: OcrModuleConfigContainerResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: SaveOcrModuleConfigDto) {
    return this.service.create(user, dto);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update existing OCR module configuration' })
  @ApiOkResponse({ type: OcrModuleConfigContainerResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: SaveOcrModuleConfigDto) {
    return this.service.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update OCR module configuration status' })
  @ApiOkResponse({ type: OcrModuleConfigContainerResponseDto })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateOcrStatusDto) {
    return this.service.updateStatus(user, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete OCR module configuration' })
  @ApiOkResponse({ description: 'Configuration deleted successfully' })
  delete(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.delete(user, id);
  }

  @Post('reset')
  @ApiOperation({ summary: 'Reset all OCR module configurations to system defaults' })
  @ApiOkResponse({ type: OcrModuleConfigListResponseDto })
  resetToDefaults(@CurrentUser() user: AuthUser) {
    return this.service.resetToDefaults(user);
  }
}
