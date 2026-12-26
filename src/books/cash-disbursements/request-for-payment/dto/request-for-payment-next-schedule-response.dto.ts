import { ApiProperty } from '@nestjs/swagger';

export class RequestForPaymentNextScheduleDto {
  @ApiProperty({ description: 'Payment Schedule row ID' })
  id!: string;

  @ApiProperty({ description: 'Check due date (YYYY-MM-DD)', example: '2027-01-30' })
  dueDate!: string;

  @ApiProperty({ description: 'Amount of the row not yet taken by vouchers', example: 10000 })
  amount!: number;
}
