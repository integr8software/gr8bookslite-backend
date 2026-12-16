import type { BooksSeedTransaction } from '../../../../prisma/books-seed-client';
import { DiscountStatus, DiscountType, DiscountValueType, Prisma } from '#gr8neo/prisma/books';

import { resolveDiscountChartAccount } from '../utils/discount-chart-account.util';

type DiscountWriteClient = BooksSeedTransaction;

export const DiscountsSeedRecords = [
  {
    name: 'Prompt Payment',
    description: 'Use for sales invoices when customers receive a discount for paying within the agreed early-payment period.',
    type: DiscountType.SALES,
    valueType: DiscountValueType.PERCENTAGE,
    value: 5,
    accountTitle: 'Sales Discount - Prompt Payment',
  },
  {
    name: 'Trade Discount',
    description: 'Use for standard sales price reductions given to resellers, dealers, or trade customers before billing.',
    type: DiscountType.SALES,
    valueType: DiscountValueType.PERCENTAGE,
    value: 7.5,
    accountTitle: 'Sales Discount - Trade',
  },
  {
    name: 'Volume Sales Discount',
    description: 'Use for sales transactions where the customer qualifies for a discount because the order meets a volume threshold.',
    type: DiscountType.SALES,
    valueType: DiscountValueType.PERCENTAGE,
    value: 10,
    accountTitle: 'Sales Discount - Volume Sales',
  },
  {
    name: 'Senior Citizen Discount',
    description: 'Use for legally required or company-approved senior citizen sales discounts when the customer is eligible.',
    type: DiscountType.SALES,
    valueType: DiscountValueType.PERCENTAGE,
    value: 20,
    accountTitle: 'Sales Discount - Senior Citizen',
  },
  {
    name: 'PWD Discount',
    description: 'Use for legally required or company-approved PWD sales discounts when the customer is eligible.',
    type: DiscountType.SALES,
    valueType: DiscountValueType.PERCENTAGE,
    value: 20,
    accountTitle: 'Sales Discount - PWD',
  },
  {
    name: 'Promotional Discount',
    description: 'Use for temporary campaign, seasonal, launch, or marketing discounts applied to customer sales.',
    type: DiscountType.SALES,
    valueType: DiscountValueType.PERCENTAGE,
    value: 10,
    accountTitle: 'Sales Discount - Promotional',
  },
  {
    name: 'Loyalty Discount',
    description: 'Use for sales discounts granted to repeat customers, members, or loyalty program participants.',
    type: DiscountType.SALES,
    valueType: DiscountValueType.PERCENTAGE,
    value: 5,
    accountTitle: 'Sales Discount - Loyalty',
  },
  {
    name: 'Employee Discount',
    description: 'Use for sales discounts granted to employees under an approved employee purchase policy.',
    type: DiscountType.SALES,
    valueType: DiscountValueType.PERCENTAGE,
    value: 10,
    accountTitle: 'Sales Discount - Employee',
  },
  {
    name: 'Special Approval Discount',
    description: 'Use for sales discounts that require manager or authorized approval outside standard discount policies.',
    type: DiscountType.SALES,
    valueType: DiscountValueType.PERCENTAGE,
    value: 15,
    accountTitle: 'Sales Discount - Special Approval',
  },
  {
    name: 'Fixed Sales Discount',
    description: 'Use for sales transactions where a fixed amount is deducted from the invoice instead of a percentage.',
    type: DiscountType.SALES,
    valueType: DiscountValueType.FIXED,
    value: 100,
    accountTitle: 'Sales Discount - Fixed Amount',
  },
  {
    name: 'Supplier Early Payment',
    description: 'Use for purchase transactions when the supplier gives a discount for paying before the due date.',
    type: DiscountType.PURCHASES,
    valueType: DiscountValueType.PERCENTAGE,
    value: 2,
    accountTitle: 'Purchase Discount - Supplier Early Payment',
  },
  {
    name: 'Volume Purchase Discount',
    description: 'Use for purchase transactions where the supplier grants a fixed discount because the order meets a volume threshold.',
    type: DiscountType.PURCHASES,
    valueType: DiscountValueType.FIXED,
    value: 100,
    accountTitle: 'Purchase Discount - Volume Purchase',
  },
  {
    name: 'Supplier Trade Discount',
    description: 'Use for regular supplier trade discounts deducted from purchase cost before recording the payable.',
    type: DiscountType.PURCHASES,
    valueType: DiscountValueType.PERCENTAGE,
    value: 5,
    accountTitle: 'Purchase Discount - Supplier Trade',
  },
  {
    name: 'Purchase Rebate',
    description: 'Use for supplier rebates or purchase discounts earned after meeting agreed buying conditions.',
    type: DiscountType.PURCHASES,
    valueType: DiscountValueType.PERCENTAGE,
    value: 3,
    accountTitle: 'Purchase Discount - Rebate',
  },
  {
    name: 'Bulk Purchase Discount',
    description: 'Use for supplier discounts granted when purchases are ordered or received in bulk quantities.',
    type: DiscountType.PURCHASES,
    valueType: DiscountValueType.PERCENTAGE,
    value: 10,
    accountTitle: 'Purchase Discount - Bulk Purchase',
  },
] as const;

export async function seedCompanyDiscountsDefaults(tx: DiscountWriteClient, companyId: number, skip: ReadonlySet<string> = new Set()) {
  const discountFindManyArgs1 = {
    where: {
      companyId,
      name: {
        in: DiscountsSeedRecords.map((discount) => discount.name),
      },
    },
    select: { name: true },
  } satisfies Prisma.DiscountFindManyArgs;
  const findManyDiscount1 = tx.discount.findMany<typeof discountFindManyArgs1>;
  const existingDiscounts = await findManyDiscount1(discountFindManyArgs1);
  const existingNames = new Set(existingDiscounts.map((discount) => discount.name));
  const missingDiscounts = DiscountsSeedRecords.filter((discount) => !existingNames.has(discount.name) && !skip.has(discount.name));

  let createdCount = 0;

  for (const discount of missingDiscounts) {
    const chartAccount = await resolveDiscountChartAccount(tx, {
      companyId,
      type: discount.type,
      accountTitle: discount.accountTitle,
      createdByUserId: null,
    });

    const discountCreateManyArgs2 = {
      data: [
        {
          companyId,
          chartAccountId: chartAccount.id,
          name: discount.name,
          description: discount.description,
          type: discount.type,
          valueType: discount.valueType,
          value: discount.value,
          status: DiscountStatus.ACTIVE,
          createdByUserId: null,
        },
      ],
      skipDuplicates: true,
    } satisfies Prisma.DiscountCreateManyArgs;
    const createManyDiscount2 = tx.discount.createMany<typeof discountCreateManyArgs2>;
    const created = await createManyDiscount2(discountCreateManyArgs2);
    createdCount += created.count;
  }

  return createdCount;
}
