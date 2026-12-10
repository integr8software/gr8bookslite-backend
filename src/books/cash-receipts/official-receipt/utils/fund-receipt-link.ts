import type { FundReturnPurpose } from '#gr8neo/prisma/books';
import { BadRequestException } from '@nestjs/common';
import { parseOptionalPositiveBigIntId } from '../../../../common/utils/id.util';

/** Request fields that link an OR/CR/AR to a fund return or a count sheet settlement (decision 2026-11-28). */
export type FundReceiptLinkInput = {
  fundId?: string | null;
  fundReturnPurpose?: FundReturnPurpose | null;
  pcfRfCountSheetId?: string | null;
  serviceInvoiceId?: string | null;
  cashAdvanceRefundNo?: string | null;
  details?: object[];
};
export type FundReceiptLink = { fundId: bigint | null; fundReturnPurpose: FundReturnPurpose | null; pcfRfCountSheetId: bigint | null };

/** Resolves the stored link from a create or update request; omitted fields keep the current values on update. */
export function resolveFundReceiptLink(dto: FundReceiptLinkInput, current?: FundReceiptLink): FundReceiptLink {
  const fundId = dto.fundId !== undefined ? parseOptionalPositiveBigIntId(dto.fundId, 'Fund ID') : (current?.fundId ?? null);
  const purpose = dto.fundReturnPurpose !== undefined ? dto.fundReturnPurpose : (current?.fundReturnPurpose ?? null);
  const pcfRfCountSheetId =
    dto.pcfRfCountSheetId !== undefined ? parseOptionalPositiveBigIntId(dto.pcfRfCountSheetId, 'Count Sheet ID') : (current?.pcfRfCountSheetId ?? null);
  if (fundId && pcfRfCountSheetId) throw new BadRequestException('A receipt can return fund cash or settle a count sheet, not both.');
  if (
    (fundId || pcfRfCountSheetId) &&
    (dto.serviceInvoiceId ||
      dto.cashAdvanceRefundNo ||
      dto.details?.some((line) =>
        ['billingId', 'billingInvoiceId', 'billingStatementId', 'salesInvoiceId', 'serviceInvoiceId'].some((key) =>
          Boolean((line as Record<string, unknown>)[key]),
        ),
      ))
  ) {
    throw new BadRequestException('A fund return or Count Sheet settlement cannot also copy from an invoice, billing document or Cash Advance.');
  }
  return { fundId, fundReturnPurpose: fundId ? purpose : null, pcfRfCountSheetId };
}

/** A fund return or settlement is paid by the fund custodian, an employee party. */
export const isFundReceiptLinked = (link: FundReceiptLink) => Boolean(link.fundId || link.pcfRfCountSheetId);

export function mapFundReceiptLink(receipt: FundReceiptLink) {
  return {
    fundId: receipt.fundId?.toString() ?? null,
    fundReturnPurpose: receipt.fundReturnPurpose ?? null,
    pcfRfCountSheetId: receipt.pcfRfCountSheetId?.toString() ?? null,
  };
}
