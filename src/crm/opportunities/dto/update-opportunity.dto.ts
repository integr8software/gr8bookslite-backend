import { PartialType } from '@nestjs/swagger';
import { CreateOpportunityDto } from './create-opportunity.dto';
import { IsDateString, IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateOpportunityDto extends PartialType(CreateOpportunityDto) {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  winLossReason?: string;

  @IsOptional()
  @IsString()
  competitionNotes?: string;

  @IsOptional()
  @IsDateString()
  actualCloseDate?: string;
}
