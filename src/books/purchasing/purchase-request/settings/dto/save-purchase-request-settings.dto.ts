import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, Min } from 'class-validator';

export class SavePurchaseRequestSettingsDto {
  @ApiProperty({
    default: false,
    description: 'Allow users to pick a Requestor other than themselves on a Purchase Request.',
  })
  @IsBoolean()
  allowRequestorOverride!: boolean;

  @ApiPropertyOptional({ description: 'Branch override; omit for the company default.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  branchUnitId?: number;
}
