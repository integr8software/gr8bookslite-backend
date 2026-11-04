import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../../common/decorators/roles.decorator';
import { AppRole } from '../../../common/enums/app-role.enum';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { CreateMasterPlanAndPackageDto } from './dto/create-master-plan-and-package.dto';
import { UpdateMasterPlanAndPackageDto, UpdateMasterPlanAndPackageStatusDto } from './dto/update-master-plan-and-package.dto';
import { MasterPlanAndPackagesService } from './master-plan-and-packages.service';

@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
@ApiTags('Master Plan and Packages')
@Roles(AppRole.SUPER_ADMIN)
@Controller({
  path: 'master/plan-and-packages',
  version: '1',
})
export class MasterPlanAndPackagesController {
  constructor(private readonly masterPlanAndPackagesService: MasterPlanAndPackagesService) {}

  @Get()
  @ApiOperation({ summary: 'List master subscription plans and packages' })
  @ApiOkResponse({ description: 'Master plans and packages retrieved.' })
  listPlans() {
    return this.masterPlanAndPackagesService.listPlans();
  }

  @Post()
  @ApiOperation({ summary: 'Create a master subscription plan and package' })
  @ApiCreatedResponse({ description: 'Master plan and package created.' })
  createPlan(@Body() dto: CreateMasterPlanAndPackageDto) {
    return this.masterPlanAndPackagesService.createPlan(dto);
  }

  @Patch(':planId')
  @ApiOperation({ summary: 'Update a master subscription plan and package' })
  @ApiOkResponse({ description: 'Master plan and package updated.' })
  updatePlan(@Param('planId', ParseIntPipe) planId: number, @Body() dto: UpdateMasterPlanAndPackageDto) {
    return this.masterPlanAndPackagesService.updatePlan(planId, dto);
  }

  @Patch(':planId/status')
  @ApiOperation({ summary: 'Update a master subscription plan and package status' })
  @ApiOkResponse({ description: 'Master plan and package status updated.' })
  updateStatus(@Param('planId', ParseIntPipe) planId: number, @Body() dto: UpdateMasterPlanAndPackageStatusDto) {
    return this.masterPlanAndPackagesService.updateStatus(planId, dto);
  }
}
