import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { CashAdvanceController } from './cash-advance.controller';
import { CashAdvanceService } from './cash-advance.service';
import { CashAdvanceCopySourceService } from './copy-from/cash-advance-copy-source.service';
import { CashAdvanceSettlementService } from './cash-advance-settlement.service';

describe('CashAdvanceController', () => {
  const service = {
    findAll: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateStatus: jest.fn(),
    submitApproval: jest.fn(),
    remove: jest.fn(),
  };
  const copySourceService = {
    findCandidates: jest.fn(),
  };
  const settlementService = {
    summary: jest.fn().mockResolvedValue({
      displayStatus: 'Draft',
      liquidationProgress: 'Not Started',
      settlementStatus: 'Not Ready',
      canManuallyClose: false,
      outcome: null,
      amounts: { advanceOutstanding: '0.00', reimbursementOutstanding: '0.00' },
    }),
  };
  const controller = new CashAdvanceController(
    service as unknown as CashAdvanceService,
    copySourceService as unknown as CashAdvanceCopySourceService,
    settlementService as unknown as CashAdvanceSettlementService,
  );
  const user = { id: 1, companyId: 2 } as AuthUser;

  beforeEach(() => jest.clearAllMocks());

  it('delegates the complete multiple-entry workflow with realistic data', async () => {
    const id = '1283f678-84a8-49cb-aab3-5ea71bde4ce3';
    const listQuery = { page: 1, limit: 20, status: 'DRAFT' } as Parameters<typeof controller.findAll>[1];
    const createDto = {
      branchUnitId: 3,
      transactionNo: 'CA-2026-0001',
      documentDate: '2026-09-01',
      accountCode: '110300',
      accountTitle: 'Employee Cash Advances',
      currency: 'PHP',
      remarks: 'Weekly field-team cash advances',
      items: [
        { partyCode: 'EMP-014', partyName: 'Maria Santos', particulars: 'Cebu travel', amount: '8500.00' },
        { partyCode: 'EMP-027', partyName: 'Jose Reyes', particulars: 'Davao travel', amount: '7200.00' },
      ],
      accountingEntries: [{ accountCode: '110300', accountTitle: 'Employee Cash Advances', debit: '15700.00', credit: '0.00' }],
    } as Parameters<typeof controller.create>[1];
    const updateDto = { ...createDto, remarks: 'Updated weekly field-team advances' } as Parameters<typeof controller.update>[2];
    const statusDto = { status: 'FOR_APPROVAL' } as Parameters<typeof controller.updateStatus>[2];
    const record = { id, ...createDto, status: 'DRAFT' };
    const list = { data: [record], meta: { page: 1, limit: 20, total: 1, totalPages: 1 } };

    service.findAll.mockResolvedValue(list);
    service.findOne.mockResolvedValue({ data: record });
    service.create.mockResolvedValue(record);
    service.update.mockResolvedValue({ ...record, ...updateDto });
    service.updateStatus.mockResolvedValue({ ...record, status: 'FOR_APPROVAL' });
    service.submitApproval.mockResolvedValue({ ...record, status: 'FOR_APPROVAL' });
    service.remove.mockResolvedValue({ message: 'Cash advance batch cancelled.' });

    await expect(controller.findAll(user, listQuery)).resolves.toEqual({
      ...list,
      data: [
        {
          ...record,
          displayStatus: 'Draft',
          liquidationProgress: 'Not Started',
          settlementStatus: 'Not Ready',
          canManuallyClose: false,
          settlementOutstanding: null,
        },
      ],
    });
    await expect(controller.findOne(user, id)).resolves.toEqual({ data: { ...record, displayStatus: 'Draft' } });
    await expect(controller.create(user, createDto)).resolves.toBe(record);
    await controller.update(user, id, updateDto);
    await controller.updateStatus(user, id, statusDto);
    await controller.submitApproval(user, id);
    await controller.remove(user, id);

    expect(service.findAll).toHaveBeenCalledWith(user, listQuery);
    expect(service.findOne).toHaveBeenCalledWith(user, id);
    expect(service.create).toHaveBeenCalledWith(user, createDto);
    expect(service.update).toHaveBeenCalledWith(user, id, updateDto);
    expect(service.updateStatus).toHaveBeenCalledWith(user, id, statusDto);
    expect(service.submitApproval).toHaveBeenCalledWith(user, id);
    expect(service.remove).toHaveBeenCalledWith(user, id);
  });

  it('exposes manual close eligibility on list rows', async () => {
    const record = { id: '19', status: 'POSTED' };
    service.findAll.mockResolvedValue({ data: [record], meta: { page: 1, limit: 20, total: 1, totalPages: 1 } });
    settlementService.summary.mockResolvedValueOnce({
      displayStatus: 'Liquidated',
      liquidationProgress: 'Fully Liquidated',
      settlementStatus: 'Settled',
      canManuallyClose: true,
      outcome: 'Exact',
      amounts: { advanceOutstanding: '0.00', reimbursementOutstanding: '0.00' },
    });

    const result = await controller.findAll(user, {});
    expect(result.data[0]).toMatchObject({ id: '19', canManuallyClose: true });
  });
});
