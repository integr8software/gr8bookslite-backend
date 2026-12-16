import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { writeModuleAuditEvent } from '../../../common/utils/audit-trail.util';
import { generateTemporaryTransactionNumberForCompanyBranch } from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { SaveServiceQuotationDto } from './dto/save-service-quotation.dto';
import { ServiceQuotationService } from './service-quotation.service';

jest.mock('../../../common/utils/audit-trail.util', () => ({
  getApprovalHistory: jest.fn(),
  getAuditTrail: jest.fn(),
  writeModuleAuditEvent: jest.fn(),
}));
jest.mock('../../system-administration/transaction-number-sequences/transaction-number-sequence.helper', () => ({
  generateTemporaryTransactionNumberForCompanyBranch: jest.fn(),
}));

type QuotationRecord = Prisma.ServiceQuotationGetPayload<object>;

describe('ServiceQuotationService', () => {
  const user = { id: 3, companyId: 7 } as AuthUser;
  const dto: SaveServiceQuotationDto = {
    branchUnitId: 11,
    transactionNo: '',
    customerName: '  Acme Corp  ',
    formValues: { remarks: 'Monthly maintenance' },
    grossAmount: 1500,
    quotationDate: '2026-11-19',
  };

  function record(overrides: Partial<QuotationRecord> = {}): QuotationRecord {
    return {
      id: 21n,
      companyId: 7,
      branchUnitId: 11,
      transactionNo: 'SQSTMP-000001',
      temporaryId: 'SQSTMP-000001',
      customerName: 'Acme Corp',
      quotationDate: new Date('2026-11-19T00:00:00.000Z'),
      grossAmount: new Prisma.Decimal(1500),
      status: 'DRAFT',
      approvedAt: null,
      formValues: { remarks: 'Monthly maintenance' },
      createdByUserId: 3,
      updatedByUserId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
      ...overrides,
    };
  }

  function setup(options: { branch?: { id: number } | null; existing?: QuotationRecord | null; submissionStatus?: string } = {}) {
    const tx = {
      serviceQuotation: {
        create: jest.fn(async ({ data }: { data: Partial<QuotationRecord> }) => record({ ...data })),
        update: jest.fn(async ({ data }: { data: Partial<QuotationRecord> }) => record({ ...(options.existing ?? {}), ...data })),
      },
    };
    const persistence = {
      $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
      serviceQuotation: {
        findFirst: jest.fn(async () => (options.existing === undefined ? record() : options.existing)),
        findMany: jest.fn(async () => []),
        update: jest.fn(async () => record()),
      },
    };
    const core = {
      assertCompanyAccess: jest.fn(async () => undefined),
      findFirstCompanyUnit: jest.fn(async () => (options.branch === undefined ? { id: 11 } : options.branch)),
      numberingReferences: jest.fn(() => ({})),
    };
    const approvalManagement = {
      resolveServiceQuotationSubmissionStatus: jest.fn(async () => options.submissionStatus ?? 'DRAFT'),
    };
    const service = new ServiceQuotationService({ persistence } as never, core as never, approvalManagement as never);
    return { service, tx, persistence, core, approvalManagement };
  }

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(generateTemporaryTransactionNumberForCompanyBranch).mockResolvedValue('SQSTMP-000001');
  });

  describe('lines without a service', () => {
    const withLines = (...lineEntries: Array<Record<string, unknown>>): SaveServiceQuotationDto => ({ ...dto, formValues: { lineEntries } });
    const pricedLine = { itemNo: '', itemName: '', amount: '1,123.00' };
    const serviceLine = { itemNo: '', itemName: 'Service Revenue', amount: '32.00' };

    it('rejects a priced line without a service on create and update', async () => {
      const { service, persistence } = setup();

      await expect(service.create(user, withLines(serviceLine, pricedLine))).rejects.toThrow('Select a service for line 2.');
      await expect(service.update(user, '21', withLines(pricedLine, serviceLine))).rejects.toThrow('Select a service for line 1.');
      expect(persistence.$transaction).not.toHaveBeenCalled();
    });

    it('saves lines that have a service and ignores empty rows', async () => {
      const { service, tx } = setup();

      await service.create(user, withLines(serviceLine, { itemNo: '', itemName: '', amount: '0.00' }));

      expect(tx.serviceQuotation.create).toHaveBeenCalledTimes(1);
    });
  });

  describe('create', () => {
    it('rejects a branch that is not an active branch of the company', async () => {
      const { service, persistence } = setup({ branch: null });

      await expect(service.create(user, dto)).rejects.toThrow(BadRequestException);
      expect(persistence.$transaction).not.toHaveBeenCalled();
    });

    it('saves as DRAFT with a temporary number, then applies the approval-rule status', async () => {
      const { service, tx, approvalManagement } = setup({ submissionStatus: 'FOR_APPROVAL' });

      const result = await service.create(user, dto);

      expect(tx.serviceQuotation.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          companyId: 7,
          branchUnitId: 11,
          customerName: 'Acme Corp',
          status: 'DRAFT',
          temporaryId: 'SQSTMP-000001',
          transactionNo: 'SQSTMP-000001',
        }),
      });
      expect(approvalManagement.resolveServiceQuotationSubmissionStatus).toHaveBeenCalledTimes(1);
      expect(tx.serviceQuotation.update).toHaveBeenCalledWith({ where: { id: 21n }, data: { status: 'FOR_APPROVAL' } });
      expect(result.quotation.status).toBe('For Approval');
      expect(writeModuleAuditEvent).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ entityType: 'ServiceQuotation' }),
        expect.objectContaining({ action: 'CREATE' }),
      );
    });

    it('keeps DRAFT without a second write when no approval rule applies', async () => {
      const { service, tx } = setup({ submissionStatus: 'DRAFT' });

      const result = await service.create(user, dto);

      expect(tx.serviceQuotation.update).not.toHaveBeenCalled();
      expect(result.quotation.status).toBe('Draft');
    });

    it('reports a duplicate transaction number as a conflict', async () => {
      const { service, persistence } = setup();
      persistence.$transaction.mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'test' }),
      );

      await expect(service.create(user, dto)).rejects.toThrow(ConflictException);
      expect(writeModuleAuditEvent).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('blocks editing an approved quotation', async () => {
      const { service, persistence } = setup({ existing: record({ status: 'Approved' }) });

      await expect(service.update(user, '21', dto)).rejects.toThrow(ConflictException);
      expect(persistence.$transaction).not.toHaveBeenCalled();
    });

    it('reuses the existing temporary number when resubmitting', async () => {
      const { service, tx } = setup({ existing: record({ status: 'DISAPPROVED', temporaryId: 'SQSTMP-000009' }) });

      await service.update(user, '21', dto);

      expect(generateTemporaryTransactionNumberForCompanyBranch).not.toHaveBeenCalled();
      expect(tx.serviceQuotation.update).toHaveBeenCalledWith({
        where: { id: 21n },
        data: expect.objectContaining({ status: 'DRAFT', temporaryId: 'SQSTMP-000009', transactionNo: 'SQSTMP-000009', updatedByUserId: 3 }),
      });
    });
  });

  describe('remove', () => {
    it.each(['FOR_APPROVAL', 'Approved'])('blocks deleting a %s quotation', async (status) => {
      const { service, persistence } = setup({ existing: record({ status }) });

      await expect(service.remove(user, '21')).rejects.toThrow(ConflictException);
      expect(persistence.serviceQuotation.update).not.toHaveBeenCalled();
    });

    it('soft-deletes a draft quotation', async () => {
      const { service, persistence } = setup({ existing: record({ status: 'DRAFT' }) });

      await expect(service.remove(user, '21')).resolves.toEqual({ message: 'Service quotation deleted.' });
      expect(persistence.serviceQuotation.update).toHaveBeenCalledWith({
        where: { id: 21n },
        data: { deletedAt: expect.any(Date), updatedByUserId: 3 },
      });
    });
  });

  describe('findOne', () => {
    it('throws when the quotation does not exist in the active company', async () => {
      const { service } = setup({ existing: null });

      await expect(service.findOne(user, '21')).rejects.toThrow(NotFoundException);
    });

    it('maps the stored record into the UI shape', async () => {
      const { service } = setup({ existing: record({ status: 'FOR_APPROVAL' }) });

      const { quotation } = await service.findOne(user, '21');

      expect(quotation).toEqual(
        expect.objectContaining({
          id: '21',
          transNo: 'SQSTMP-000001',
          partyName: 'Acme Corp',
          prDate: '2026-11-19',
          status: 'For Approval',
          amount: 1500,
          approvedAt: null,
          branchUnitId: 11,
          remarks: 'Monthly maintenance',
        }),
      );
    });
  });
});
