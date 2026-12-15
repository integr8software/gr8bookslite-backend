import { PaymentTypeClassification, PaymentTypeStatus, Prisma } from '#gr8neo/prisma/books';

type PaymentTypeReader = Pick<Prisma.TransactionClient, 'paymentType'>;

export function findDefaultCashPaymentType(client: PaymentTypeReader, companyId: number) {
  return client.paymentType.findFirst({
    where: { companyId, deletedAt: null, status: PaymentTypeStatus.ACTIVE, classification: PaymentTypeClassification.CASH },
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
  });
}
