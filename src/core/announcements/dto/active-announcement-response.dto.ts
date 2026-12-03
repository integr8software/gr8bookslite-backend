import { ApiProperty } from '@nestjs/swagger';
import { AnnouncementSeverity } from '#gr8neo/prisma/core';

export class ActiveAnnouncementDto {
  @ApiProperty() id!: string;
  @ApiProperty() title!: string;
  @ApiProperty() body!: string;
  @ApiProperty({ enum: AnnouncementSeverity }) severity!: AnnouncementSeverity;
  @ApiProperty({ type: String, format: 'date-time' }) publishAt!: Date;
  @ApiProperty({ type: String, format: 'date-time' }) expiresAt!: Date;
  @ApiProperty() isRead!: boolean;
  @ApiProperty() isAcknowledged!: boolean;
}

export class ActiveAnnouncementsResponseDto {
  @ApiProperty({ type: [ActiveAnnouncementDto] }) announcements!: ActiveAnnouncementDto[];
}

export class AnnouncementMessageResponseDto {
  @ApiProperty() message!: string;
}
