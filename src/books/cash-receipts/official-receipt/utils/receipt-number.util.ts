import { cleanOptional } from '../../../../common/utils/string-normalization.util';

export function resolveReceiptNo(receiptNo: string | null | undefined, requestedTransactionNo: string | null | undefined, resolvedTransactionNo: string) {
  const normalizedReceiptNo = cleanOptional(receiptNo);
  const normalizedRequestedNo = cleanOptional(requestedTransactionNo);

  return normalizedReceiptNo && normalizedReceiptNo !== normalizedRequestedNo ? normalizedReceiptNo : resolvedTransactionNo;
}
