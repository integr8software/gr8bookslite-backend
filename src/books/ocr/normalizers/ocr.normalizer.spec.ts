import type { AnalyzeExpenseCommandOutput } from '@aws-sdk/client-textract';
import type { OcrModuleConfigResponseDto } from '../../system-administration/ocr-maintenance/dto/ocr-module-config-response.dto';
import { OcrNormalizer } from './ocr.normalizer';

describe('OcrNormalizer', () => {
  let normalizer: OcrNormalizer;

  const mockApvConfig: OcrModuleConfigResponseDto = {
    id: 'cfg-apv-1',
    companyId: 1,
    moduleCode: 'APV',
    moduleName: 'Accounts Payable Voucher',
    documentType: 'Supplier Invoice / Billing Statement',
    category: 'Accounts Payable',
    ocrEnabled: true,
    reviewPolicy: 'Always Require Review',
    defaultConfidenceThreshold: 85,
    extractLineItems: true,
    status: 'Active',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    updatedBy: 'Admin',
    fieldRules: [
      {
        id: 'r1',
        fieldKey: 'supplierName',
        label: 'Supplier Name',
        dataType: 'text',
        extractionEnabled: true,
        required: true,
        confidenceThreshold: 90,
        autoFill: true,
      },
      {
        id: 'r2',
        fieldKey: 'tin',
        label: 'Tax Identification Number (TIN)',
        dataType: 'tin',
        extractionEnabled: true,
        required: true,
        confidenceThreshold: 95,
        autoFill: true,
      },
      {
        id: 'r3',
        fieldKey: 'invoiceNumber',
        label: 'Supplier Invoice Number',
        dataType: 'text',
        extractionEnabled: true,
        required: true,
        confidenceThreshold: 95,
        autoFill: true,
      },
      {
        id: 'r4',
        fieldKey: 'invoiceDate',
        label: 'Invoice Date',
        dataType: 'date',
        extractionEnabled: true,
        required: true,
        confidenceThreshold: 90,
        autoFill: true,
      },
      {
        id: 'r5',
        fieldKey: 'subtotal',
        label: 'Subtotal Amount',
        dataType: 'currency',
        extractionEnabled: true,
        required: true,
        confidenceThreshold: 95,
        autoFill: true,
      },
      {
        id: 'r6',
        fieldKey: 'vatAmount',
        label: 'VAT Amount',
        dataType: 'currency',
        extractionEnabled: true,
        required: true,
        confidenceThreshold: 98,
        autoFill: true,
      },
      {
        id: 'r7',
        fieldKey: 'discount',
        label: 'Discount',
        dataType: 'currency',
        extractionEnabled: true,
        required: false,
        confidenceThreshold: 85,
        autoFill: true,
      },
      {
        id: 'r8',
        fieldKey: 'totalAmount',
        label: 'Total Amount',
        dataType: 'currency',
        extractionEnabled: true,
        required: true,
        confidenceThreshold: 98,
        autoFill: true,
      },
    ],
  };

  beforeEach(() => {
    normalizer = new OcrNormalizer();
  });

  it('should normalize APV expense summary fields accurately', () => {
    const mockOutput: AnalyzeExpenseCommandOutput = {
      $metadata: {},
      DocumentMetadata: { Pages: 1 },
      ExpenseDocuments: [
        {
          SummaryFields: [
            {
              Type: { Text: 'VENDOR_NAME', Confidence: 98.4 },
              ValueDetection: { Text: 'Acme Hardware Corp.', Confidence: 98.4 },
            },
            {
              Type: { Text: 'TAX_PAYER_ID', Confidence: 96.1 },
              ValueDetection: { Text: '123-456-789-000', Confidence: 96.1 },
            },
            {
              Type: { Text: 'INVOICE_RECEIPT_ID', Confidence: 97.5 },
              ValueDetection: { Text: 'INV-2026-0042', Confidence: 97.5 },
            },
            {
              Type: { Text: 'INVOICE_RECEIPT_DATE', Confidence: 94.0 },
              ValueDetection: { Text: '2026-09-15', Confidence: 94.0 },
            },
            {
              Type: { Text: 'SUBTOTAL', Confidence: 93.2 },
              ValueDetection: { Text: '₱ 10,000.00', Confidence: 93.2 },
            },
            {
              Type: { Text: 'TAX', Confidence: 99.1 },
              ValueDetection: { Text: '1,200.00', Confidence: 99.1 },
            },
            {
              Type: { Text: 'TOTAL', Confidence: 98.8 },
              ValueDetection: { Text: 'PHP 11,200.00', Confidence: 98.8 },
            },
          ],
        },
      ],
    };

    const result = normalizer.normalize(mockOutput, mockApvConfig);

    expect(result.pageCount).toBe(1);
    expect(result.fieldCandidates.supplierName[0].normalizedValue).toBe('Acme Hardware Corp.');
    expect(result.fieldCandidates.supplierName[0].confidence).toBe(98.4);
    expect(result.fieldCandidates.tin[0].normalizedValue).toBe('123-456-789-000');
    expect(result.fieldCandidates.invoiceNumber[0].normalizedValue).toBe('INV-2026-0042');
    expect(result.fieldCandidates.subtotal[0].normalizedValue).toBe(10000.0);
    expect(result.fieldCandidates.vatAmount[0].normalizedValue).toBe(1200.0);
    expect(result.fieldCandidates.totalAmount[0].normalizedValue).toBe(11200.0);
  });

  it.each([
    ['APV invoice ID', 'APV', 'INVOICE_RECEIPT_ID', 'invoiceNumber'],
    ['CV receipt ID', 'CV', 'INVOICE_RECEIPT_ID', 'receiptNumber'],
    ['PR document date', 'PR', 'INVOICE_RECEIPT_DATE', 'prDate'],
    ['PO document date', 'PO', 'INVOICE_RECEIPT_DATE', 'documentDate'],
    ['legacy SI invoice ID', 'SI', 'INVOICE_RECEIPT_ID', 'invoiceNumber'],
    ['billing invoice ID', 'BI', 'INVOICE_RECEIPT_ID', 'invoiceNumber'],
    ['legacy PCV receipt ID', 'PCV', 'INVOICE_RECEIPT_ID', 'receiptNumber'],
    ['legacy GR delivery receipt ID', 'GR', 'INVOICE_RECEIPT_ID', 'drNumber'],
    ['legacy RFP statement ID', 'RFP', 'INVOICE_RECEIPT_ID', 'statementNumber'],
    ['official receipt ID', 'OR', 'INVOICE_RECEIPT_ID', 'receiptNumber'],
    ['collection receipt date', 'CR', 'INVOICE_RECEIPT_DATE', 'receiptDate'],
    ['provisional receipt customer', 'PVR', 'CUSTOMER_NAME', 'customerName'],
    ['acknowledgement receipt total', 'AR', 'TOTAL', 'totalAmount'],
    ['post dated check number', 'PDCW', 'INVOICE_RECEIPT_ID', 'checkNumber'],
    ['post dated check date', 'PDCW', 'INVOICE_RECEIPT_DATE', 'checkDate'],
    ['post dated check amount', 'PDCW', 'TOTAL', 'totalAmount'],
  ])('resolves typed module mapping: %s', (_title, moduleCode, typeText, expectedField) => {
    const result = normalizer.normalize(
      {
        $metadata: {},
        ExpenseDocuments: [{ SummaryFields: [{ Type: { Text: typeText }, ValueDetection: { Text: 'ref-123', Confidence: 90 } }] }],
      },
      { ...mockApvConfig, moduleCode, fieldRules: [] },
    );

    expect(result.fieldCandidates[expectedField]).toHaveLength(1);
    expect(result.fieldCandidates[expectedField][0].normalizedValue).toBe('ref-123');
  });

  it.each([
    ['Check No.', 'checkNumber'],
    ['Bank Name', 'bankName'],
  ])('reads the post dated check label %s', (label, expectedField) => {
    const result = normalizer.normalize(
      {
        $metadata: {},
        ExpenseDocuments: [
          { SummaryFields: [{ Type: { Text: 'OTHER' }, LabelDetection: { Text: label }, ValueDetection: { Text: 'value-1', Confidence: 90 } }] },
        ],
      },
      { ...mockApvConfig, moduleCode: 'PDCW', fieldRules: [] },
    );

    expect(result.fieldCandidates[expectedField][0].normalizedValue).toBe('value-1');
  });

  it('keeps generic tax-ID mappings and safely ignores unknown or unsupported module fields', () => {
    const genericResult = normalizer.normalize(
      { $metadata: {}, ExpenseDocuments: [{ SummaryFields: [{ Type: { Text: 'TAX_ID' }, ValueDetection: { Text: '123-45', Confidence: 88 } }] }] },
      { ...mockApvConfig, moduleCode: 'UNREGISTERED', fieldRules: [] },
    );
    const unknownFieldResult = normalizer.normalize(
      {
        $metadata: {},
        ExpenseDocuments: [
          {
            SummaryFields: [
              { Type: { Text: 'NEW_PROVIDER_FIELD' }, ValueDetection: { Text: 'unmapped', Confidence: 90 } },
              { Type: { Text: 'SUBTOTAL' }, ValueDetection: { Text: '100', Confidence: 90 } },
            ],
          },
        ],
      },
      { ...mockApvConfig, moduleCode: 'CV', fieldRules: [] },
    );

    expect(genericResult.fieldCandidates.tin).toHaveLength(1);
    expect(unknownFieldResult.fieldCandidates).toEqual({});
  });

  it('retains NAME label qualification and duplicate candidate confidence ordering', () => {
    const result = normalizer.normalize(
      {
        $metadata: {},
        ExpenseDocuments: [
          {
            SummaryFields: [
              { Type: { Text: 'NAME' }, LabelDetection: { Text: 'Supplier' }, ValueDetection: { Text: 'Lower confidence', Confidence: 70 } },
              { Type: { Text: 'NAME' }, LabelDetection: { Text: 'Vendor' }, ValueDetection: { Text: 'Higher confidence', Confidence: 95 } },
              { Type: { Text: 'NAME' }, LabelDetection: { Text: 'Customer' }, ValueDetection: { Text: 'Not a supplier', Confidence: 99 } },
            ],
          },
        ],
      },
      { ...mockApvConfig, fieldRules: [] },
    );

    expect(result.fieldCandidates.supplierName.map(({ rawValue }) => rawValue)).toEqual(['Higher confidence', 'Lower confidence']);
  });

  it('should rank duplicate candidate detections by highest confidence', () => {
    const mockOutput: AnalyzeExpenseCommandOutput = {
      $metadata: {},
      DocumentMetadata: { Pages: 1 },
      ExpenseDocuments: [
        {
          SummaryFields: [
            {
              Type: { Text: 'TOTAL', Confidence: 82.0 },
              ValueDetection: { Text: '11,000.00', Confidence: 82.0 },
            },
            {
              Type: { Text: 'TOTAL', Confidence: 99.4 },
              ValueDetection: { Text: '11,200.00', Confidence: 99.4 },
            },
          ],
        },
      ],
    };

    const result = normalizer.normalize(mockOutput, mockApvConfig);

    expect(result.fieldCandidates.totalAmount).toHaveLength(2);
    expect(result.fieldCandidates.totalAmount[0].normalizedValue).toBe(11200.0);
    expect(result.fieldCandidates.totalAmount[0].confidence).toBe(99.4);
    expect(result.fieldCandidates.totalAmount[1].normalizedValue).toBe(11000.0);
    expect(result.fieldCandidates.totalAmount[1].confidence).toBe(82.0);
  });

  it('should extract line items when extractLineItems is enabled', () => {
    const mockOutput: AnalyzeExpenseCommandOutput = {
      $metadata: {},
      ExpenseDocuments: [
        {
          LineItemGroups: [
            {
              LineItems: [
                {
                  LineItemExpenseFields: [
                    {
                      Type: { Text: 'ITEM', Confidence: 95.0 },
                      ValueDetection: { Text: 'Bond Paper A4 80gsm', Confidence: 95.0 },
                    },
                    {
                      Type: { Text: 'QUANTITY', Confidence: 92.0 },
                      ValueDetection: { Text: '5', Confidence: 92.0 },
                    },
                    {
                      Type: { Text: 'UNIT_PRICE', Confidence: 94.0 },
                      ValueDetection: { Text: '250.00', Confidence: 94.0 },
                    },
                    {
                      Type: { Text: 'PRICE', Confidence: 98.0 },
                      ValueDetection: { Text: '1,250.00', Confidence: 98.0 },
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const result = normalizer.normalize(mockOutput, mockApvConfig);

    expect(result.lineItems).toHaveLength(1);
    expect(result.lineItems[0].lineNumber).toBe(1);
    expect(result.lineItems[0].itemDescription).toBe('Bond Paper A4 80gsm');
    expect(result.lineItems[0].quantity).toBe(5);
    expect(result.lineItems[0].unitPrice).toBe(250.0);
    expect(result.lineItems[0].totalAmount).toBe(1250.0);
    expect(result.lineItems[0].confidence).toBeGreaterThanOrEqual(94.0);
  });

  it('should ignore line items when extractLineItems is disabled in config', () => {
    const pcvConfig: OcrModuleConfigResponseDto = {
      ...mockApvConfig,
      moduleCode: 'PCV',
      extractLineItems: false,
    };

    const mockOutput: AnalyzeExpenseCommandOutput = {
      $metadata: {},
      ExpenseDocuments: [
        {
          LineItemGroups: [
            {
              LineItems: [
                {
                  LineItemExpenseFields: [
                    {
                      Type: { Text: 'ITEM', Confidence: 90.0 },
                      ValueDetection: { Text: 'Coffee and snacks', Confidence: 90.0 },
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const result = normalizer.normalize(mockOutput, pcvConfig);
    expect(result.lineItems).toHaveLength(0);
  });

  it('should correctly map module-specific fields for GR, PCV, and RFP', () => {
    // GR test
    const grConfig: OcrModuleConfigResponseDto = {
      ...mockApvConfig,
      moduleCode: 'GR',
      fieldRules: [
        {
          id: '1',
          fieldKey: 'drNumber',
          label: 'DR Number',
          dataType: 'text',
          extractionEnabled: true,
          required: true,
          confidenceThreshold: 90,
          autoFill: true,
        },
        {
          id: '2',
          fieldKey: 'deliveryDate',
          label: 'Delivery Date',
          dataType: 'date',
          extractionEnabled: true,
          required: true,
          confidenceThreshold: 90,
          autoFill: true,
        },
      ],
    };

    const grOutput: AnalyzeExpenseCommandOutput = {
      $metadata: {},
      ExpenseDocuments: [
        {
          SummaryFields: [
            {
              Type: { Text: 'INVOICE_RECEIPT_ID', Confidence: 93.0 },
              ValueDetection: { Text: 'DR-99881', Confidence: 93.0 },
            },
            {
              Type: { Text: 'INVOICE_RECEIPT_DATE', Confidence: 91.0 },
              ValueDetection: { Text: '2026-09-10', Confidence: 91.0 },
            },
          ],
        },
      ],
    };

    const grResult = normalizer.normalize(grOutput, grConfig);
    expect(grResult.fieldCandidates.drNumber[0].normalizedValue).toBe('DR-99881');
    expect(grResult.fieldCandidates.deliveryDate[0].normalizedValue).toBe('2026-09-10');

    // RFP test
    const rfpConfig: OcrModuleConfigResponseDto = {
      ...mockApvConfig,
      moduleCode: 'RFP',
      fieldRules: [
        {
          id: '1',
          fieldKey: 'statementNumber',
          label: 'Statement Number',
          dataType: 'text',
          extractionEnabled: true,
          required: true,
          confidenceThreshold: 90,
          autoFill: true,
        },
        { id: '2', fieldKey: 'dueDate', label: 'Due Date', dataType: 'date', extractionEnabled: true, required: true, confidenceThreshold: 90, autoFill: true },
        {
          id: '3',
          fieldKey: 'amountDue',
          label: 'Amount Due',
          dataType: 'currency',
          extractionEnabled: true,
          required: true,
          confidenceThreshold: 90,
          autoFill: true,
        },
      ],
    };

    const rfpOutput: AnalyzeExpenseCommandOutput = {
      $metadata: {},
      ExpenseDocuments: [
        {
          SummaryFields: [
            {
              Type: { Text: 'INVOICE_RECEIPT_ID', Confidence: 95.0 },
              ValueDetection: { Text: 'SOA-2026-77', Confidence: 95.0 },
            },
            {
              Type: { Text: 'DUE_DATE', Confidence: 92.0 },
              ValueDetection: { Text: '2026-10-01', Confidence: 92.0 },
            },
            {
              Type: { Text: 'TOTAL', Confidence: 99.0 },
              ValueDetection: { Text: '75,000.00', Confidence: 99.0 },
            },
          ],
        },
      ],
    };

    const rfpResult = normalizer.normalize(rfpOutput, rfpConfig);
    expect(rfpResult.fieldCandidates.statementNumber[0].normalizedValue).toBe('SOA-2026-77');
    expect(rfpResult.fieldCandidates.dueDate[0].normalizedValue).toBe('2026-10-01');
    expect(rfpResult.fieldCandidates.amountDue[0].normalizedValue).toBe(75000.0);
  });
});
