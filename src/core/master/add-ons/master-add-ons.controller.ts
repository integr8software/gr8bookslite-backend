import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../../common/decorators/roles.decorator';
import { AppRole } from '../../../common/enums/app-role.enum';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { CreateMasterAddOnDto, UpdateMasterAddOnStatusDto } from './dto/create-master-add-on.dto';
import { MasterAddOnCompanyGrantResponseDto, MasterAddOnMutationResponseDto, MasterAddOnsResponseDto } from './dto/master-add-on-response.dto';
import { UpdateMasterAddOnDto } from './dto/update-master-add-on.dto';
import { MasterAddOnsService } from './master-add-ons.service';

@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
@ApiTags('Master Add-Ons')
@Roles(AppRole.SUPER_ADMIN)
@Controller({
  path: 'master/add-ons',
  version: '1',
})
export class MasterAddOnsController {
  constructor(private readonly masterAddOnsService: MasterAddOnsService) {}

  @Get()
  @ApiOperation({ summary: 'List module add-ons and the built-in usage add-ons' })
  @ApiOkResponse({ description: 'Master add-ons retrieved.', type: MasterAddOnsResponseDto })
  listAddOns() {
    return this.masterAddOnsService.listAddOns();
  }

  @Post()
  @ApiOperation({ summary: 'Create a module add-on' })
  @ApiCreatedResponse({ description: 'Master add-on created.', type: MasterAddOnMutationResponseDto })
  createAddOn(@Body() dto: CreateMasterAddOnDto) {
    return this.masterAddOnsService.createAddOn(dto);
  }

  @Patch(':addOnId')
  @ApiOperation({ summary: 'Update a module add-on' })
  @ApiOkResponse({ description: 'Master add-on updated.', type: MasterAddOnMutationResponseDto })
  updateAddOn(@Param('addOnId', ParseIntPipe) addOnId: number, @Body() dto: UpdateMasterAddOnDto) {
    return this.masterAddOnsService.updateAddOn(addOnId, dto);
  }

  @Patch(':addOnId/status')
  @ApiOperation({ summary: 'Update a module add-on status' })
  @ApiOkResponse({ description: 'Master add-on status updated.', type: MasterAddOnMutationResponseDto })
  updateStatus(@Param('addOnId', ParseIntPipe) addOnId: number, @Body() dto: UpdateMasterAddOnStatusDto) {
    return this.masterAddOnsService.updateStatus(addOnId, dto);
  }

  @Post(':addOnId/companies/:companyId')
  @ApiOperation({ summary: 'Grant a module add-on to a company subscription' })
  @ApiCreatedResponse({ description: 'Add-on granted to the company.', type: MasterAddOnCompanyGrantResponseDto })
  grantToCompany(@Param('addOnId', ParseIntPipe) addOnId: number, @Param('companyId', ParseIntPipe) companyId: number) {
    return this.masterAddOnsService.grantToCompany(addOnId, companyId);
  }

  @Delete(':addOnId/companies/:companyId')
  @ApiOperation({ summary: 'Revoke a module add-on from a company subscription' })
  @ApiOkResponse({ description: 'Add-on revoked from the company.', type: MasterAddOnCompanyGrantResponseDto })
  revokeFromCompany(@Param('addOnId', ParseIntPipe) addOnId: number, @Param('companyId', ParseIntPipe) companyId: number) {
    return this.masterAddOnsService.revokeFromCompany(addOnId, companyId);
  }
}
