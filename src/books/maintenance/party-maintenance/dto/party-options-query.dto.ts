import { ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class PartyOptionsQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  partyType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  partyTypes?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['any', 'all'])
  match?: 'any' | 'all';

  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['basic', 'complete'])
  detail?: 'basic' | 'complete';

  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['true', 'false'])
  includeDetails?: 'true' | 'false';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;
}

export class PartyTypedOptionsQueryDto extends OmitType(PartyOptionsQueryDto, ['partyType'] as const) {}
