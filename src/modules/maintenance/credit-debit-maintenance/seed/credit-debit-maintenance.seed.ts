import type { Prisma, PrismaClient } from '@prisma/client';

export const CreditDebitMaintenanceDefaults = [
  {
    "seedKey": "credit-sales-return",
    "memoKind": "Credit",
    "memoType": "Sales Return",
    "purpose": "Customer returned goods",
    "defaultAccount": "Sales Returns and Allowances",
    "status": "Active",
    "normalizedName": "sales return"
  },
  {
    "seedKey": "credit-sales-discount",
    "memoKind": "Credit",
    "memoType": "Sales Discount",
    "purpose": "Additional discount granted to customer",
    "defaultAccount": "Sales Discounts",
    "status": "Active",
    "normalizedName": "sales discount"
  },
  {
    "seedKey": "credit-price-adjustment",
    "memoKind": "Credit",
    "memoType": "Price Adjustment",
    "purpose": "Corrects an incorrect selling price",
    "defaultAccount": "Sales Price Adjustment / Sales Returns and Allowances",
    "status": "Active",
    "normalizedName": "price adjustment"
  },
  {
    "seedKey": "credit-overbilling",
    "memoKind": "Credit",
    "memoType": "Overbilling Adjustment",
    "purpose": "Customer was billed more than they should have been",
    "defaultAccount": "Sales Adjustment / Sales Returns and Allowances",
    "status": "Active",
    "normalizedName": "overbilling adjustment"
  },
  {
    "seedKey": "credit-damaged",
    "memoKind": "Credit",
    "memoType": "Damaged / Defective Goods",
    "purpose": "Credit issued because goods were damaged/defective",
    "defaultAccount": "Sales Returns and Allowances",
    "status": "Active",
    "normalizedName": "damaged / defective goods"
  },
  {
    "seedKey": "credit-short-shipment",
    "memoKind": "Credit",
    "memoType": "Short Shipment",
    "purpose": "Customer received fewer items than invoiced",
    "defaultAccount": "Sales Adjustment / Sales Returns and Allowances",
    "status": "Active",
    "normalizedName": "short shipment"
  },
  {
    "seedKey": "credit-service",
    "memoKind": "Credit",
    "memoType": "Service Adjustment",
    "purpose": "Reduction for a service-related issue",
    "defaultAccount": "Service Revenue Adjustment",
    "status": "Active",
    "normalizedName": "service adjustment"
  },
  {
    "seedKey": "credit-other",
    "memoKind": "Credit",
    "memoType": "Other Customer Credit",
    "purpose": "Miscellaneous credit to customer",
    "defaultAccount": "Other Sales Adjustments",
    "status": "Active",
    "normalizedName": "other customer credit"
  },
  {
    "seedKey": "debit-additional",
    "memoKind": "Debit",
    "memoType": "Additional Billing",
    "purpose": "Additional amount that was not included in the original invoice",
    "defaultAccount": "Sales / Service Revenue",
    "status": "Active",
    "normalizedName": "additional billing"
  },
  {
    "seedKey": "debit-price-adjustment",
    "memoKind": "Debit",
    "memoType": "Price Adjustment",
    "purpose": "Selling price was undercharged",
    "defaultAccount": "Sales Adjustment",
    "status": "Active",
    "normalizedName": "price adjustment"
  },
  {
    "seedKey": "debit-underbilling",
    "memoKind": "Debit",
    "memoType": "Underbilling Adjustment",
    "purpose": "Customer was billed less than the correct amount",
    "defaultAccount": "Sales Adjustment",
    "status": "Active",
    "normalizedName": "underbilling adjustment"
  },
  {
    "seedKey": "debit-freight",
    "memoKind": "Debit",
    "memoType": "Freight / Delivery Charge",
    "purpose": "Additional shipping or delivery charge",
    "defaultAccount": "Freight / Delivery Income",
    "status": "Active",
    "normalizedName": "freight / delivery charge"
  },
  {
    "seedKey": "debit-handling",
    "memoKind": "Debit",
    "memoType": "Handling Charge",
    "purpose": "Additional handling or processing fee",
    "defaultAccount": "Handling Fee Income",
    "status": "Active",
    "normalizedName": "handling charge"
  },
  {
    "seedKey": "debit-service",
    "memoKind": "Debit",
    "memoType": "Service Charge",
    "purpose": "Additional service-related charge",
    "defaultAccount": "Service Revenue",
    "status": "Active",
    "normalizedName": "service charge"
  },
  {
    "seedKey": "debit-late-payment",
    "memoKind": "Debit",
    "memoType": "Late Payment Charge",
    "purpose": "Penalty/charge due to late payment",
    "defaultAccount": "Penalty / Interest Income",
    "status": "Active",
    "normalizedName": "late payment charge"
  },
  {
    "seedKey": "debit-finance",
    "memoKind": "Debit",
    "memoType": "Finance Charge / Interest",
    "purpose": "Interest charged on outstanding balance",
    "defaultAccount": "Interest Income",
    "status": "Active",
    "normalizedName": "finance charge / interest"
  },
  {
    "seedKey": "debit-bank",
    "memoKind": "Debit",
    "memoType": "Bank Charge",
    "purpose": "Bank-related charge passed to customer",
    "defaultAccount": "Bank Charges Recovered",
    "status": "Active",
    "normalizedName": "bank charge"
  },
  {
    "seedKey": "debit-miscellaneous",
    "memoKind": "Debit",
    "memoType": "Miscellaneous Charge",
    "purpose": "Other valid customer charges",
    "defaultAccount": "Other Income",
    "status": "Active",
    "normalizedName": "miscellaneous charge"
  },
  {
    "seedKey": "debit-tax",
    "memoKind": "Debit",
    "memoType": "Tax Adjustment",
    "purpose": "Additional VAT/tax amount due",
    "defaultAccount": "Output VAT / Tax Payable",
    "status": "Active",
    "normalizedName": "tax adjustment"
  },
  {
    "seedKey": "debit-ewt",
    "memoKind": "Debit",
    "memoType": "EWT Adjustment",
    "purpose": "Adjustment related to withholding tax",
    "defaultAccount": "Withholding Tax Adjustment",
    "status": "Active",
    "normalizedName": "ewt adjustment"
  }
] as const;

export async function seedCompanyCreditDebitMaintenanceDefaults(tx: Prisma.TransactionClient | PrismaClient, companyId: number) {
  await tx.creditDebitMaintenance.createMany({ data: CreditDebitMaintenanceDefaults.map(row => ({ ...row, companyId })), skipDuplicates: true });
}
