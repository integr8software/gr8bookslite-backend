import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MasterDefaultRoleApplicability } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export class MasterDefaultRolePermissionItemDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  moduleCode!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  canView?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  canCreate?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  canUpdate?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  canCancel?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  canUncancel?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  canExport?: boolean;
}

export class CreateMasterDefaultRoleDto {
  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  code?: string;

  @ApiProperty({ maxLength: 150 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name!: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiProperty({ enum: MasterDefaultRoleApplicability, default: MasterDefaultRoleApplicability.ALL })
  @IsEnum(MasterDefaultRoleApplicability)
  applicability!: MasterDefaultRoleApplicability;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiProperty({ type: [String] })
  @IsArray()
  @IsString({ each: true })
  systemCodes!: string[];

  @ApiProperty({ type: [MasterDefaultRolePermissionItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => MasterDefaultRolePermissionItemDto)
  permissions!: MasterDefaultRolePermissionItemDto[];

  @ApiPropertyOptional({ type: [Number], default: [] })
  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  companyIds?: number[];

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  syncToCompanies?: boolean;
}

export class UpdateMasterDefaultRoleDto {
  @ApiPropertyOptional({ maxLength: 150 })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  name?: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({ enum: MasterDefaultRoleApplicability })
  @IsOptional()
  @IsEnum(MasterDefaultRoleApplicability)
  applicability?: MasterDefaultRoleApplicability;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  systemCodes?: string[];

  @ApiPropertyOptional({ type: [MasterDefaultRolePermissionItemDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => MasterDefaultRolePermissionItemDto)
  permissions?: MasterDefaultRolePermissionItemDto[];

  @ApiPropertyOptional({ type: [Number] })
  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  companyIds?: number[];

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  syncToCompanies?: boolean;
}

export class UpdateMasterDefaultRoleStatusDto {
  @ApiProperty()
  @IsBoolean()
  isActive!: boolean;
}

export class QueryMasterDefaultRolesDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  system?: string;

  @ApiPropertyOptional({ enum: MasterDefaultRoleApplicability })
  @IsOptional()
  @IsEnum(MasterDefaultRoleApplicability)
  applicability?: MasterDefaultRoleApplicability;

  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE'] })
  @IsOptional()
  @IsString()
  status?: string;
}
