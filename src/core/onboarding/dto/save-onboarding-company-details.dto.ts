import { IsEmail, IsIn, IsOptional, IsString, Matches, MinLength, ValidateIf } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { OrganizationTypeOptions } from '../../../common/constants/organization-type.constant';

const NamePattern = /^[\p{L}\p{M}]+(?:[ .'-]+[\p{L}\p{M}]+)*$/u;
const OptionalNamePattern = /^(?:$|[\p{L}\p{M}]+(?:[ .'-]+[\p{L}\p{M}]+)*)$/u;
const TinPattern = /^\d{3}-\d{3}-\d{3}$|^\d{3}-\d{3}-\d{3}-\d{3}$|^\d{9}$|^\d{12}$/;
const ContactNumberPattern = /^\+63 \d{3} \d{3} \d{4}$/;
const DatePattern = /^\d{4}-\d{2}-\d{2}$/;

export class SaveOnboardingCompanyDetailsDto {
  @Matches(/^[A-Z]{2}$/, {
    message: 'Select a valid company country.',
  })
  @IsString()
  countryCode!: string;

  @Matches(/^[A-Z]{3}$/, {
    message: 'Select a valid base currency.',
  })
  @IsString()
  baseCurrencyCode!: string;

  @IsIn(['individual', 'non-individual'])
  taxpayerType!: 'individual' | 'non-individual';

  @ValidateIf((dto: SaveOnboardingCompanyDetailsDto) => dto.taxpayerType === 'individual')
  @Matches(NamePattern, {
    message: 'Last name must contain letters only.',
  })
  @IsString()
  @MinLength(2)
  lastName?: string;

  @ValidateIf((dto: SaveOnboardingCompanyDetailsDto) => dto.taxpayerType === 'individual')
  @Matches(NamePattern, {
    message: 'First name must contain letters only.',
  })
  @IsString()
  @MinLength(2)
  firstName?: string;

  @ValidateIf((dto: SaveOnboardingCompanyDetailsDto) => dto.taxpayerType === 'individual')
  @IsOptional()
  @Matches(OptionalNamePattern, {
    message: 'Middle name must contain letters only.',
  })
  @IsString()
  middleName?: string;

  @ValidateIf((dto: SaveOnboardingCompanyDetailsDto) => dto.taxpayerType === 'non-individual')
  @IsString()
  @MinLength(2)
  companyName?: string;

  @ValidateIf((dto: SaveOnboardingCompanyDetailsDto) => dto.taxpayerType === 'non-individual')
  @ApiPropertyOptional({ enum: OrganizationTypeOptions })
  @IsIn(OrganizationTypeOptions)
  @IsString()
  @MinLength(2)
  nonIndividualType?: string;

  @ValidateIf((dto: SaveOnboardingCompanyDetailsDto) => dto.taxpayerType === 'non-individual' && dto.nonIndividualType === 'Other')
  @IsString()
  @MinLength(2)
  nonIndividualTypeOther?: string;

  @IsString()
  @MinLength(1)
  logoName!: string;

  @IsOptional()
  @Matches(/^image\//, {
    message: 'Logo MIME type must be an image type.',
  })
  @IsString()
  logoMimeType?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  logoStoragePath?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  logoPublicUrl?: string;

  @IsString()
  @MinLength(5)
  address!: string;

  @Matches(TinPattern, {
    message: 'Enter a valid TIN in the format XXX-XXX-XXX or XXX-XXX-XXX-XXX.',
  })
  @IsString()
  tin!: string;

  @IsString()
  @IsEmail({}, { message: 'Enter a valid company email.' })
  companyEmail!: string;

  @Matches(ContactNumberPattern, {
    message: 'Enter a valid contact number in the format.',
  })
  @IsString()
  contactNumber!: string;

  @Matches(DatePattern, {
    message: 'Select a valid report start date.',
  })
  @IsString()
  reportStartDate!: string;

  @Matches(DatePattern, {
    message: 'Select a valid report end date.',
  })
  @IsString()
  reportEndDate!: string;

  @IsOptional()
  @Matches(/^$|^(https?:\/\/)?([a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}(\/.*)?$/, {
    message: 'Enter a valid website URL.',
  })
  @IsString()
  website?: string;
}
