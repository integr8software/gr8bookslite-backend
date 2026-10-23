import { BadRequestException } from '@nestjs/common';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import {
  RevolvingFundReplenishmentCopySourceService,
  formatRevolvingFundReplenishmentReference,
  parseRevolvingFundReplenishmentReference,
} from './revolving-fund-replenishment-copy-source.service';

describe('RevolvingFundReplenishmentCopySourceService', () => {
  const service = new RevolvingFundReplenishmentCopySourceService({ persistence: {} } as BooksPrismaService, {} as CoreLookupService);

  it('formats RFR reference correctly', () => {
    expect(formatRevolvingFundReplenishmentReference('RFR-2026-0001')).toBe('RFR:RFR-2026-0001');
  });

  it('parses valid RFR reference correctly', () => {
    expect(parseRevolvingFundReplenishmentReference('RFR:RFR-2026-0001')).toBe('RFR-2026-0001');
  });

  it('throws BadRequestException for invalid RFR reference', () => {
    expect(() => parseRevolvingFundReplenishmentReference('INVALID:123')).toThrow(BadRequestException);
    expect(() => parseRevolvingFundReplenishmentReference('RFR:')).toThrow(BadRequestException);
  });

  it('extracts copied voucher detail amounts and ignores generated rows', () => {
    const allocations = service.getCopiedVoucherDetailAmounts([
      { referenceId: 'RFR:RFR-2026-0001', grossAmount: 8000, netPayableAmount: 8000 },
      { referenceId: 'RFR:RFR-2026-0001', grossAmount: 2000, netPayableAmount: 2000 },
      { id: 'auto-ewt', accountTitle: 'Expanded Withholding Tax', debit: 0, credit: 100 },
    ]);

    expect(allocations).toEqual([{ reference: 'RFR:RFR-2026-0001', grossAmount: 10000, netPayableAmount: 10000 }]);
  });
});
