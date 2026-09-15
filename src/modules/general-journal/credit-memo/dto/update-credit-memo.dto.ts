import { PartialType } from '@nestjs/swagger';
import { CreateCreditMemoDto } from './create-credit-memo.dto';

export class UpdateCreditMemoDto extends PartialType(CreateCreditMemoDto) {}
