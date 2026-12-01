import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

/** Release Cash on an approved PCV or RF (decision 2026-11-28): the custodian hands out the cash. */
export class ReleaseFundVoucherDto {
  @ApiPropertyOptional({
    description: 'When the cash was handed out (ISO date-time; without an offset it is Manila time). Defaults to now.',
    example: '2026-11-27T14:00:00+08:00',
  })
  @IsOptional()
  @IsDateString()
  releasedAt?: string;
}

/** Undoes a Release Cash entered by mistake. Blocked once the voucher is in a replenishment. */
export class UndoFundVoucherReleaseDto {
  @ApiProperty({ description: 'Why the release is undone', maxLength: 500 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}

/** Journal a fluctuating fund voucher posted on Release Cash (decision 2026-12-01). Cancelled after Undo Release. */
export class FundVoucherReleaseJournalDto {
  @ApiProperty({ description: 'Journal entry number', example: '1024' })
  jeno!: string;

  @ApiProperty({ description: 'Journal status', example: 'Posted' })
  status!: string;
}
