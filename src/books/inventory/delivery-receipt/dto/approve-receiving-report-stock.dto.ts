import { IsArray, IsDateString, IsString, MaxLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

class ReceivingStockLineDto {
  @IsString() @MaxLength(100) id!: string;
  @IsString() @MaxLength(80) itemCode!: string;
  @IsString() @MaxLength(180) warehouse!: string;
  @IsString() quantity!: string;
}

export class ApproveReceivingReportStockDto {
  @IsDateString() documentDate!: string;
  @IsArray() @ValidateNested({ each: true }) @Type(() => ReceivingStockLineDto) lines!: ReceivingStockLineDto[];
}
