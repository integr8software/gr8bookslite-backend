import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { CreateLeadDto } from './create-lead.dto';

export class UpdateLeadDto extends PartialType(CreateLeadDto) {
  @ApiPropertyOptional({ description: 'Notes recorded during qualification assessment' })
  @IsOptional()
  @IsString()
  qualificationNotes?: string;

  @ApiPropertyOptional({ description: 'Reason for marking the lead as unqualified' })
  @IsOptional()
  @IsString()
  disqualificationReason?: string;
}
