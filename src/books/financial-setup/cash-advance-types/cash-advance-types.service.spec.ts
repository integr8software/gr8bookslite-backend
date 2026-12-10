import { Prisma } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import { CashAdvanceTypesService } from './cash-advance-types.service';
import * as numbering from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';

describe('Cash Advance Type maintenance', () => {
  const user = { id: 7, companyId: 3, role: AppRole.SUPER_ADMIN, permissions: [] } as never;
  const findFirst = jest.fn();
  const create = jest.fn();
  const update = jest.fn();
  const termFindFirst = jest.fn();
  const paymentTypeFindFirst = jest.fn();
  const accountFindFirst = jest.fn();
  const accountFindMany = jest.fn();
  const typeStore = { findFirst, create, update, findMany: jest.fn() };
  const transaction = jest.fn(async (operation: (tx: unknown) => Promise<unknown>) => operation({ cashAdvanceType: typeStore }));
  const references = { units: jest.fn().mockResolvedValue([{ id: 9 }]), module: jest.fn(), branch: jest.fn() };
  const service = new CashAdvanceTypesService(
    {
      persistence: {
        $transaction: transaction,
        cashAdvanceType: typeStore,
        term: { findFirst: termFindFirst },
        chartAccount: { findFirst: accountFindFirst, findMany: accountFindMany },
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
    accountFindFirst.mockResolvedValue({ id: 8n, accountType: 'EXPENSE', accountCode: '1130', accountTitle: 'Advances to Employees' });
    accountFindMany.mockResolvedValue([]);
    jest.spyOn(numbering, 'resolveTransactionNumberForCompanyBranch').mockResolvedValue('CATM000001');
  });

  it('lists active posting Chart of Accounts entries using the same constraints as saves', async () => {
    accountFindMany.mockResolvedValue([
      { id: 8n, accountCode: '1130', accountTitle: 'Advances to Employees' },
      { id: 9n, accountCode: '5010', accountTitle: 'Travel Expense' },
    ]);
    const caUser = { id: 8, companyId: 3, role: AppRole.USER, permissions: ['CA:view'] } as never;
    await expect(service.advanceAccounts(caUser)).resolves.toEqual({
      options: [
        { accountId: '8', accountCode: '1130', accountTitle: 'Advances to Employees' },
        { accountId: '9', accountCode: '5010', accountTitle: 'Travel Expense' },
      ],
    });
    const expectedWhere = { companyId: 3, status: 'ACTIVE', deletedAt: null, isPostingAccount: true };
    expect(accountFindMany).toHaveBeenCalledWith({
      where: expectedWhere,
      select: { id: true, accountCode: true, accountTitle: true },
      orderBy: { accountCode: 'asc' },
    });

    findFirst.mockResolvedValueOnce({ id: 5n, advanceAccountId: 8n }).mockResolvedValueOnce(null);
    update.mockResolvedValue({ id: 5n, name: 'Travel', status: 'ACTIVE', limit: null });
    await service.save(user, { advanceAccountId: '8', name: 'Travel' }, '5');
    expect(accountFindFirst).toHaveBeenLastCalledWith({ where: { id: 8n, ...expectedWhere } });

    findFirst.mockResolvedValue({ id: 5n, advanceAccountId: 8n });
    await service.setStatus(user, '5', 'ACTIVE');
    expect(accountFindFirst).toHaveBeenLastCalledWith({ where: { id: 8n, ...expectedWhere } });
  });

  it('rejects unavailable mappings on save and activation before writing', async () => {
    accountFindFirst.mockResolvedValue(null);
    findFirst.mockResolvedValueOnce({ id: 5n, status: 'ACTIVE', advanceAccountId: 8n }).mockResolvedValueOnce(null);
    await expect(service.save(user, { advanceAccountId: '8', name: 'Travel' }, '5')).rejects.toThrow('active posting account');
    findFirst.mockResolvedValue({ id: 5n, advanceAccountId: 8n });
    await expect(service.setStatus(user, '5', 'ACTIVE')).rejects.toThrow('active posting account');
    expect(update).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('requires CA or CATM view access for Advance Account lookups', async () => {
    const noAccess = { id: 8, companyId: 3, role: AppRole.USER, permissions: [] } as never;
    await expect(service.advanceAccounts(noAccess)).rejects.toThrow('permission');
    expect(accountFindMany).not.toHaveBeenCalled();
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
      advanceAccountId: '8',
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
      include: { liquidationTerm: true, defaultPaymentType: true, advanceAccount: true },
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
    await service.save(user, { advanceAccountId: '8', name: 'Travel', code: 'TRAVEL' });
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
    await service.save(user, { advanceAccountId: '8', name: 'Travel', code: 'CHANGED' }, '13');
    expect(update.mock.calls[0][0].data).not.toHaveProperty('code');
  });

  it('allows CA users to read types but requires CATM to change them', async () => {
    const caUser = { id: 8, companyId: 3, role: AppRole.USER, permissions: ['CA:view'] } as never;
    typeStore.findMany.mockResolvedValue([]);
    await expect(service.list(caUser)).resolves.toEqual({ records: [] });
    await expect(service.save(caUser, { advanceAccountId: '8', name: 'Travel' })).rejects.toThrow('permission');
    await expect(service.setStatus(caUser, '1', 'INACTIVE')).rejects.toThrow('permission');
  });

  it('needs CATM:create to add and CATM:update to edit', async () => {
    const creator = { id: 8, companyId: 3, role: AppRole.USER, permissions: ['CATM:create'] } as never;
    const editor = { id: 8, companyId: 3, role: AppRole.USER, permissions: ['CATM:update'] } as never;
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({ id: 14n, code: 'CATM000001', name: 'Travel', status: 'ACTIVE', limit: null });

    await expect(service.save(creator, { advanceAccountId: '8', name: 'Travel' })).resolves.toBeDefined();
    await expect(service.save(creator, { advanceAccountId: '8', name: 'Travel' }, '13')).rejects.toThrow(
      'You do not have permission to update Cash Advance Types.',
    );
    await expect(service.save(editor, { advanceAccountId: '8', name: 'Travel' })).rejects.toThrow('You do not have permission to add Cash Advance Types.');
  });

  it('rejects duplicate names and unknown liquidation terms', async () => {
    findFirst.mockResolvedValue({ id: 5n });
    await expect(service.save(user, { advanceAccountId: '8', name: 'Travel' })).rejects.toThrow('already exists');
    await expect(service.save(user, { advanceAccountId: '8', name: 'Travel', liquidationTermId: '9' })).rejects.toThrow('Select an active Liquidation Term');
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
    const result = await service.save(user, {
      advanceAccountId: '8',
      name: 'Travel',
      liquidationTermId: '9',
      dueDateBasis: 'ACTUAL_ARRIVAL',
      defaultPaymentTypeId: '4',
    });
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
    await expect(service.save(user, { advanceAccountId: '8', name: 'Travel', defaultPaymentTypeId: '99' })).rejects.toThrow('Default Disbursement Method');
    findFirst.mockResolvedValueOnce({ id: 5n, companyId: 3, advanceAccountId: 8n }).mockResolvedValueOnce(null);
    update.mockResolvedValue({ id: 5n, name: 'Travel', status: 'ACTIVE', limit: null });
    await service.save(user, { advanceAccountId: '8', name: 'Travel' }, '5');
    expect(update.mock.calls[0][0].data).not.toHaveProperty('dueDateBasis');
    expect(update.mock.calls[0][0].data).not.toHaveProperty('defaultPaymentTypeId');
    expect(update.mock.calls[0][0].data).not.toHaveProperty('defaultDisbursementMethod');
    expect(update.mock.calls[0][0].data).not.toHaveProperty('code');
  });

  it("stores Cash as the Default Disbursement Method and reports the company's Cash Payment Type", async () => {
    findFirst.mockResolvedValue(null);
    paymentTypeFindFirst.mockResolvedValue({ id: 9n, name: 'Cash on Hand' });
    create.mockImplementation(async ({ data }) => ({ id: 12n, companyId: 3, status: 'ACTIVE', liquidationTerm: null, defaultPaymentType: null, ...data }));
    const result = await service.save(user, { advanceAccountId: '8', name: 'Travel', defaultDisbursementMethod: 'CASH' });
    expect(paymentTypeFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ classification: 'CASH' }) }));
    expect(create.mock.calls[0][0].data).toMatchObject({ defaultDisbursementMethod: 'CASH', defaultPaymentTypeId: null });
    expect(result.record).toMatchObject({ defaultDisbursementMethod: 'CASH', defaultPaymentTypeId: '9', defaultPaymentTypeName: 'Cash on Hand' });
  });

  it('rejects Cash together with a Payment Type, and clears Cash when a Payment Type is selected', async () => {
    await expect(service.save(user, { advanceAccountId: '8', name: 'Travel', defaultDisbursementMethod: 'CASH', defaultPaymentTypeId: '4' })).rejects.toThrow(
      'not both',
    );
    findFirst.mockResolvedValueOnce({ id: 5n, companyId: 3, advanceAccountId: 8n }).mockResolvedValueOnce(null);
    paymentTypeFindFirst.mockResolvedValue({ id: 4n, name: 'Check' });
    update.mockResolvedValue({
      id: 5n,
      name: 'Travel',
      status: 'ACTIVE',
      limit: null,
      defaultPaymentTypeId: 4n,
      defaultPaymentType: { name: 'Check' },
      defaultDisbursementMethod: null,
    });
    const result = await service.save(user, { advanceAccountId: '8', name: 'Travel', defaultPaymentTypeId: '4' }, '5');
    expect(update.mock.calls[0][0].data).toMatchObject({ defaultDisbursementMethod: null, defaultPaymentTypeId: 4n });
    expect(result.record).toMatchObject({ defaultDisbursementMethod: null, defaultPaymentTypeId: '4', defaultPaymentTypeName: 'Check' });
  });

  it('keeps a stored Cash default when an older client clears only defaultPaymentTypeId', async () => {
    findFirst.mockResolvedValueOnce({ id: 5n, companyId: 3, advanceAccountId: 8n }).mockResolvedValueOnce(null);
    update.mockResolvedValue({ id: 5n, name: 'Travel', status: 'ACTIVE', limit: null, defaultDisbursementMethod: 'CASH' });
    await service.save(user, { advanceAccountId: '8', name: 'Travel', defaultPaymentTypeId: null }, '5');
    expect(update.mock.calls[0][0].data).toMatchObject({ defaultPaymentTypeId: null });
    expect(update.mock.calls[0][0].data).not.toHaveProperty('defaultDisbursementMethod');
  });

  it('clears Cash when the Default Disbursement Method is explicitly cleared', async () => {
    findFirst.mockResolvedValueOnce({ id: 5n, companyId: 3, advanceAccountId: 8n }).mockResolvedValueOnce(null);
    update.mockResolvedValue({ id: 5n, name: 'Travel', status: 'ACTIVE', limit: null });
    await service.save(user, { advanceAccountId: '8', name: 'Travel', defaultDisbursementMethod: null, defaultPaymentTypeId: null }, '5');
    expect(update.mock.calls[0][0].data).toMatchObject({ defaultDisbursementMethod: null, defaultPaymentTypeId: null });
  });

  it('changes status only for a type in the active company', async () => {
    findFirst.mockResolvedValue({ id: 5n, companyId: 3, advanceAccountId: 8n });
    update.mockResolvedValue({ id: 5n, name: 'Travel', status: 'INACTIVE', limit: null });
    await expect(service.setStatus(user, '5', 'INACTIVE')).resolves.toMatchObject({ record: { status: 'INACTIVE' } });
    expect(findFirst).toHaveBeenCalledWith({ where: { id: 5n, companyId: 3 } });
    expect(update).toHaveBeenCalledWith({
      where: { id: 5n },
      data: { status: 'INACTIVE', updatedByUserId: 7 },
      include: { liquidationTerm: true, defaultPaymentType: true, advanceAccount: true },
    });
  });
});
