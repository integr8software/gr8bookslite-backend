import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayNotEmpty, IsArray, ValidateNested } from 'class-validator';
import { CreateLeadDto } from './create-lead.dto';
import { LeadDto } from './lead-response.dto';

export class BulkCreateLeadsDto {
  @ApiProperty({ type: [CreateLeadDto], description: 'List of lead records to create' })
  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => CreateLeadDto)
  leads!: CreateLeadDto[];
}

export class BulkCreateLeadsResponseDto {
  @ApiProperty({ description: 'Indicates success status' })
  success!: boolean;

  @ApiProperty({ description: 'Total number of leads created' })
  count!: number;

  @ApiProperty({ type: [LeadDto], description: 'List of created leads' })
  items!: LeadDto[];
}
