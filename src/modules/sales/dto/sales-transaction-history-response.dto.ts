import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class SalesApprovalHistoryApproverDto {
  @ApiProperty()
  name!: string;

  @ApiProperty()
  sequence!: number;

  @ApiProperty()
  status!: string;

  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  approvedAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  remarks!: string | null;
}

export class SalesApprovalHistoryDetailsDto {
  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  submittedAt!: string | null;

  @ApiProperty()
  status!: string;

  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  postedAt!: string | null;

  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  disapprovedAt!: string | null;

  @ApiProperty({ type: [SalesApprovalHistoryApproverDto] })
  approvers!: SalesApprovalHistoryApproverDto[];
}

export class SalesApprovalHistoryResponseDto {
  @ApiProperty({ type: SalesApprovalHistoryDetailsDto })
  history!: SalesApprovalHistoryDetailsDto;
}

export class SalesAuditTrailEventDto {
  @ApiProperty()
  action!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty()
  actorName!: string;

  @ApiProperty({ format: 'date-time' })
  timestamp!: string;
}

export class SalesAuditTrailResponseDto {
  @ApiProperty({ type: [SalesAuditTrailEventDto] })
  events!: SalesAuditTrailEventDto[];

  @ApiPropertyOptional()
  total?: number;
}
