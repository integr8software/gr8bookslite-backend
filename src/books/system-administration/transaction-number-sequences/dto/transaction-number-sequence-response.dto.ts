import { ApiProperty } from '@nestjs/swagger';

export class TransactionNumberBranchResponseDto {
  id!: number;
  code!: string | null;
  name!: string;
}

export class TransactionNumberSequenceResponseDto {
  id!: number;
  moduleId!: number;
  moduleCode!: string;
  moduleName!: string;
  @ApiProperty({ description: 'Whether numbering can be configured for selected branches.' })
  branchScoped!: boolean;
  inputMode!: 'Auto' | 'Manual';
  prefix!: string;
  suffix!: string;
  padding!: number;
  startingNumber!: number;
  currentNumber!: number;

  @ApiProperty({ description: 'Current counter used to generate temporary transaction numbers.' })
  temporaryCurrentNumber!: number;
  scope!: 'all' | 'branch';
  branchUnitId!: number | null;
  branchUnitIds!: number[];
  status!: 'Active' | 'Inactive';
}

export class TransactionNumberSequenceBootstrapResponseDto {
  branches!: TransactionNumberBranchResponseDto[];
  sequences!: TransactionNumberSequenceResponseDto[];
}

export class TemporaryTransactionNumberPreviewResponseDto {
  @ApiProperty({ description: 'Suggested temporary ID. This preview is not reserved.' })
  temporaryId!: string;
}

export class SaveTransactionNumberSequenceResponseDto {
  message!: string;
  sequence!: TransactionNumberSequenceResponseDto;
}
