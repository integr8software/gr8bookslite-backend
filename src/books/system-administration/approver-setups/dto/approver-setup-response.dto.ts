import { ApiProperty } from '@nestjs/swagger';

export class ApproverSetupUserResponseDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  email!: string;
}

export class ApproverSetupModuleResponseDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;
}

export class ApproverSetupModulesResponseDto {
  @ApiProperty({ type: [ApproverSetupModuleResponseDto] })
  modules!: ApproverSetupModuleResponseDto[];
}

export class ApproverSetupResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  approverCondition!: string;

  @ApiProperty()
  levelName!: string;

  @ApiProperty()
  type!: string;

  @ApiProperty()
  status!: string;

  @ApiProperty({ nullable: true })
  level!: number | null;

  @ApiProperty()
  moduleScope!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  validUntil!: string | null;

  @ApiProperty({ type: [ApproverSetupUserResponseDto] })
  approvers!: ApproverSetupUserResponseDto[];

  @ApiProperty({ type: [Number], description: 'Approver user ids who no longer have Approval Management or transaction-module access.' })
  approversWithoutAccess!: number[];

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: string;
}

export class ApproverSetupsPaginatedResponseDto {
  @ApiProperty({ type: [ApproverSetupResponseDto] })
  items!: ApproverSetupResponseDto[];

  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;

  @ApiProperty()
  total!: number;

  @ApiProperty()
  totalPages!: number;
}

export class SaveApproverSetupResponseDto {
  @ApiProperty()
  message!: string;

  @ApiProperty({ type: ApproverSetupResponseDto })
  setup!: ApproverSetupResponseDto;
}

export class DeleteApproverSetupResponseDto {
  @ApiProperty()
  message!: string;

  @ApiProperty()
  id!: string;
}
