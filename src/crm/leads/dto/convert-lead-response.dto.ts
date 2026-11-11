import { ApiProperty } from '@nestjs/swagger';
import { LeadItemDto } from './lead-response.dto';
import { OpportunityItemDto } from '../../opportunities/dto/opportunity-response.dto';

export class ConvertLeadResponseDto {
  @ApiProperty({ type: LeadItemDto })
  lead!: LeadItemDto;

  @ApiProperty({ type: OpportunityItemDto })
  opportunity!: OpportunityItemDto;
}
