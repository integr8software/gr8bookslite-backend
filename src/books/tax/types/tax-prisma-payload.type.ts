import { Prisma } from '#gr8neo/prisma/books';

export type TaxWithPostingRules = Prisma.TaxGetPayload<{
  include: {
    postingRules: true;
  };
}>;

export type TaxCompanyAccountMapping = Prisma.CompanyAccountMappingGetPayload<{
  include: {
    chartAccount: true;
  };
}>;
