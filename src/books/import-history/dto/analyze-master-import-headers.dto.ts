import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsString, MaxLength } from 'class-validator';

export class AnalyzeMasterImportHeadersDto {
  @ApiProperty({ description: 'Allowed master data import module key.' })
  @IsString()
  @MaxLength(50)
  moduleKey!: string;

  @ApiProperty({ type: [String], description: 'Header names only; row values are never sent.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  headers!: string[];

  @ApiProperty({ type: [String], description: 'Allowed destination column labels.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  fields!: string[];
}
