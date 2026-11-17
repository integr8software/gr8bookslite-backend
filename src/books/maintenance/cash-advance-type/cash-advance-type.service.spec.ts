import { Prisma } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import { CashAdvanceTypeService } from './cash-advance-type.service';
import * as numbering from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';

describe('Cash Advance Type maintenance', () => {
  const user = { id: 7, companyId: 3, role: AppRole.SUPER_ADMIN, permissions: [] } as never;
  const findFirst = jest.fn();
  const create = jest.fn();
  const update = jest.fn();
  const termFindFirst = jest.fn();
  const paymentTypeFindFirst = jest.fn();
  const typeStore = { findFirst, create, update, findMany: jest.fn() };
  const transaction = jest.fn(async (operation: (tx: unknown) => Promise<unknown>) => operation({ cashAdvanceType: typeStore }));
  const references = { units: jest.fn().mockResolvedValue([{ id: 9 }]), module: jest.fn(), branch: jest.fn() };
  const service = new CashAdvanceTypeService(
    {
      persistence: {
        $transaction: transaction,
        cashAdvanceType: typeStore,
        term: { findFirst: termFindFirst },
        paymentType: { findFirst: paymentTypeFindFirst },
      },
    } as never,
    {
      assertCompanyAccess: jest.fn(),
      auditUserNames: jest.fn().mockResolvedValue(new Map([[7, 'Jane Admin']])),
      numberingReferences: () => references,
    } as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    termFindFirst.mockResolvedValue(null);
    paymentTypeFindFirst.mockResolvedValue(null);
    jest.spyOn(numbering, 'resolveTransactionNumberForCompanyBranch').mockResolvedValue('CATM000001');
  });

  it('creates a company-wide type and returns its decimal limit', async () => {
    findFirst.mockResolvedValue(null);
    termFindFirst.mockResolvedValue({ id: 8n, name: 'Seven days', period: 7, dateMode: 'DAY' });
    create.mockImplementation(async ({ data }) => ({
      id: 11n,
      status: 'ACTIVE',
      liquidationTerm: { name: 'Seven days', period: 7, dateMode: 'DAY' },
      ...data,
    }));
    const result = await service.save(user, {
      name: ' Travel ',
      liquidationTermId: '8',
      limit: 2000,
    });
    expect(termFindFirst).toHaveBeenCalledWith({ where: { id: 8n, companyId: 3, deletedAt: null, status: 'ACTIVE' } });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        companyId: 3,
        code: 'CATM000001',
        name: 'Travel',
        liquidationTermId: 8n,
        limit: new Prisma.Decimal(2000),
        createdByUserId: 7,
        updatedByUserId: 7,
      }),
      include: { liquidationTerm: true, defaultPaymentType: true },
    });
    expect(create.mock.calls[0][0].data).not.toHaveProperty('term');
    expect(create.mock.calls[0][0].data).not.toHaveProperty('termUnit');
    expect(result.record).toMatchObject({
      id: '11',
      code: 'CATM000001',
      name: 'Travel',
      liquidationTermId: '8',
      liquidationTermName: 'Seven days',
      limit: 2000,
      createdBy: 'Jane Admin',
      updatedBy: 'Jane Admin',
    });
    expect(numbering.resolveTransactionNumberForCompanyBranch).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        companyId: 3,
        branchUnitId: 9,
        moduleCode: 'CATM',
      }),
      references,
    );
  });

  it('forwards a manual code to numbering and keeps an existing code immutable', async () => {
    findFirst.mockResolvedValue(null);
    create.mockImplementation(async ({ data }) => ({ id: 13n, status: 'ACTIVE', ...data }));
    await service.save(user, { name: 'Travel', code: 'TRAVEL' });
    expect(numbering.resolveTransactionNumberForCompanyBranch).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        requestedTransactionNumber: 'TRAVEL',
        moduleCode: 'CATM',
      }),
      references,
    );

    findFirst.mockResolvedValueOnce({ id: 13n, code: 'CATM000001' }).mockResolvedValueOnce(null);
    update.mockResolvedValue({ id: 13n, code: 'CATM000001', name: 'Travel', status: 'ACTIVE', limit: null });
    await service.save(user, { name: 'Travel', code: 'CHANGED' }, '13');
    expect(update.mock.calls[0][0].data).not.toHaveProperty('code');
  });

  it('allows CA users to read types but requires CATM to change them', async () => {
    const caUser = { id: 8, companyId: 3, role: AppRole.USER, permissions: ['CA:view'] } as never;
    typeStore.findMany.mockResolvedValue([]);
    await expect(service.list(caUser)).resolves.toEqual({ records: [] });
    await expect(service.save(caUser, { name: 'Travel' })).rejects.toThrow('permission');
    await expect(service.setStatus(caUser, '1', 'INACTIVE')).rejects.toThrow('permission');
  });

  it('rejects duplicate names and unknown liquidation terms', async () => {
    findFirst.mockResolvedValue({ id: 5n });
    await expect(service.save(user, { name: 'Travel' })).rejects.toThrow('already exists');
    await expect(service.save(user, { name: 'Travel', liquidationTermId: '9' })).rejects.toThrow('Select an active Liquidation Term');
  });

  it('stores an hour-based term, due basis and default payment method', async () => {
    findFirst.mockResolvedValue(null);
    termFindFirst.mockResolvedValue({ id: 9n, name: '48 Hours', period: 48, dateMode: 'HOUR' });
    paymentTypeFindFirst.mockResolvedValue({ id: 4n, name: 'Cash' });
    create.mockImplementation(async ({ data }) => ({
      id: 12n,
      status: 'ACTIVE',
      liquidationTerm: { name: '48 Hours', period: 48, dateMode: 'HOUR' },
      defaultPaymentType: { name: 'Cash' },
      ...data,
    }));
    const result = await service.save(user, { name: 'Travel', liquidationTermId: '9', dueDateBasis: 'ACTUAL_ARRIVAL', defaultPaymentTypeId: '4' });
    expect(paymentTypeFindFirst).toHaveBeenCalledWith({ where: { id: 4n, companyId: 3, deletedAt: null, status: 'ACTIVE' } });
    expect(create.mock.calls[0][0].data).toMatchObject({ dueDateBasis: 'ACTUAL_ARRIVAL', defaultPaymentTypeId: 4n });
    expect(result.record).toMatchObject({
      term: 48,
      termUnit: 'HOUR',
      dueDateBasis: 'ACTUAL_ARRIVAL',
      defaultPaymentTypeId: '4',
      defaultPaymentTypeName: 'Cash',
    });
  });

  it('rejects an unknown default payment method and keeps stored defaults when older clients omit them', async () => {
    await expect(service.save(user, { name: 'Travel', defaultPaymentTypeId: '99' })).rejects.toThrow('Default Payment Method');
    findFirst.mockResolvedValueOnce({ id: 5n, companyId: 3 }).mockResolvedValueOnce(null);
    update.mockResolvedValue({ id: 5n, name: 'Travel', status: 'ACTIVE', limit: null });
    await service.save(user, { name: 'Travel' }, '5');
    expect(update.mock.calls[0][0].data).not.toHaveProperty('dueDateBasis');
    expect(update.mock.calls[0][0].data).not.toHaveProperty('defaultPaymentTypeId');
    expect(update.mock.calls[0][0].data).not.toHaveProperty('code');
  });

  it('changes status only for a type in the active company', async () => {
    findFirst.mockResolvedValue({ id: 5n, companyId: 3 });
    update.mockResolvedValue({ id: 5n, name: 'Travel', status: 'INACTIVE', limit: null });
    await expect(service.setStatus(user, '5', 'INACTIVE')).resolves.toMatchObject({ record: { status: 'INACTIVE' } });
    expect(findFirst).toHaveBeenCalledWith({ where: { id: 5n, companyId: 3 } });
    expect(update).toHaveBeenCalledWith({
      where: { id: 5n },
      data: { status: 'INACTIVE', updatedByUserId: 7 },
      include: { liquidationTerm: true, defaultPaymentType: true },
    });
  });
});
