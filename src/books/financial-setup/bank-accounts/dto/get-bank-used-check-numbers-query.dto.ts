import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';

export const BankCheckSides = ['ISSUED', 'RECEIVED'] as const;

export class GetBankUsedCheckNumbersQueryDto {
  @ApiProperty({
    enum: BankCheckSides,
    description: 'ISSUED: checks this bank pays out (Cash and Disbursement Vouchers). RECEIVED: payer checks deposited to this bank (receipts).',
  })
  @IsIn(BankCheckSides)
  side!: (typeof BankCheckSides)[number];
}
