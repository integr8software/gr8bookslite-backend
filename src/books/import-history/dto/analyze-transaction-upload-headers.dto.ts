import { ArrayMaxSize, IsArray, IsString, MaxLength } from 'class-validator';

export class AnalyzeTransactionUploadHeadersDto {
  @IsString()
  @MaxLength(10)
  moduleCode!: string;

  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  headers!: string[];

  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  fields!: string[];
}
