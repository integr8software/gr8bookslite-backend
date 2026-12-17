import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { CreateResponsibilityCenterDto } from './dto/create-responsibility-center.dto';
import { RecordResponsibilityCenterUploadDto } from './dto/record-responsibility-center-upload.dto';
import { RecordResponsibilityCenterUploadResponseDto, ResponsibilityCenterUploadHistoryResponseDto } from './dto/responsibility-center-upload-response.dto';
import { GetResponsibilityCenterListQueryDto } from './dto/get-responsibility-center-list-query.dto';
import { UpdateResponsibilityCenterStatusDto } from './dto/update-responsibility-center-status.dto';
import { UpdateResponsibilityCenterDto } from './dto/update-responsibility-center.dto';
import {
  ResponsibilityCenterClassificationsResponseDto,
  ResponsibilityCenterCodeSuggestionResponseDto,
  ResponsibilityCenterContainerResponseDto,
  ResponsibilityCenterListResponseDto,
  ResponsibilityCenterOptionsResponseDto,
  ResponsibilityCenterTreeResponseDto,
  ResponsibilityCenterTypesResponseDto,
  SaveResponsibilityCenterResponseDto,
} from './dto/responsibility-center-response.dto';
import { ResponsibilityCenterLookupService } from './lookups/responsibility-center-lookup.service';
import { ResponsibilityCentersService } from './responsibility-centers.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Responsibility Centers')
@Controller({
  path: 'financial-setup/responsibility-centers',
  version: '1',
})
export class ResponsibilityCentersController {
  constructor(
    private readonly responsibilityCentersService: ResponsibilityCentersService,
    private readonly responsibilityCenterLookupService: ResponsibilityCenterLookupService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Get paginated list of responsibility center records' })
  @ApiOkResponse({ type: ResponsibilityCenterListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetResponsibilityCenterListQueryDto) {
    return this.responsibilityCentersService.findAll(user, query);
  }

  @Get('options')
  @ApiOperation({ summary: 'Get responsibility center options' })
  @ApiOkResponse({ type: ResponsibilityCenterOptionsResponseDto })
  findOptions(@CurrentUser() user: AuthUser, @Query() query: GetResponsibilityCenterListQueryDto) {
    return this.responsibilityCenterLookupService.findOptionsForCompanyUser(user, query);
  }

  @Get('options/:type')
  @ApiOperation({ summary: 'Get responsibility center options by type' })
  @ApiOkResponse({ type: ResponsibilityCenterOptionsResponseDto })
  findOptionsByType(@CurrentUser() user: AuthUser, @Param('type') type: string, @Query() query: GetResponsibilityCenterListQueryDto) {
    return this.responsibilityCenterLookupService.findOptionsForCompanyUser(user, {
      ...query,
      typeId: type,
    });
  }

  @Get('tree')
  @ApiOperation({ summary: 'Get responsibility center tree' })
  @ApiOkResponse({ type: ResponsibilityCenterTreeResponseDto })
  findTree(@CurrentUser() user: AuthUser, @Query() query: GetResponsibilityCenterListQueryDto) {
    return this.responsibilityCentersService.findTree(user, query);
  }

  @Get('classifications')
  @ApiOperation({ summary: 'Get responsibility center classifications' })
  @ApiOkResponse({ type: ResponsibilityCenterClassificationsResponseDto })
  findClassifications(@CurrentUser() user: AuthUser) {
    return this.responsibilityCentersService.findClassifications(user);
  }

  @Get('types')
  @ApiOperation({ summary: 'Get responsibility center types' })
  @ApiOkResponse({ type: ResponsibilityCenterTypesResponseDto })
  findTypes(@CurrentUser() user: AuthUser, @Query('classificationId') classificationId?: string) {
    return this.responsibilityCentersService.findTypes(user, classificationId);
  }

  @Get('code-suggestion')
  @ApiOperation({ summary: 'Get suggested responsibility center code' })
  @ApiOkResponse({ type: ResponsibilityCenterCodeSuggestionResponseDto })
  suggestCode(@CurrentUser() user: AuthUser, @Query('typeId') typeId: string) {
    return this.responsibilityCentersService.suggestCode(user, typeId);
  }

  @Get('upload-history')
  @ApiOperation({ summary: 'Get responsibility center upload history and audit trail' })
  @ApiOkResponse({ type: ResponsibilityCenterUploadHistoryResponseDto })
  uploadHistory(@CurrentUser() user: AuthUser) {
    return this.responsibilityCentersService.getUploadHistory(user);
  }

  @Post('upload-history')
  @ApiOperation({ summary: 'Record a responsibility center upload result' })
  @ApiCreatedResponse({ type: RecordResponsibilityCenterUploadResponseDto })
  recordUpload(@CurrentUser() user: AuthUser, @Body() dto: RecordResponsibilityCenterUploadDto) {
    return this.responsibilityCentersService.recordUpload(user, dto);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get responsibility center details by ID' })
  @ApiOkResponse({ type: ResponsibilityCenterContainerResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.responsibilityCentersService.findOne(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a responsibility center record' })
  @ApiCreatedResponse({ type: SaveResponsibilityCenterResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateResponsibilityCenterDto) {
    return this.responsibilityCentersService.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a responsibility center record' })
  @ApiOkResponse({ type: SaveResponsibilityCenterResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateResponsibilityCenterDto) {
    return this.responsibilityCentersService.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update responsibility center status' })
  @ApiOkResponse({ type: SaveResponsibilityCenterResponseDto })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateResponsibilityCenterStatusDto) {
    return this.responsibilityCentersService.updateStatus(user, id, dto);
  }
}
