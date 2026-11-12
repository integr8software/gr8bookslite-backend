import { Prisma } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import { CashAdvanceTypeService } from './cash-advance-type.service';

describe('Cash Advance Type maintenance', () => {
  const user = { id: 7, companyId: 3, role: AppRole.SUPER_ADMIN, permissions: [] } as never;
  const findFirst = jest.fn();
  const create = jest.fn();
  const update = jest.fn();
  const termFindFirst = jest.fn();
  const typeStore = { findFirst, create, update, findMany: jest.fn() };
  const service = new CashAdvanceTypeService(
    { persistence: { cashAdvanceType: typeStore, term: { findFirst: termFindFirst } } } as never,
    { assertCompanyAccess: jest.fn() } as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    termFindFirst.mockResolvedValue(null);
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
        name: 'Travel',
        liquidationTermId: 8n,
        limit: new Prisma.Decimal(2000),
        createdByUserId: 7,
        updatedByUserId: 7,
      }),
      include: { liquidationTerm: true },
    });
    expect(create.mock.calls[0][0].data).not.toHaveProperty('term');
    expect(create.mock.calls[0][0].data).not.toHaveProperty('termUnit');
    expect(result.record).toMatchObject({ id: '11', name: 'Travel', liquidationTermId: '8', liquidationTermName: 'Seven days', limit: 2000 });
  });

  it('rejects duplicate names and unknown liquidation terms', async () => {
    findFirst.mockResolvedValue({ id: 5n });
    await expect(service.save(user, { name: 'Travel' })).rejects.toThrow('already exists');
    await expect(service.save(user, { name: 'Travel', liquidationTermId: '9' })).rejects.toThrow('Select an active Liquidation Term');
  });

  it('changes status only for a type in the active company', async () => {
    findFirst.mockResolvedValue({ id: 5n, companyId: 3 });
    update.mockResolvedValue({ id: 5n, name: 'Travel', status: 'INACTIVE', limit: null });
    await expect(service.setStatus(user, '5', 'INACTIVE')).resolves.toMatchObject({ record: { status: 'INACTIVE' } });
    expect(findFirst).toHaveBeenCalledWith({ where: { id: 5n, companyId: 3 } });
    expect(update).toHaveBeenCalledWith({ where: { id: 5n }, data: { status: 'INACTIVE', updatedByUserId: 7 }, include: { liquidationTerm: true } });
  });
});
