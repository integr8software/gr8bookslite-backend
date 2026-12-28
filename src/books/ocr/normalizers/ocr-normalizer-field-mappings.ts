export const OCR_TEXTRACT_SUMMARY_FIELD_TYPES = [
  'INVOICE_RECEIPT_ID',
  'INVOICE_RECEIPT_DATE',
  'DUE_DATE',
  'TAX_PAYER_ID',
  'VENDOR_VAT_NUMBER',
  'TAX_ID',
  'VENDOR_NAME',
  'RECEIVER_NAME',
  'CUSTOMER_NAME',
  'NAME',
  'SUBTOTAL',
  'TAX',
  'VAT',
  'DISCOUNT',
  'TOTAL',
  'PO_NUMBER',
] as const;

type TextractSummaryFieldType = (typeof OCR_TEXTRACT_SUMMARY_FIELD_TYPES)[number];
type RegisteredModuleCode = 'APV' | 'SI' | 'BI' | 'PCV' | 'CV' | 'GR' | 'RFP' | 'PR' | 'PO' | 'OR' | 'CR' | 'PVR' | 'AR' | 'PDCW';
const REGISTERED_MODULE_CODES: readonly RegisteredModuleCode[] = ['APV', 'SI', 'BI', 'PCV', 'CV', 'GR', 'RFP', 'PR', 'PO', 'OR', 'CR', 'PVR', 'AR', 'PDCW'];
type NormalizedOcrFieldKey =
  | 'invoiceNumber'
  | 'receiptNumber'
  | 'checkNumber'
  | 'drNumber'
  | 'statementNumber'
  | 'invoiceDate'
  | 'receiptDate'
  | 'checkDate'
  | 'deliveryDate'
  | 'statementDate'
  | 'prDate'
  | 'documentDate'
  | 'dueDate'
  | 'tin'
  | 'supplierName'
  | 'merchantName'
  | 'payeeName'
  | 'customerName'
  | 'receivedBy'
  | 'subtotal'
  | 'vatAmount'
  | 'discount'
  | 'discountAmount'
  | 'totalAmount'
  | 'amountDue'
  | 'poNumber';

/**
 * Provider field identity to Neo normalized field identity for mappings whose
 * meaning depends on the transaction module. Generic tax-ID aliases remain in
 * OcrNormalizer because they have the same meaning regardless of module.
 */
export const OCR_NORMALIZER_MODULE_FIELD_MAPPINGS: Record<RegisteredModuleCode, Partial<Record<TextractSummaryFieldType, NormalizedOcrFieldKey>>> = {
  APV: {
    INVOICE_RECEIPT_ID: 'invoiceNumber',
    INVOICE_RECEIPT_DATE: 'invoiceDate',
    VENDOR_NAME: 'supplierName',
    NAME: 'supplierName',
    SUBTOTAL: 'subtotal',
    TAX: 'vatAmount',
    VAT: 'vatAmount',
    DISCOUNT: 'discount',
    TOTAL: 'totalAmount',
  },
  SI: {
    INVOICE_RECEIPT_ID: 'invoiceNumber',
    INVOICE_RECEIPT_DATE: 'invoiceDate',
    RECEIVER_NAME: 'customerName',
    CUSTOMER_NAME: 'customerName',
    NAME: 'customerName',
    TOTAL: 'totalAmount',
  },
  BI: {
    INVOICE_RECEIPT_ID: 'invoiceNumber',
    INVOICE_RECEIPT_DATE: 'invoiceDate',
    RECEIVER_NAME: 'customerName',
    CUSTOMER_NAME: 'customerName',
    TOTAL: 'totalAmount',
  },
  PCV: {
    INVOICE_RECEIPT_ID: 'receiptNumber',
    INVOICE_RECEIPT_DATE: 'receiptDate',
    VENDOR_NAME: 'merchantName',
    NAME: 'merchantName',
    TOTAL: 'totalAmount',
  },
  CV: {
    INVOICE_RECEIPT_ID: 'receiptNumber',
    INVOICE_RECEIPT_DATE: 'receiptDate',
    VENDOR_NAME: 'merchantName',
    NAME: 'merchantName',
    TOTAL: 'totalAmount',
  },
  GR: {
    INVOICE_RECEIPT_ID: 'drNumber',
    INVOICE_RECEIPT_DATE: 'deliveryDate',
    VENDOR_NAME: 'supplierName',
    NAME: 'supplierName',
    RECEIVER_NAME: 'receivedBy',
    CUSTOMER_NAME: 'receivedBy',
    PO_NUMBER: 'poNumber',
  },
  RFP: {
    INVOICE_RECEIPT_ID: 'statementNumber',
    INVOICE_RECEIPT_DATE: 'statementDate',
    DUE_DATE: 'dueDate',
    VENDOR_NAME: 'payeeName',
    NAME: 'payeeName',
    TOTAL: 'amountDue',
  },
  PR: {
    INVOICE_RECEIPT_DATE: 'prDate',
    VENDOR_NAME: 'supplierName',
    NAME: 'supplierName',
    TOTAL: 'totalAmount',
  },
  PO: {
    INVOICE_RECEIPT_DATE: 'documentDate',
    DUE_DATE: 'deliveryDate',
    VENDOR_NAME: 'supplierName',
    NAME: 'supplierName',
    SUBTOTAL: 'subtotal',
    TAX: 'vatAmount',
    VAT: 'vatAmount',
    DISCOUNT: 'discountAmount',
    TOTAL: 'totalAmount',
  },
  OR: {
    INVOICE_RECEIPT_ID: 'receiptNumber',
    INVOICE_RECEIPT_DATE: 'receiptDate',
    CUSTOMER_NAME: 'customerName',
    RECEIVER_NAME: 'customerName',
    TOTAL: 'totalAmount',
  },
  CR: {
    INVOICE_RECEIPT_ID: 'receiptNumber',
    INVOICE_RECEIPT_DATE: 'receiptDate',
    CUSTOMER_NAME: 'customerName',
    RECEIVER_NAME: 'customerName',
    TOTAL: 'totalAmount',
  },
  PVR: {
    INVOICE_RECEIPT_ID: 'receiptNumber',
    INVOICE_RECEIPT_DATE: 'receiptDate',
    CUSTOMER_NAME: 'customerName',
    RECEIVER_NAME: 'customerName',
    TOTAL: 'totalAmount',
  },
  AR: {
    INVOICE_RECEIPT_ID: 'receiptNumber',
    INVOICE_RECEIPT_DATE: 'receiptDate',
    CUSTOMER_NAME: 'customerName',
    RECEIVER_NAME: 'customerName',
    TOTAL: 'totalAmount',
  },
  PDCW: {
    INVOICE_RECEIPT_ID: 'checkNumber',
    INVOICE_RECEIPT_DATE: 'checkDate',
    TOTAL: 'totalAmount',
  },
};

function isRegisteredModuleCode(value: string): value is RegisteredModuleCode {
  return REGISTERED_MODULE_CODES.some((moduleCode) => moduleCode === value);
}

export function isTextractSummaryFieldType(value: string): value is TextractSummaryFieldType {
  return OCR_TEXTRACT_SUMMARY_FIELD_TYPES.some((fieldType) => fieldType === value);
}

export function resolveModuleSummaryFieldKey(moduleCode: string, fieldType: string): string | null {
  if (!isRegisteredModuleCode(moduleCode) || !isTextractSummaryFieldType(fieldType)) {
    return null;
  }

  return OCR_NORMALIZER_MODULE_FIELD_MAPPINGS[moduleCode][fieldType] ?? null;
}
