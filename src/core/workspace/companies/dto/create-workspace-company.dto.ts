import { IsEnum, IsEmail, IsIn, IsInt, IsOptional, IsString, Matches, Max, Min, MinLength, ValidateNested, ValidateIf } from 'class-validator';
import { Type } from 'class-transformer';
import { BillingCycle, BillingMode } from '#gr8neo/prisma/core';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { OrganizationTypeOptions } from '../../../../common/constants/organization-type.constant';
import { TinPattern, TinInvalidMessage } from '../../../../common/constants/tin.constant';

const NamePattern = /^[\p{L}\p{M}]+(?:[ .'-]+[\p{L}\p{M}]+)*$/u;
const OptionalNamePattern = /^(?:$|[\p{L}\p{M}]+(?:[ .'-]+[\p{L}\p{M}]+)*)$/u;
const ContactNumberPattern = /^\+63 [\d ]{7,14}$/;
const DatePattern = /^\d{4}-\d{2}-\d{2}$/;
const PaymentMethodPattern = /^pm_[A-Za-z0-9]+$/;

export class CreateWorkspaceCompanyBillingDto {
  @IsOptional()
  @IsString()
  planCode?: string;

  @IsOptional()
  @IsEnum(BillingCycle)
  billingCycle?: BillingCycle;

  @IsOptional()
  @IsEmail()
  billingEmail?: string;

  @IsOptional()
  @IsEnum(BillingMode)
  billingMode?: BillingMode;

  @IsOptional()
  @Matches(PaymentMethodPattern, {
    message: 'Enter a valid PayMongo payment method reference.',
  })
  @IsString()
  paymentMethodId?: string;

  @IsOptional()
  @IsString()
  cardBrand?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}$/)
  cardLast4?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  cardExpiryMonth?: number;

  @IsOptional()
  @IsInt()
  @Min(2000)
  @Max(9999)
  cardExpiryYear?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  paymentAttemptId?: number;
}

export class CreateWorkspaceCompanyDto {
  @IsIn(['individual', 'non-individual'])
  taxpayerType!: 'individual' | 'non-individual';

  @ValidateIf((dto: CreateWorkspaceCompanyDto) => dto.taxpayerType === 'individual')
  @IsString()
  @MinLength(2)
  @Matches(NamePattern)
  lastName?: string;

  @ValidateIf((dto: CreateWorkspaceCompanyDto) => dto.taxpayerType === 'individual')
  @IsString()
  @MinLength(2)
  @Matches(NamePattern)
  firstName?: string;

  @IsOptional()
  @IsString()
  @Matches(OptionalNamePattern)
  middleName?: string;

  @ValidateIf((dto: CreateWorkspaceCompanyDto) => dto.taxpayerType === 'non-individual')
  @IsString()
  @MinLength(2)
  companyName?: string;

  @ValidateIf((dto: CreateWorkspaceCompanyDto) => dto.taxpayerType === 'non-individual')
  @ApiPropertyOptional({ enum: OrganizationTypeOptions })
  @IsIn(OrganizationTypeOptions)
  @IsString()
  @MinLength(2)
  nonIndividualType?: string;

  @ValidateIf((dto: CreateWorkspaceCompanyDto) => dto.taxpayerType === 'non-individual' && dto.nonIndividualType === 'Other')
  @IsString()
  @MinLength(2)
  nonIndividualTypeOther?: string;

  @IsOptional()
  @IsString()
  logoFileName?: string;

  @IsOptional()
  @IsString()
  logoMimeType?: string;

  @IsOptional()
  @IsString()
  logoStoragePath?: string;

  @IsOptional()
  @IsString()
  logoPublicUrl?: string;

  @IsString()
  @MinLength(5)
  address!: string;

  @ApiProperty({ example: 'PH' })
  @Matches(/^[A-Z]{2}$/, {
    message: 'Select a valid company country.',
  })
  @IsString()
  countryCode!: string;

  @ApiProperty({ example: 'PHP' })
  @Matches(/^[A-Z]{3}$/, {
    message: 'Select a valid base currency.',
  })
  @IsString()
  baseCurrencyCode!: string;

  @IsString()
  @Matches(TinPattern, { message: TinInvalidMessage })
  tin!: string;

  @IsEmail()
  email!: string;

  @IsString()
  @Matches(ContactNumberPattern)
  contactNumber!: string;

  @IsString()
  @Matches(DatePattern)
  reportStartDate!: string;

  @IsString()
  @Matches(DatePattern)
  reportEndDate!: string;

  @IsOptional()
  @IsString()
  website?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => CreateWorkspaceCompanyBillingDto)
  billing?: CreateWorkspaceCompanyBillingDto;
}
