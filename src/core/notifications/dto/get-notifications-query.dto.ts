import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import type { NotificationSystem, NotificationTabFilter } from '../types/notification.types';

export class GetNotificationsQueryDto {
  @ApiPropertyOptional({ enum: ['all', 'unread', 'read'], default: 'all' })
  @IsOptional()
  @IsIn(['all', 'unread', 'read'])
  tab?: NotificationTabFilter;

  @ApiPropertyOptional({ enum: ['ALL', 'BOOKS', 'PAYROLL', 'CRM'], default: 'ALL' })
  @IsOptional()
  @IsIn(['ALL', 'BOOKS', 'PAYROLL', 'CRM'])
  system?: NotificationSystem;

  @ApiPropertyOptional({ type: Number })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  companyId?: number;

  @ApiPropertyOptional({ type: Number, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ type: Number, default: 30 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
