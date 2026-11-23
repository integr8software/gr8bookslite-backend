import { ApiProperty, OmitType, PartialType } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';
import { CreatePcfRfFundDto } from './create-pcf-rf-fund.dto';

/** The fund type is fixed when the fund is created: count sheets of that type already refer to it. */
export class UpdatePcfRfFundDto extends PartialType(OmitType(CreatePcfRfFundDto, ['fundType'] as const)) {}

export class UpdatePcfRfFundStatusDto {
  @ApiProperty()
  @IsBoolean()
  isActive!: boolean;
}
