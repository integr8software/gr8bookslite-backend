import { AppRole } from '../../../common/enums/app-role.enum';
import { JournalVoucherImportAnalysisService, suggestJournalVoucherImportHeaders } from './journal-voucher-import-analysis.service';

const user = { companyId: 11, id: 1, role: AppRole.SUPER_ADMIN, permissions: [] } as never;

describe('JournalVoucherImportAnalysisService', () => {
  afterEach(() => jest.restoreAllMocks());

  it('maps shortened headers to journal voucher import fields', () => {
    expect(suggestJournalVoucherImportHeaders(['Party Nm', 'Disb Typ', 'Gross Amt', 'Partic', 'Unrelated'])).toEqual([
      'party',
      'disbursementType',
      'amount',
      'particulars',
      null,
    ]);
    expect(suggestJournalVoucherImportHeaders(['Name', 'Disbursement Type', 'Amount'])).toEqual(['party', 'disbursementType', 'amount']);
    expect(suggestJournalVoucherImportHeaders(['Customer Name', 'Disbursement Category', 'Total Amount', 'Narration'])).toEqual([
      'party',
      'disbursementType',
      'amount',
      'particulars',
    ]);
    expect(suggestJournalVoucherImportHeaders(['Pary Nme', 'Disbursemnt Typ', 'Gross Amunt', 'Particulrs'])).toEqual([
      'party',
      'disbursementType',
      'amount',
      'particulars',
    ]);
  });

  it('uses JV create permission without requiring DV access', async () => {
    const service = new JournalVoucherImportAnalysisService(
      { assertCompanyAccess: jest.fn() } as never,
      { get: jest.fn().mockReturnValue(undefined) } as never,
    );
    await expect(service.analyze({ companyId: 11, id: 2, role: AppRole.USER, permissions: ['JV:create'] } as never, ['Disb Type', 'Amount'])).resolves.toEqual({
      assistance: 'rules',
      mapping: ['disbursementType', 'amount'],
    });
  });

  it('rejects users without JV create permission before calling AI', async () => {
    const service = new JournalVoucherImportAnalysisService(
      { assertCompanyAccess: jest.fn() } as never,
      { get: jest.fn().mockReturnValue('test-key') } as never,
    );
    const fetchSpy = jest.spyOn(global, 'fetch');
    await expect(service.analyze({ companyId: 11, id: 2, role: AppRole.USER, permissions: ['DV:create'] } as never, ['Unknown'])).rejects.toThrow();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('uses AI for unknown headers and accepts only distinct known fields', async () => {
    const service = new JournalVoucherImportAnalysisService(
      { assertCompanyAccess: jest.fn() } as never,
      { get: jest.fn().mockReturnValue('test-key') } as never,
    );
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(['disbursementType', 'party', 'party']) }] } }] }),
    } as never);
    await expect(service.analyze(user, ['Disb Type', 'Counterparty', 'Duplicate'])).resolves.toEqual({
      assistance: 'ai',
      mapping: ['disbursementType', 'party', null],
    });
    expect(JSON.stringify(fetchSpy.mock.calls[0][1]?.body)).toContain('Counterparty');
  });
});
