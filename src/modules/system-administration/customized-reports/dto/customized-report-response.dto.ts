import { ApiProperty } from '@nestjs/swagger';

export class CustomizedReportLayoutResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  companyId!: number;

  @ApiProperty()
  branchUnitId!: number;

  @ApiProperty()
  moduleCode!: string;

  @ApiProperty()
  layout!: Record<string, unknown>;

  @ApiProperty()
  version!: number;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  updatedAt!: string;
}

export class CustomizedReportLayoutContainerResponseDto {
  @ApiProperty({ type: CustomizedReportLayoutResponseDto, nullable: true })
  report!: CustomizedReportLayoutResponseDto | null;
}

export class CustomizedReportPreviewResponseDto {
  @ApiProperty()
  moduleCode!: string;

  @ApiProperty({ type: CustomizedReportLayoutResponseDto })
  layout!: CustomizedReportLayoutResponseDto;

  @ApiProperty({ description: 'Server-generated transaction data for the report renderer.' })
  data!: Record<string, unknown>;
}
