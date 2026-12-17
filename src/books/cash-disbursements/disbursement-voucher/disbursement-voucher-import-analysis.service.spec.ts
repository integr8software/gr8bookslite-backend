import { suggestDisbursementVoucherImportHeaders } from './disbursement-voucher-import-analysis.service';

describe('Disbursement Voucher import header mapping', () => {
  it('maps shortened, related, and slightly misspelled Excel headers', () => {
    expect(suggestDisbursementVoucherImportHeaders(['Name', 'Disb Typ', 'Gross Amt', 'Partic', 'Ref No'])).toEqual([
      'party',
      'disbursementType',
      'amount',
      'particulars',
      'reference',
    ]);
    expect(suggestDisbursementVoucherImportHeaders(['Customer Name', 'Disbursement Category', 'Total Amount', 'Narration'])).toEqual([
      'party',
      'disbursementType',
      'amount',
      'particulars',
    ]);
    expect(suggestDisbursementVoucherImportHeaders(['Pary Nme', 'Disbursemnt Typ', 'Gross Amunt', 'Particulrs'])).toEqual([
      'party',
      'disbursementType',
      'amount',
      'particulars',
    ]);
  });

  it('maps payable account headers without assigning party or reference fields', () => {
    expect(suggestDisbursementVoucherImportHeaders(['Acct Title', 'Gross Amt', 'Description', 'Name'], 'APV')).toEqual([
      'disbursementType',
      'amount',
      'particulars',
      null,
    ]);
  });

  it('maps petty cash supplier and disbursement type headers', () => {
    expect(suggestDisbursementVoucherImportHeaders(['Supplier', 'Disb Typ', 'Gross Amt', 'Partic', 'Ref No'], 'PCV')).toEqual([
      'party',
      'disbursementType',
      'amount',
      'particulars',
      'reference',
    ]);
  });

  it('maps official receipt collection and responsibility center headers', () => {
    expect(suggestDisbursementVoucherImportHeaders(['Name', 'Coll Typ', 'Gross Amt', 'Resp Ctr', 'Partic', 'Ref No'], 'OR')).toEqual([
      'party',
      'disbursementType',
      'amount',
      'responsibilityCenter',
      'particulars',
      'reference',
    ]);
    expect(suggestDisbursementVoucherImportHeaders(['Collection Type', 'Payer Name', 'Gross Receipt', 'Responsibility Center'], 'OR')).toEqual([
      'disbursementType',
      'party',
      'amount',
      'responsibilityCenter',
    ]);
  });

  it.each(['CR', 'AR', 'PVR'] as const)('maps receipt headers for %s', (moduleCode) => {
    expect(suggestDisbursementVoucherImportHeaders(['Name', 'Coll Typ', 'Gross Amt', 'Resp Ctr', 'Partic', 'Ref No'], moduleCode)).toEqual([
      'party',
      'disbursementType',
      'amount',
      'responsibilityCenter',
      'particulars',
      'reference',
    ]);
  });
});
