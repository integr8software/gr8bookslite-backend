import { TermDateMode } from '#gr8neo/prisma/books';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { TermsLookupService } from './lookups/terms-lookup.service';
import { PaymentTermsController } from './payment-terms.controller';
import { PaymentTermsService } from './payment-terms.service';

describe('PaymentTermsController', () => {
  const paymentTermsService = {
    findAll: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    importTerms: jest.fn(),
    update: jest.fn(),
  };
  const termsLookupService = {
    findOptionsForCompanyUser: jest.fn(),
  };
  const controller = new PaymentTermsController(paymentTermsService as unknown as PaymentTermsService, termsLookupService as unknown as TermsLookupService);
  const user = { id: 1, companyId: 2 } as AuthUser;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('delegates generic term options to the lookup service', async () => {
    const query = {
      search: 'net',
      dateMode: TermDateMode.DAY,
    };
    const response = {
      terms: [
        {
          id: '1',
          name: 'Net 30',
          dateMode: TermDateMode.DAY,
          period: 30,
          status: 'ACTIVE',
        },
      ],
    };

    termsLookupService.findOptionsForCompanyUser.mockResolvedValue(response);

    await expect(controller.findOptions(user, query)).resolves.toBe(response);
    expect(termsLookupService.findOptionsForCompanyUser).toHaveBeenCalledWith(user, query);
    expect(paymentTermsService.findAll).not.toHaveBeenCalled();
  });

  it('keeps full list requests on the maintenance service', async () => {
    const query = { search: 'net' };
    const response = {
      terms: [],
      statistics: {},
      pagination: {},
      permissions: {},
    };

    paymentTermsService.findAll.mockResolvedValue(response);

    await expect(controller.findAll(user, query)).resolves.toBe(response);
    expect(paymentTermsService.findAll).toHaveBeenCalledWith(user, query);
    expect(termsLookupService.findOptionsForCompanyUser).not.toHaveBeenCalled();
  });
});
