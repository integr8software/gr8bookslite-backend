import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { AdvancesToSuppliersController } from './advances-to-suppliers.controller';
import { AdvancesToSuppliersService } from './advances-to-suppliers.service';
import { AdvanceToSupplierCopySourceService } from './copy-from/advance-to-supplier-copy-source.service';

describe('AdvancesToSuppliersController', () => {
  const service = {
    findAll: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateStatus: jest.fn(),
    remove: jest.fn(),
  };
  const copySourceService = {
    findCandidates: jest.fn(),
  };
  const controller = new AdvancesToSuppliersController(
    service as unknown as AdvancesToSuppliersService,
    copySourceService as unknown as AdvanceToSupplierCopySourceService,
  );
  const user = { id: 1, companyId: 2 } as AuthUser;

  beforeEach(() => jest.clearAllMocks());

  it('delegates the complete supplier-advance workflow with realistic data', async () => {
    const id = '2d33a370-f62d-4b12-82e4-b6296d175720';
    const listQuery = { page: 1, limit: 20, status: 'DRAFT', partyCode: 'SUP-001' } as Parameters<typeof controller.findAll>[1];
    const createDto = {
      branchUnitId: 3,
      transactionNo: 'ATS-2026-0001',
      documentDate: '2026-09-01',
      partyCode: 'SUP-001',
      partyName: 'Pacific Office Supplies',
      accountCode: '110500',
      accountTitle: 'Advances to Suppliers',
      currency: 'PHP',
      totalPoAmount: '50000.00',
      advancePaymentAmount: '12500.00',
      remarks: '25% advance for office equipment',
    } as Parameters<typeof controller.create>[1];
    const updateDto = { ...createDto, remarks: 'Updated supplier advance terms' } as Parameters<typeof controller.update>[2];
    const statusDto = { status: 'FOR_APPROVAL' } as Parameters<typeof controller.updateStatus>[2];
    const record = { id, ...createDto, status: 'DRAFT' };
    const list = { data: [record], meta: { page: 1, limit: 20, total: 1, totalPages: 1 } };

    service.findAll.mockResolvedValue(list);
    service.findOne.mockResolvedValue(record);
    service.create.mockResolvedValue(record);
    service.update.mockResolvedValue({ ...record, ...updateDto });
    service.updateStatus.mockResolvedValue({ ...record, status: 'FOR_APPROVAL' });
    service.remove.mockResolvedValue({ message: 'Advances to Suppliers record deleted.' });

    expect(await controller.findAll(user, listQuery)).toBe(list);
    expect(await controller.findOne(user, id)).toBe(record);
    expect(await controller.create(user, createDto)).toBe(record);
    await controller.update(user, id, updateDto);
    await controller.updateStatus(user, id, statusDto);
    await controller.remove(user, id);

    expect(service.findAll).toHaveBeenCalledWith(user, listQuery);
    expect(service.findOne).toHaveBeenCalledWith(user, id);
    expect(service.create).toHaveBeenCalledWith(user, createDto);
    expect(service.update).toHaveBeenCalledWith(user, id, updateDto);
    expect(service.updateStatus).toHaveBeenCalledWith(user, id, statusDto);
    expect(service.remove).toHaveBeenCalledWith(user, id);
  });
});
