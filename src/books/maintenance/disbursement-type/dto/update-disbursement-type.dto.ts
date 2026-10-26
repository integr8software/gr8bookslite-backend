import { PartialType } from '@nestjs/swagger';
import { CreateDisbursementTypeDto } from './create-disbursement-type.dto';

export class UpdateDisbursementTypeDto extends PartialType(CreateDisbursementTypeDto) {}
