import { OmitType, PartialType } from '@nestjs/swagger';
import { CreateDiscountDto } from './create-discount.dto';

/** A picked account applies only on create (Accounting Setup); an update keeps the generated-account behavior. */
export class UpdateDiscountDto extends PartialType(OmitType(CreateDiscountDto, ['chartAccountId'] as const)) {}
