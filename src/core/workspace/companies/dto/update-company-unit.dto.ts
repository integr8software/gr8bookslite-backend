import { IsBoolean, IsEmail, IsInt, IsOptional, IsString, Matches, MinLength } from 'class-validator';

import { TinPattern, TinInvalidMessage } from '../../../../common/constants/tin.constant';
const ContactNumberPattern = /^\+63 [\d ]{7,14}$/;

export class UpdateCompanyUnitDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  name?: string;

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
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsInt()
  parentUnitId?: number;
}
