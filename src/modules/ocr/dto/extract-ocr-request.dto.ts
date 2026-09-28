import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString } from 'class-validator';

export class ExtractOcrRequestDto {
  @ApiProperty({ description: 'Document module code (e.g. APV, GR, PCV, RFP, SI)', example: 'APV' })
  @IsString()
  @IsNotEmpty()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : ''))
  moduleCode!: string;
}

export class ExtractOcrUploadDto {
  @ApiProperty({ type: 'string', format: 'binary', description: 'Document file (PDF, JPEG, or PNG)' })
  @IsNotEmpty()
  /** Swagger multipart schema only; runtime file data is typed at @UploadedFile(). */
  file!: unknown;

  @ApiProperty({ description: 'Document module code (e.g. APV, GR, PCV, RFP, SI)', example: 'APV' })
  @IsString()
  @IsNotEmpty()
  moduleCode!: string;
}
