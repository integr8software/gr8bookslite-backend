import { BooksCompanyProvisioningService } from './books-company-provisioning.service';
import * as bankSeeds from '../maintenance/bank-masterfile/seed/bank-masterfile.seed';
import * as chartSeeds from '../maintenance/chart-of-accounts/seed/chart-of-accounts.seed';
import * as collectionSeeds from '../maintenance/collection-type/seed/collection-types.seed';
import * as creditDebitSeeds from '../maintenance/credit-debit-maintenance/seed/credit-debit-maintenance.seed';
import * as disbursementSeeds from '../maintenance/disbursement-type/seed/disbursement-types.seed';
import * as discountSeeds from '../maintenance/discount-maintenance/seed/discount-maintenance.seed';
import * as categorySeeds from '../maintenance/item-category/seed/item-category.seed';
import * as variationSeeds from '../maintenance/item-variations/seed/item-variations.seed';
import * as paymentSeeds from '../maintenance/payment-type-maintenance/seed/payment-type-maintenance.seed';
import * as responsibilitySeeds from '../maintenance/responsibility-center/seed/responsibility-center.seed';
import * as serviceSeeds from '../maintenance/services-maintenance/seed/services-maintenance.seed';
import * as termsSeeds from '../maintenance/terms-maintenance/seed/terms-maintenance.seed';
import * as unitSeeds from '../maintenance/unit-of-measurement/seed/unit-of-measurement.seed';
import * as warehouseSeeds from '../maintenance/warehouse-maintenance/seed/warehouse-maintenance.seed';
import * as companyPartySeed from '../maintenance/party-maintenance/seed/company-party.seed';
import * as userPartySeed from '../maintenance/party-maintenance/seed/user-party.seed';

describe('BooksCompanyProvisioningService', () => {
  const service = new BooksCompanyProvisioningService();
  const tx = {} as never;
  const company = {
    id: 42,
    name: 'Example Co',
    legalName: 'Example Company',
    taxpayerType: null,
    ownerFirstName: null,
    ownerMiddleName: null,
    ownerLastName: null,
    tin: null,
    email: null,
    contactNumber: null,
  };

  const operations = [
    [companyPartySeed, 'syncCompanyParty', 'company-party'],
    [userPartySeed, 'ensureUserParty', 'user-party'],
    [termsSeeds, 'seedCompanyTermsMaintenanceDefaults', 'terms'],
    [variationSeeds, 'seedCompanyItemVariationDefaults', 'item-variations'],
    [unitSeeds, 'seedCompanyUnitOfMeasurementDefaults', 'units'],
    [paymentSeeds, 'seedCompanyPaymentTypeMaintenanceDefaults', 'payment-types'],
    [chartSeeds, 'seedCompanyChartAccountDefaults', 'chart-of-accounts'],
    [serviceSeeds, 'seedCompanyServicesMaintenanceDefaults', 'services'],
    [creditDebitSeeds, 'seedCompanyCreditDebitMaintenanceDefaults', 'credit-debit'],
    [disbursementSeeds, 'seedCompanyDisbursementTypes', 'disbursement-types'],
    [collectionSeeds, 'seedCompanyCollectionTypes', 'collection-types'],
    [categorySeeds, 'seedCompanyItemCategoryDefaults', 'item-categories'],
    [discountSeeds, 'seedCompanyDiscountMaintenanceDefaults', 'discounts'],
    [responsibilitySeeds, 'seedCompanyResponsibilityCenterDefaults', 'responsibility-centers'],
    [bankSeeds, 'seedCompanyBankAccountDefaults', 'banks'],
    [warehouseSeeds, 'seedCompanyWarehouseMaintenanceDefaults', 'warehouses'],
  ] as const;

  afterEach(() => jest.restoreAllMocks());

  function mockOperations(calls: string[]) {
    for (const [module, method, label] of operations) {
      (jest.spyOn(module, method as never) as unknown as jest.Mock).mockImplementation(async () => {
        calls.push(label);
      });
    }
  }

  it('keeps the existing party and Books default initialization order', async () => {
    const calls: string[] = [];
    mockOperations(calls);

    const result = await service.initializeCompany(tx, { company, userId: 7, headOfficeId: 43 });

    expect(result).toEqual({ success: true });
    expect(calls).toEqual(operations.map(([, , label]) => label));
  });

  it('returns the original failure and stops later initialization steps', async () => {
    const calls: string[] = [];
    mockOperations(calls);
    const failure = new Error('Chart of Accounts defaults failed');
    jest.spyOn(chartSeeds, 'seedCompanyChartAccountDefaults').mockRejectedValue(failure);

    const result = await service.initializeCompany(tx, { company, userId: 7, headOfficeId: 43 });

    expect(result).toEqual({ success: false, error: failure });
    expect(calls).toEqual(['company-party', 'user-party', 'terms', 'item-variations', 'units', 'payment-types']);
  });

  it('allows explicit re-entry through the same initialization sequence', async () => {
    const calls: string[] = [];
    mockOperations(calls);

    const first = await service.initializeCompany(tx, { company, userId: 7, headOfficeId: 43 });
    const retry = await service.initializeCompany(tx, { company, userId: 7, headOfficeId: 43 });

    expect(first).toEqual({ success: true });
    expect(retry).toEqual({ success: true });
    expect(calls).toHaveLength(operations.length * 2);
    expect(calls.slice(0, operations.length)).toEqual(calls.slice(operations.length));
  });

  it('does not own company activation', async () => {
    const calls: string[] = [];
    mockOperations(calls);
    const companyUpdate = jest.fn();

    const result = await service.initializeCompany({ company: { update: companyUpdate } } as never, { company, userId: 7, headOfficeId: 43 });

    expect(result).toEqual({ success: true });
    expect(companyUpdate).not.toHaveBeenCalled();
  });
});
