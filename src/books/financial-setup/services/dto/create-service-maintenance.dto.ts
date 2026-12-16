import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { ChartAccountStatus, ServiceAccountSetupMode, ServiceMaintenanceType } from '#gr8neo/prisma/books';

export class CreateServiceMaintenanceDto {
  @ApiProperty({ maxLength: 150 })
  @IsString()
  @MaxLength(150)
  serviceName!: string;

  @ApiProperty({ enum: ServiceMaintenanceType })
  @IsEnum(ServiceMaintenanceType)
  serviceType!: ServiceMaintenanceType;

  @ApiPropertyOptional({ maxLength: 500, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @ApiPropertyOptional({ enum: ChartAccountStatus })
  @IsOptional()
  @IsEnum(ChartAccountStatus)
  status?: ChartAccountStatus;

  /** Only EXISTING: a service links an existing posting account (decision 2026-12-11). */
  @ApiPropertyOptional({ enum: [ServiceAccountSetupMode.EXISTING] })
  @IsOptional()
  @IsIn([ServiceAccountSetupMode.EXISTING], { message: 'Select an existing account title.' })
  accountSetupMode?: ServiceAccountSetupMode;

  /** Required for SALES services: a Revenue posting account. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  revenueCoaId?: string;

  /** Required for PURCHASES services: an Expense posting account. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  expenseCoaId?: string;
}
