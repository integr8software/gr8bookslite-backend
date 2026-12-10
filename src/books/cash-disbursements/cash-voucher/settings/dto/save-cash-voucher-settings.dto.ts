import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';

export class SaveCashVoucherSettingsDto {
  @ApiProperty({ type: String, nullable: true, description: 'Active posting asset account credited by default on new Cash Vouchers; null clears it.' })
  @IsOptional()
  @IsString()
  defaultCashAccountId!: string | null;
}
