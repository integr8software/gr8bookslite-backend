import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { ChartAccountStatus } from '#gr8neo/prisma/books';

export class CreateDisbursementTypeDto {
  @ApiPropertyOptional({ enum: ['EXPENSE'] })
  @IsOptional()
  @IsIn(['EXPENSE'], { message: 'Disbursement type must be Expense.' })
  type?: 'EXPENSE';

  @ApiProperty({ maxLength: 250 })
  @IsString()
  @MaxLength(250)
  defaultAccountName!: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({ enum: ChartAccountStatus })
  @IsOptional()
  @IsEnum(ChartAccountStatus)
  status?: ChartAccountStatus;

  @ApiProperty()
  @IsString()
  expenseCoaId!: string;
}
