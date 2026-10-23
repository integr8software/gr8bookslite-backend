import { Body, Controller, Get, Post, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { SaveOnboardingBillingDto } from './dto/save-onboarding-billing.dto';
import { SaveOnboardingCompanyDetailsDto } from './dto/save-onboarding-company-details.dto';
import { SelectOnboardingPlanDto } from './dto/select-onboarding-plan.dto';
import {
  CompleteOnboardingResponseDto,
  GetOnboardingDraftResponseDto,
  OnboardingPlansResponseDto,
  SaveOnboardingBillingResponseDto,
  SaveOnboardingCompanyDetailsResponseDto,
  SelectOnboardingPlanResponseDto,
  UploadOnboardingCompanyLogoResponseDto,
} from './dto/onboarding-response.dto';
import { OnboardingService } from './onboarding.service';
import type { UploadedLogoFile } from './types/uploaded-logo-file.type';

@ApiTags('Onboarding')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({
  path: 'onboarding',
  version: '1',
})
export class OnboardingController {
  constructor(private readonly onboardingService: OnboardingService) {}

  @Post('company-logo')
  @ApiOperation({ summary: 'Upload onboarding company logo' })
  @ApiCreatedResponse({ type: UploadOnboardingCompanyLogoResponseDto })
  @UseInterceptors(FileInterceptor('logo'))
  uploadCompanyLogo(@CurrentUser() user: AuthUser, @UploadedFile() file: UploadedLogoFile | undefined) {
    return this.onboardingService.uploadCompanyLogo(user, file);
  }

  @Get('plans')
  @ApiOperation({ summary: 'Get onboarding plans' })
  @ApiOkResponse({ type: OnboardingPlansResponseDto })
  getPlans() {
    return this.onboardingService.getPlans();
  }

  @Get('draft')
  @ApiOperation({ summary: 'Get onboarding draft' })
  @ApiOkResponse({ type: GetOnboardingDraftResponseDto })
  getDraft(@CurrentUser() user: AuthUser) {
    return this.onboardingService.getDraft(user);
  }

  @Post('plan')
  @ApiOperation({ summary: 'Select onboarding plan' })
  @ApiCreatedResponse({ type: SelectOnboardingPlanResponseDto })
  selectPlan(@CurrentUser() user: AuthUser, @Body() dto: SelectOnboardingPlanDto) {
    return this.onboardingService.selectPlan(user, dto);
  }

  @Post('billing')
  @ApiOperation({ summary: 'Save onboarding billing details' })
  @ApiCreatedResponse({ type: SaveOnboardingBillingResponseDto })
  saveBilling(@CurrentUser() user: AuthUser, @Body() dto: SaveOnboardingBillingDto) {
    return this.onboardingService.saveBilling(user, dto);
  }

  @Post('company-details')
  @ApiOperation({ summary: 'Save onboarding company details' })
  @ApiCreatedResponse({ type: SaveOnboardingCompanyDetailsResponseDto })
  saveCompanyDetails(@CurrentUser() user: AuthUser, @Body() dto: SaveOnboardingCompanyDetailsDto) {
    return this.onboardingService.saveCompanyDetails(user, dto);
  }

  @Post('complete')
  @ApiOperation({ summary: 'Complete onboarding' })
  @ApiCreatedResponse({ type: CompleteOnboardingResponseDto })
  complete(@CurrentUser() user: AuthUser) {
    return this.onboardingService.complete(user);
  }
}
