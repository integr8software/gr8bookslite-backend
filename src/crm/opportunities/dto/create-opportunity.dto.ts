import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDateString, IsEnum, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { OpportunityStage, OpportunityType } from '#gr8neo/prisma/crm';

export class CreateOpportunityDto {
  @ApiProperty({ description: 'Deal title or opportunity name', example: 'Enterprise Software License Renewal' })
  @IsString()
  @MaxLength(255)
  title!: string;

  @ApiPropertyOptional({ description: 'Detailed opportunity description' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({ description: 'Client company or account name', example: 'Acme Global Corp' })
  @IsString()
  @MaxLength(255)
  accountName!: string;

  @ApiPropertyOptional({ description: 'Contact person name', example: 'Jane Smith' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  contactPerson?: string;

  @ApiPropertyOptional({ description: 'Contact email address', example: 'jane.smith@acme.com' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  contactEmail?: string;

  @ApiPropertyOptional({ description: 'Contact phone number', example: '+63 917 123 4567' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  contactPhone?: string;

  @ApiPropertyOptional({ enum: OpportunityStage, default: OpportunityStage.DISCOVERY })
  @IsOptional()
  @IsEnum(OpportunityStage)
  stage?: OpportunityStage = OpportunityStage.DISCOVERY;

  @ApiPropertyOptional({ description: 'Custom pipeline stage ID' })
  @IsOptional()
  @IsString()
  stageId?: string;

  @ApiPropertyOptional({ description: 'Custom pipeline stage name' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  customStageName?: string;

  @ApiPropertyOptional({ description: 'Product or software line (e.g. ERP, CRM, POS, HR)' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  productName?: string;

  @ApiPropertyOptional({ enum: OpportunityType, default: OpportunityType.NEW_BUSINESS })
  @IsOptional()
  @IsEnum(OpportunityType)
  type?: OpportunityType = OpportunityType.NEW_BUSINESS;

  @ApiPropertyOptional({ description: 'Deal value or amount', default: 0, example: 150000.0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  amount?: number = 0;

  @ApiPropertyOptional({ description: 'Win probability percentage (0 - 100)', default: 10, example: 60 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  probability?: number = 10;

  @ApiPropertyOptional({ description: 'Expected deal closing date (ISO format)', example: '2026-12-31' })
  @IsOptional()
  @IsDateString()
  expectedCloseDate?: string;

  @ApiPropertyOptional({ description: 'Assigned sales representative user ID' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  assignedToUserId?: number;

  @ApiPropertyOptional({ description: 'Assigned sales representative name' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  assignedToName?: string;

  @ApiPropertyOptional({ description: 'Branch Unit ID context' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  branchUnitId?: number;

  @ApiPropertyOptional({ description: 'Associated lead ID if converted' })
  @IsOptional()
  @IsString()
  leadId?: string;

  @ApiPropertyOptional({ description: 'Internal remarks or notes' })
  @IsOptional()
  @IsString()
  notes?: string;
}
