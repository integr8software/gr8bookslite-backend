import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { ArrayUnique, IsArray, IsEnum, IsInt, IsISO8601, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { AnnouncementCompanyScope, AnnouncementRecipientScope, AnnouncementSeverity } from '#gr8neo/prisma/core';

export class CreateMasterAnnouncementDto {
  @ApiProperty({ maxLength: 160, type: String })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  title!: string;

  @ApiProperty({ description: 'Plain text, no HTML.', maxLength: 2000, type: String })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  body!: string;

  @ApiProperty({ enum: AnnouncementSeverity })
  @IsEnum(AnnouncementSeverity)
  severity!: AnnouncementSeverity;

  @ApiProperty({ enum: AnnouncementCompanyScope })
  @IsEnum(AnnouncementCompanyScope)
  companyScope!: AnnouncementCompanyScope;

  @ApiProperty({ enum: AnnouncementRecipientScope })
  @IsEnum(AnnouncementRecipientScope)
  recipientScope!: AnnouncementRecipientScope;

  @ApiPropertyOptional({ description: 'Required (at least one) when companyScope is SELECTED.', type: [Number] })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsInt({ each: true })
  companyIds?: number[];

  @ApiProperty({ description: 'ISO 8601 datetime (UTC).', type: String })
  @IsISO8601()
  expiresAt!: string;
}
