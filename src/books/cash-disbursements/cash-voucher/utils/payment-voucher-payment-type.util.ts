import { BadRequestException } from '@nestjs/common';
import { PaymentTypeClassification, Prisma } from '#gr8neo/prisma/books';
import { parsePositiveBigIntId } from '../../../../common/utils/id.util';
import { cleanOptional } from '../../../../common/utils/string-normalization.util';

type PaymentTypeReader = Pick<Prisma.TransactionClient, 'paymentType'>;

export type ResolvedVoucherPaymentType = {
  paymentTypeId: bigint | null;
  /** Payment Type name snapshot saved in payment_method. */
  paymentMethod: string;
  classification: PaymentTypeClassification | null;
};

const PaymentTypeSelect = { id: true, name: true, classification: true } satisfies Prisma.PaymentTypeSelect;

/**
 * A Cash Voucher is always paid in cash, so its Payment Type must be classified CASH. There is no
 * hard-coded "Cash" any more: when the client sends no Payment Type, the company's CASH Payment
 * Type is used (the lowest sort order). Older clients that send only the name are matched by name
 * among CASH Payment Types.
 */
export async function resolveCashVoucherPaymentType(
  client: PaymentTypeReader,
  companyId: number,
  input: { paymentTypeId?: string | null; paymentMethod?: string | null },
): Promise<ResolvedVoucherPaymentType> {
  const paymentTypeId = cleanOptional(input.paymentTypeId);
  if (paymentTypeId) {
    const paymentType = await client.paymentType.findFirst({
      where: { id: parsePositiveBigIntId(paymentTypeId, 'Payment Type ID'), companyId, deletedAt: null },
      select: PaymentTypeSelect,
    });
    if (!paymentType) throw new BadRequestException('Payment Type does not belong to this company.');
    if (paymentType.classification !== PaymentTypeClassification.CASH) {
      throw new BadRequestException('Cash Voucher requires a Payment Type classified as Cash.');
    }
    return { paymentTypeId: paymentType.id, paymentMethod: paymentType.name, classification: paymentType.classification };
  }

  const name = cleanOptional(input.paymentMethod);
  const paymentType =
    (name
      ? await client.paymentType.findFirst({
          where: { companyId, deletedAt: null, classification: PaymentTypeClassification.CASH, name: { equals: name, mode: 'insensitive' } },
          select: PaymentTypeSelect,
        })
      : null) ??
    (await client.paymentType.findFirst({
      where: { companyId, deletedAt: null, status: 'ACTIVE', classification: PaymentTypeClassification.CASH },
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      select: PaymentTypeSelect,
    }));
  if (!paymentType) throw new BadRequestException('Set up a Payment Type classified as Cash first.');
  return { paymentTypeId: paymentType.id, paymentMethod: paymentType.name, classification: paymentType.classification };
}

/**
 * Disbursement Voucher Payment Type: by id when sent, otherwise by an exact (case-insensitive)
 * name match. A name that matches no Payment Type is kept as text with no link, as before.
 */
export async function resolveDisbursementVoucherPaymentType(
  client: PaymentTypeReader,
  companyId: number,
  input: { paymentTypeId?: string | null; paymentMethod?: string | null },
): Promise<ResolvedVoucherPaymentType> {
  const paymentTypeId = cleanOptional(input.paymentTypeId);
  if (paymentTypeId) {
    const paymentType = await client.paymentType.findFirst({
      where: { id: parsePositiveBigIntId(paymentTypeId, 'Payment Type ID'), companyId, deletedAt: null },
      select: PaymentTypeSelect,
    });
    if (!paymentType) throw new BadRequestException('Payment Type does not belong to this company.');
    return { paymentTypeId: paymentType.id, paymentMethod: paymentType.name, classification: paymentType.classification };
  }
  const name = cleanOptional(input.paymentMethod) ?? '';
  if (!name) return { paymentTypeId: null, paymentMethod: '', classification: null };
  const matches = await client.paymentType.findMany({
    where: { companyId, deletedAt: null, name: { equals: name, mode: 'insensitive' } },
    select: PaymentTypeSelect,
    take: 2,
  });
  const match = matches.length === 1 ? matches[0] : null;
  return { paymentTypeId: match?.id ?? null, paymentMethod: match?.name ?? name, classification: match?.classification ?? null };
}
