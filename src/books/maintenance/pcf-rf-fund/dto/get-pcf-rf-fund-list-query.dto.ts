import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { toOptionalInt } from '../../../../common/utils/dto-transform.util';
import { PcfRfCountSheetFundTypes } from '../../../cash-disbursement/pcf-rf-count-sheet/dto/create-pcf-rf-count-sheet.dto';
import type { PcfRfCountSheetFundType } from '../../../cash-disbursement/pcf-rf-count-sheet/dto/create-pcf-rf-count-sheet.dto';

const toOptionalBoolean = (value: unknown) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : undefined);

export const PcfRfFundSortColumns = ['fundCode', 'fundName', 'fundType', 'authorizedAmount', 'location', 'isActive', 'createdAt', 'updatedAt'] as const;
export type PcfRfFundSortColumn = (typeof PcfRfFundSortColumns)[number];

export class GetPcfRfFundListQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) search?: string;

  @ApiPropertyOptional({ enum: PcfRfCountSheetFundTypes })
  @IsOptional()
  @IsIn(PcfRfCountSheetFundTypes)
  fundType?: PcfRfCountSheetFundType;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @Transform(({ value }) => toOptionalBoolean(value))
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => toOptionalInt(value)) @IsInt() @Min(1) page?: number;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => toOptionalInt(value)) @IsInt() @Min(1) @Max(500) limit?: number;

  @ApiPropertyOptional({ enum: PcfRfFundSortColumns })
  @IsOptional()
  @IsIn(PcfRfFundSortColumns)
  sortBy?: PcfRfFundSortColumn;

  @ApiPropertyOptional({ enum: ['asc', 'desc'] })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortOrder?: 'asc' | 'desc';
}
