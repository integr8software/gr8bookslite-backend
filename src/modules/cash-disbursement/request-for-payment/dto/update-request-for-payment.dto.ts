import { PartialType } from '@nestjs/swagger';
import { CreateRequestForPaymentDto } from './create-request-for-payment.dto';

export class UpdateRequestForPaymentDto extends PartialType(CreateRequestForPaymentDto) {}
