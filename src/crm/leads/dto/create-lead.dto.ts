import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsEnum, IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { LeadSource, LeadStatus } from '#gr8neo/prisma/crm';

export class CreateLeadDto {
  @ApiProperty({ description: 'Company or organization name of the lead', example: 'Acme Corporation' })
  @IsString()
  @MaxLength(255)
  companyName!: string;

  @ApiProperty({ description: 'Primary contact person name', example: 'John Doe' })
  @IsString()
  @MaxLength(255)
  contactPerson!: string;

  @ApiPropertyOptional({ description: 'Contact position or job title', example: 'Purchasing Manager' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  position?: string;

  @ApiPropertyOptional({ description: 'Contact email address', example: 'johndoe@acme.com' })
  @Transform(({ value }) => (typeof value === 'string' && value.trim() === '' ? undefined : value))
  @IsOptional()
  @IsEmail()
  @MaxLength(255)
  email?: string;

  @ApiPropertyOptional({ description: 'Contact telephone or mobile number', example: '+63 917 123 4567' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  contactNo?: string;

  @ApiPropertyOptional({ description: 'Business address', example: '123 Ayala Ave, Makati City' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string;

  @ApiPropertyOptional({ enum: LeadStatus, default: LeadStatus.NEW })
  @IsOptional()
  @IsEnum(LeadStatus)
  status?: LeadStatus;

  @ApiPropertyOptional({ enum: LeadSource, default: LeadSource.OTHER })
  @IsOptional()
  @IsEnum(LeadSource)
  source?: LeadSource;

  @ApiPropertyOptional({ description: 'Custom source note when source is OTHER', example: 'Trade Expo 2026' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  customSource?: string;

  @ApiPropertyOptional({ description: 'Estimated potential deal value in PHP', example: 50000 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  estimatedValue?: number;

  @ApiPropertyOptional({ description: 'Assigned sales representative user ID', example: 12 })
  @IsOptional()
  @IsNumber()
  assignedToUserId?: number;

  @ApiPropertyOptional({ description: 'Assigned sales representative name', example: 'Maria Santos' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  assignedToName?: string;

  @ApiPropertyOptional({ description: 'General notes about the lead' })
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiPropertyOptional({ description: 'Optional Branch Unit ID' })
  @IsOptional()
  @IsNumber()
  branchUnitId?: number;
}
