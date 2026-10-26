import { IsEmail, IsEnum, IsOptional, IsString, MinLength } from 'class-validator';
import { SystemRole } from '#gr8neo/prisma/core';

export class CreateUserDto {
  @IsString()
  name!: string;

  @IsEmail()
  email!: string;

  @IsOptional()
  @IsString()
  contactNumber?: string;

  @IsString()
  @MinLength(8)
  password!: string;

  @IsOptional()
  @IsEnum(SystemRole)
  systemRole?: SystemRole;
}
