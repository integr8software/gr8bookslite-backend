import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '#gr8neo/prisma/books';
import { parsePositiveBigIntId } from '../../../../common/utils/id.util';
import { cleanOptional } from '../../../../common/utils/string-normalization.util';

/** Copy From links by id: the Service Invoice a receipt was prepared from must exist in the same company. */
export async function resolveReceiptServiceInvoiceId(tx: Prisma.TransactionClient, companyId: number, serviceInvoiceId: string | null | undefined) {
  const requested = cleanOptional(serviceInvoiceId);
  if (!requested) return null;
  const id = parsePositiveBigIntId(requested, 'serviceInvoiceId');
  const invoice = await tx.serviceInvoice.findFirst({ where: { companyId, id, deletedAt: null }, select: { id: true } });
  if (!invoice) {
    throw new BadRequestException('The copied Service Invoice was not found.');
  }
  return invoice.id;
}
