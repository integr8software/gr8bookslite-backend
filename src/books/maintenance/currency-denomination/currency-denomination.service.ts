import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { CompanyCurrencyService } from '../../../common/currency/company-currency.service';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { cleanCurrencyCode } from '../../../common/utils/string-normalization.util';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';

export type CurrencyDenominationKind = 'BILL' | 'COIN';

/** Reads the cash denominations available for counting (reference data, seeded per currency). */
@Injectable()
export class CurrencyDenominationService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly companyCurrency: CompanyCurrencyService,
  ) {}

  /** Active denominations for a currency; defaults to the active company's base currency. Bills first, highest value first. */
  async list(user: AuthUser, currencyCode?: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const currency = cleanCurrencyCode(currencyCode) ?? (await this.companyCurrency.getBaseCurrencyCode(companyId));
    const rows = await this.prisma.currencyDenomination.findMany({
      where: { currencyCode: currency, isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { value: 'desc' }],
    });
    return {
      currencyCode: currency,
      denominations: rows.map((row) => ({
        id: row.id,
        countryCode: row.countryCode,
        currencyCode: row.currencyCode,
        value: Number(row.value),
        kind: row.kind as CurrencyDenominationKind,
        label: row.label,
        sortOrder: row.sortOrder,
      })),
    };
  }
}
