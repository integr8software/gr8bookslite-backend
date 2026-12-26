import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsNumber, IsString, Matches, MaxLength, Min } from 'class-validator';

export class RequestForPaymentScheduleDto {
  @ApiProperty({ maxLength: 100 })
  @IsString()
  @Matches(/\S/, { message: 'Each Payment Schedule row needs an ID.' })
  @MaxLength(100)
  id!: string;

  @ApiProperty({ minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  installmentNo!: number;

  @ApiProperty({ description: 'Check due date (YYYY-MM-DD)', example: '2027-01-30' })
  @Matches(/^(\d{4}-\d{2}-\d{2})?$/, { message: 'Payment Schedule due date must be a date (YYYY-MM-DD).' })
  dueDate!: string;

  @ApiProperty({ minimum: 0 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  percentage!: number;

  @ApiProperty({ minimum: 0 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  amount!: number;

  @ApiProperty({ maxLength: 250 })
  @IsString()
  @MaxLength(250)
  remarks!: string;
}

export class RequestForPaymentNextScheduleDto {
  @ApiProperty({ description: 'Payment Schedule row ID' })
  id!: string;

  @ApiProperty({ description: 'Check due date (YYYY-MM-DD)', example: '2027-01-30' })
  dueDate!: string;

  @ApiProperty({ description: 'Amount of the row not yet taken by vouchers', example: 10000 })
  amount!: number;
}
