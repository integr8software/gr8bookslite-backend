import { BadRequestException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import type { CompanyCurrencyService } from '../../../common/currency/company-currency.service';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import type { CoreLookupService } from '../../../core/access/core-lookup.service';
import type { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CurrencyDenominationService } from './currency-denomination.service';

const user = { id: 9, companyId: 12, permissions: [] } as unknown as AuthUser;

function row(overrides: Partial<{ id: number; value: string; kind: string; label: string; sortOrder: number; currencyCode: string }> = {}) {
  return {
    id: 1,
    countryCode: 'PH',
    currencyCode: 'PHP',
    value: new Prisma.Decimal(overrides.value ?? '1000'),
    kind: 'BILL',
    label: 'PHP 1,000',
    sortOrder: 1,
    isActive: true,
    ...overrides,
    ...(overrides.value ? { value: new Prisma.Decimal(overrides.value) } : {}),
  };
}

function createHarness(rows: ReturnType<typeof row>[] = []) {
  const currencyDenomination = { findMany: jest.fn().mockResolvedValue(rows) };
  const books = { persistence: { currencyDenomination } } as unknown as BooksPrismaService;
  const core = { assertCompanyAccess: jest.fn().mockResolvedValue(undefined) };
  const companyCurrency = { getBaseCurrencyCode: jest.fn().mockResolvedValue('PHP') };
  const service = new CurrencyDenominationService(books, core as unknown as CoreLookupService, companyCurrency as unknown as CompanyCurrencyService);
  return { service, currencyDenomination, core, companyCurrency };
}

describe('CurrencyDenominationService.list', () => {
  it("defaults to the active company's base currency", async () => {
    const { service, companyCurrency, currencyDenomination } = createHarness();
    await expect(service.list(user)).resolves.toEqual({ currencyCode: 'PHP', denominations: [] });
    expect(companyCurrency.getBaseCurrencyCode).toHaveBeenCalledWith(12);
    expect(currencyDenomination.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { currencyCode: 'PHP', isActive: true } }));
  });

  it('normalizes an explicit currency code and skips the base-currency lookup', async () => {
    const { service, companyCurrency, currencyDenomination } = createHarness();
    await expect(service.list(user, ' usd ')).resolves.toMatchObject({ currencyCode: 'USD' });
    expect(companyCurrency.getBaseCurrencyCode).not.toHaveBeenCalled();
    expect(currencyDenomination.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { currencyCode: 'USD', isActive: true } }));
  });

  it('returns only active denominations, bills first then highest value', async () => {
    const { service, currencyDenomination } = createHarness();
    await service.list(user);
    expect(currencyDenomination.findMany).toHaveBeenCalledWith({
      where: { currencyCode: 'PHP', isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { value: 'desc' }],
    });
  });

  it('maps Decimal values to numbers and omits internal columns', async () => {
    const { service } = createHarness([row(), row({ id: 2, value: '0.25', kind: 'COIN', label: '25 centavos', sortOrder: 20 })]);
    const result = await service.list(user);
    expect(result.denominations).toEqual([
      { id: 1, countryCode: 'PH', currencyCode: 'PHP', value: 1000, kind: 'BILL', label: 'PHP 1,000', sortOrder: 1 },
      { id: 2, countryCode: 'PH', currencyCode: 'PHP', value: 0.25, kind: 'COIN', label: '25 centavos', sortOrder: 20 },
    ]);
  });

  it('checks company access before reading denominations', async () => {
    const { service, core, currencyDenomination } = createHarness();
    core.assertCompanyAccess.mockRejectedValueOnce(new BadRequestException('No access.'));
    await expect(service.list(user)).rejects.toBeInstanceOf(BadRequestException);
    expect(core.assertCompanyAccess).toHaveBeenCalledWith(user, 12);
    expect(currencyDenomination.findMany).not.toHaveBeenCalled();
  });

  it('requires an active company', async () => {
    const { service, currencyDenomination } = createHarness();
    await expect(service.list({ ...user, companyId: null })).rejects.toBeInstanceOf(BadRequestException);
    expect(currencyDenomination.findMany).not.toHaveBeenCalled();
  });
});
