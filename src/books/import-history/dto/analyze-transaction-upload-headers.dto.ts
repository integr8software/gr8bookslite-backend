import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsString, MaxLength } from 'class-validator';

export class AnalyzeTransactionUploadHeadersDto {
  @ApiProperty({ maxLength: 10 })
  @IsString()
  @MaxLength(10)
  moduleCode!: string;

  @ApiProperty({ type: [String], description: 'Header names only; row values are not sent for analysis.' })
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  headers!: string[];

  @ApiProperty({ type: [String], description: 'Allowed destination field names.' })
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  fields!: string[];
}
