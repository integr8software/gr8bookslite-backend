import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDateString, IsEnum, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { OpportunityStage, OpportunityType } from '#gr8neo/prisma/crm';

export class ConvertLeadDto {
  @ApiPropertyOptional({ description: 'Title of the opportunity created from the lead', example: 'Enterprise Cloud ERP Deployment' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  opportunityTitle?: string;

  @ApiPropertyOptional({ enum: OpportunityStage, default: OpportunityStage.QUALIFICATION })
  @IsOptional()
  @IsEnum(OpportunityStage)
  stage?: OpportunityStage = OpportunityStage.QUALIFICATION;

  @ApiPropertyOptional({ description: 'Target pipeline stage ID', example: '1' })
  @IsOptional()
  @IsString()
  stageId?: string;

  @ApiPropertyOptional({ description: 'Target pipeline stage name', example: 'Demo / Assessment' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  customStageName?: string;

  @ApiPropertyOptional({ description: 'Product or software solution', example: 'ERP System' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  productName?: string;

  @ApiPropertyOptional({ enum: OpportunityType, default: OpportunityType.NEW_BUSINESS })
  @IsOptional()
  @IsEnum(OpportunityType)
  type?: OpportunityType = OpportunityType.NEW_BUSINESS;

  @ApiPropertyOptional({ description: 'Opportunity deal amount', example: 250000 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  amount?: number;

  @ApiPropertyOptional({ description: 'Win probability percentage (0 - 100)', example: 30 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  probability?: number;

  @ApiPropertyOptional({ description: 'Target close date (ISO string)' })
  @IsOptional()
  @IsDateString()
  expectedCloseDate?: string;

  @ApiPropertyOptional({ description: 'Qualification or handover notes' })
  @IsOptional()
  @IsString()
  qualificationNotes?: string;
}
