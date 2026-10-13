import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { BillingJournalEntryDto } from './billing-journal-entry.dto';

describe('BillingJournalEntryDto', () => {
  it('converts comma-formatted accounting amounts to numbers', () => {
    const entry = plainToInstance(BillingJournalEntryDto, { credit: '244,600.00' });

    expect(entry.credit).toBe(244600);
    expect(validateSync(entry).some((error) => error.property === 'credit')).toBe(false);
  });
});
