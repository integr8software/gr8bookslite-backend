import { PartialType } from '@nestjs/swagger';
import { CreatePurchaseJournalDto } from './create-purchase-journal.dto';

export class UpdatePurchaseJournalDto extends PartialType(CreatePurchaseJournalDto) {}
