import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsString, Matches, MaxLength, ValidateNested } from 'class-validator';
import { ChartAccountType } from '#gr8neo/prisma/books';

export class AccountDefaultMappingDto {
  @IsString()
  @MaxLength(20)
  moduleCode!: string;

  @IsString()
  @MaxLength(100)
  accountRole!: string;

  @IsString()
  @Matches(/^\d+$/, { message: 'chartAccountId must be a numeric id.' })
  chartAccountId!: string;
}

export class UpdateAccountDefaultsDto {
  @ApiProperty({ type: [AccountDefaultMappingDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => AccountDefaultMappingDto)
  mappings!: AccountDefaultMappingDto[];
}

export class AccountDefaultAccountDto {
  id!: string;
  accountCode!: string;
  accountTitle!: string;
}

export class AccountDefaultRoleDto {
  moduleCode!: string;
  accountRole!: string;
  label!: string;
  section!: string;
  description!: string;
  required!: boolean;
  @ApiProperty({ enum: ChartAccountType, enumName: 'ChartAccountType', nullable: true })
  accountType!: ChartAccountType | null;
  /** true: pick a posting account; false: pick a group (non-posting) account. */
  postingAccount!: boolean;
  @ApiProperty({ type: AccountDefaultAccountDto, nullable: true })
  account!: AccountDefaultAccountDto | null;
  @ApiProperty({ type: String, nullable: true })
  issue!: string | null;
}

export class AccountDefaultsResponseDto {
  @ApiProperty({ type: [AccountDefaultRoleDto] })
  roles!: AccountDefaultRoleDto[];
}

export class AccountDefaultsSaveResponseDto extends AccountDefaultsResponseDto {
  message!: string;
}
