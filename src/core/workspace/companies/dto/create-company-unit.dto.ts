import { IsEmail, IsIn, IsInt, IsOptional, IsString, Matches, MinLength } from 'class-validator';

import { TinPattern, TinInvalidMessage } from '../../../../common/constants/tin.constant';
const ContactNumberPattern = /^\+63 [\d ]{7,14}$/;

export class CreateCompanyUnitDto {
  @IsIn(['BRANCH', 'SATELLITE'])
  type!: 'BRANCH' | 'SATELLITE';

  @IsString()
  @MinLength(2)
  name!: string;

  @IsOptional()
  @IsString()
  code?: string;

  @IsOptional()
  @IsString()
  @Matches(TinPattern, { message: TinInvalidMessage })
  tin?: string;

  @IsOptional()
  @IsString()
  @MinLength(5)
  address?: string;

  @IsOptional()
  @IsString()
  @Matches(ContactNumberPattern)
  contactNumber?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsInt()
  parentUnitId?: number;

  /** Paid prorated add-on checkout, required when the plan charges for an extra branch. */
  @IsOptional()
  @IsInt()
  paymentAttemptId?: number;
}
