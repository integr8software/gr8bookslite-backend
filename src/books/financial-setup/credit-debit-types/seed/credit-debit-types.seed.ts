import type { BooksSeedTransaction } from '../../../../prisma/books-seed-client';
import { ChartAccountStatus, CreditDebitMemoKind, type Prisma, type PrismaClient } from '#gr8neo/prisma/books';

/** Default memo types; defaultAccountCode is the standard chart account each one posts to. */
export const CreditDebitTypesDefaults = [
  {
    memoKind: CreditDebitMemoKind.CREDIT,
    name: 'Sales Return',
    description: 'Customer returned goods',
    defaultAccountCode: '4010000004',
  },
  {
    memoKind: CreditDebitMemoKind.CREDIT,
    name: 'Sales Discount',
    description: 'Additional discount granted to customer',
    defaultAccountCode: '4010001002',
  },
  {
    memoKind: CreditDebitMemoKind.CREDIT,
    name: 'Price Adjustment',
    description: 'Corrects an incorrect selling price',
    defaultAccountCode: '4010000004',
  },
  {
    memoKind: CreditDebitMemoKind.CREDIT,
    name: 'Overbilling Adjustment',
    description: 'Customer was billed more than they should have been',
    defaultAccountCode: '4010000004',
  },
  {
    memoKind: CreditDebitMemoKind.CREDIT,
    name: 'Damaged / Defective Goods',
    description: 'Credit issued because goods were damaged/defective',
    defaultAccountCode: '4010000004',
  },
  {
    memoKind: CreditDebitMemoKind.CREDIT,
    name: 'Short Shipment',
    description: 'Customer received fewer items than invoiced',
    defaultAccountCode: '4010000004',
  },
  {
    memoKind: CreditDebitMemoKind.CREDIT,
    name: 'Service Adjustment',
    description: 'Reduction for a service-related issue',
    defaultAccountCode: '4020000001',
  },
  {
    memoKind: CreditDebitMemoKind.CREDIT,
    name: 'Other Customer Credit',
    description: 'Miscellaneous credit to customer',
    defaultAccountCode: '4010000004',
  },
  {
    memoKind: CreditDebitMemoKind.DEBIT,
    name: 'Additional Billing',
    description: 'Additional amount that was not included in the original invoice',
    defaultAccountCode: '4010000001',
  },
  {
    memoKind: CreditDebitMemoKind.DEBIT,
    name: 'Price Adjustment',
    description: 'Selling price was undercharged',
    defaultAccountCode: '4010000001',
  },
  {
    memoKind: CreditDebitMemoKind.DEBIT,
    name: 'Underbilling Adjustment',
    description: 'Customer was billed less than the correct amount',
    defaultAccountCode: '4010000001',
  },
  {
    memoKind: CreditDebitMemoKind.DEBIT,
    name: 'Freight / Delivery Charge',
    description: 'Additional shipping or delivery charge',
    defaultAccountCode: '4010000003',
  },
  {
    memoKind: CreditDebitMemoKind.DEBIT,
    name: 'Handling Charge',
    description: 'Additional handling or processing fee',
    defaultAccountCode: '4010000003',
  },
  {
    memoKind: CreditDebitMemoKind.DEBIT,
    name: 'Service Charge',
    description: 'Additional service-related charge',
    defaultAccountCode: '4020000001',
  },
  {
    memoKind: CreditDebitMemoKind.DEBIT,
    name: 'Late Payment Charge',
    description: 'Penalty/charge due to late payment',
    defaultAccountCode: '4010000003',
  },
  {
    memoKind: CreditDebitMemoKind.DEBIT,
    name: 'Finance Charge / Interest',
    description: 'Interest charged on outstanding balance',
    defaultAccountCode: '4010000003',
  },
  {
    memoKind: CreditDebitMemoKind.DEBIT,
    name: 'Bank Charge',
    description: 'Bank-related charge passed to customer',
    defaultAccountCode: '4010000003',
  },
  {
    memoKind: CreditDebitMemoKind.DEBIT,
    name: 'Miscellaneous Charge',
    description: 'Other valid customer charges',
    defaultAccountCode: '4010000003',
  },
  {
    memoKind: CreditDebitMemoKind.DEBIT,
    name: 'Tax Adjustment',
    description: 'Additional VAT/tax amount due',
    defaultAccountCode: '2010002005',
  },
  {
    memoKind: CreditDebitMemoKind.DEBIT,
    name: 'EWT Adjustment',
    description: 'Adjustment related to withholding tax',
    defaultAccountCode: '1010104008',
  },
] as const;

/** Name shown in Accounting Setup; the kind is part of it because "Price Adjustment" is both a credit and a debit type. */
export const creditDebitTypeLabel = (row: { name: string; memoKind: string }) =>
  `${row.name} (${row.memoKind === CreditDebitMemoKind.CREDIT ? 'Credit' : 'Debit'})`;

/** Uniqueness key of a memo type: its kind and its name, case and outer spaces ignored. */
export const creditDebitTypeNameKey = (row: { name: string; memoKind: string }) => `${row.memoKind}:${row.name.trim().toLowerCase()}`;

export async function seedCompanyCreditDebitTypesDefaults(tx: BooksSeedTransaction | PrismaClient, companyId: number, skip: ReadonlySet<string> = new Set()) {
  const accountCodes = [...new Set(CreditDebitTypesDefaults.map((row) => row.defaultAccountCode))];
  const chartAccountFindManyArgs1 = {
    where: { companyId, accountCode: { in: accountCodes }, isPostingAccount: true, status: ChartAccountStatus.ACTIVE, deletedAt: null },
    select: { id: true, accountCode: true },
  } satisfies Prisma.ChartAccountFindManyArgs;
  const findManyChartAccount1 = tx.chartAccount.findMany<typeof chartAccountFindManyArgs1>;
  const accountIdByCode = new Map((await findManyChartAccount1(chartAccountFindManyArgs1)).map((account) => [account.accountCode, account.id]));
  // Names are unique per kind ignoring case, so an existing type (any case) is never duplicated or overwritten.
  const existing = await tx.creditDebitType.findMany({ where: { companyId }, select: { memoKind: true, name: true } });
  const existingKeys = new Set(existing.map(creditDebitTypeNameKey));
  const creditDebitTypesCreateManyArgs1 = {
    data: CreditDebitTypesDefaults.filter((row) => !skip.has(creditDebitTypeLabel(row)) && !existingKeys.has(creditDebitTypeNameKey(row))).map(
      ({ defaultAccountCode, ...row }) => {
        const defaultCoaId = accountIdByCode.get(defaultAccountCode) ?? null;
        // An own chart may lack the standard account; the type then waits inactive until the user picks one.
        return { ...row, companyId, defaultCoaId, status: defaultCoaId ? ChartAccountStatus.ACTIVE : ChartAccountStatus.INACTIVE };
      },
    ),
    skipDuplicates: true,
  } satisfies Prisma.CreditDebitTypeCreateManyArgs;
  const createManyCreditDebitType1 = tx.creditDebitType.createMany<typeof creditDebitTypesCreateManyArgs1>;
  await createManyCreditDebitType1(creditDebitTypesCreateManyArgs1);
}
