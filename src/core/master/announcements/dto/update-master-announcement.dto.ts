import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsISO8601, IsOptional } from 'class-validator';
import { CreateMasterAnnouncementDto } from './create-master-announcement.dto';

export class UpdateMasterAnnouncementDto extends PartialType(CreateMasterAnnouncementDto) {
  @ApiPropertyOptional({ description: 'Only for a published announcement; a draft gets publishAt from publish.', type: String })
  @IsOptional()
  @IsISO8601()
  publishAt?: string;
}
