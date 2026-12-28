import { Type } from 'class-transformer';
import { IsBoolean, IsEmail, IsInt, IsOptional, IsString, MinLength } from 'class-validator';

export class LoginDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(8)
  password!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  companyId?: number;

  @IsOptional()
  @IsBoolean()
  rememberMe?: boolean;

  /** Sign out the user's session on any other device and continue with this login. */
  @IsOptional()
  @IsBoolean()
  forceLogin?: boolean;
}
