import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { OpportunityStage, OpportunityType } from '#gr8neo/prisma/crm';

export class GetOpportunitiesQueryDto {
  @ApiPropertyOptional({ description: 'Page number', default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ description: 'Items per page', default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional({ description: 'Search term by title, account name, contact, or opportunity number' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ enum: OpportunityStage, description: 'Filter by pipeline stage' })
  @IsOptional()
  @IsEnum(OpportunityStage)
  stage?: OpportunityStage;

  @ApiPropertyOptional({ description: 'Filter by dynamic pipeline stage ID' })
  @IsOptional()
  @IsString()
  stageId?: string;

  @ApiPropertyOptional({ enum: OpportunityType, description: 'Filter by deal type' })
  @IsOptional()
  @IsEnum(OpportunityType)
  type?: OpportunityType;

  @ApiPropertyOptional({ description: 'Filter by assigned user ID' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  assignedToUserId?: number;
}
