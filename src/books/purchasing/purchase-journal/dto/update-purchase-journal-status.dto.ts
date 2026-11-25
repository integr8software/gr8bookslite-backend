import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { PurchaseJournalStatus } from '#gr8neo/prisma/books';

export class UpdatePurchaseJournalStatusDto {
  @ApiProperty({ enum: PurchaseJournalStatus })
  @IsEnum(PurchaseJournalStatus)
  status!: PurchaseJournalStatus;
}
