import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsISO8601, IsOptional } from 'class-validator';
import { CreateCollectionReceiptDto } from './create-collection-receipt.dto';

export class UpdateCollectionReceiptDto extends PartialType(CreateCollectionReceiptDto) {
  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsISO8601()
  expectedUpdatedAt?: string;
}
