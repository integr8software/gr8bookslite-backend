import { ApiProperty } from '@nestjs/swagger';
import { AnnouncementCompanyScope, AnnouncementRecipientScope, AnnouncementSeverity, AnnouncementStatus } from '#gr8neo/prisma/core';
import { AnnouncementDerivedState } from '../utils/announcement-state.util';

export class MasterAnnouncementResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() title!: string;
  @ApiProperty() body!: string;
  @ApiProperty({ enum: AnnouncementSeverity }) severity!: AnnouncementSeverity;
  @ApiProperty({ enum: AnnouncementCompanyScope }) companyScope!: AnnouncementCompanyScope;
  @ApiProperty({ enum: AnnouncementRecipientScope }) recipientScope!: AnnouncementRecipientScope;
  @ApiProperty({ type: [Number] }) companyIds!: number[];
  @ApiProperty({ enum: AnnouncementStatus }) status!: AnnouncementStatus;
  @ApiProperty({ enum: AnnouncementDerivedState, enumName: 'AnnouncementDerivedState' }) state!: AnnouncementDerivedState;
  @ApiProperty({ nullable: true, type: String, format: 'date-time' }) publishAt!: Date | null;
  @ApiProperty({ type: String, format: 'date-time' }) expiresAt!: Date;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: Date;
  @ApiProperty({ nullable: true, type: String, format: 'date-time' }) updatedAt!: Date | null;
}
