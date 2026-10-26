export const OCR_EXTRACTION_STATUS = {
  SUCCESS: 'SUCCESS',
  WARNING: 'WARNING',
  FAILED: 'FAILED',
} as const;

export type OcrExtractionStatus = (typeof OCR_EXTRACTION_STATUS)[keyof typeof OCR_EXTRACTION_STATUS];
