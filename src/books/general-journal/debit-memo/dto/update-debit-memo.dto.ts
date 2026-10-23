import { PartialType } from '@nestjs/swagger';
import { CreateDebitMemoDto } from './create-debit-memo.dto';

export class UpdateDebitMemoDto extends PartialType(CreateDebitMemoDto) {}
