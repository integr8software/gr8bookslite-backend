import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsISO8601, IsOptional } from 'class-validator';

export class PublishMasterAnnouncementDto {
  @ApiPropertyOptional({ description: 'ISO 8601 datetime; defaults to now. A past value means live immediately.', type: String })
  @IsOptional()
  @IsISO8601()
  publishAt?: string;
}
