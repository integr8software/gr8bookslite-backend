export const OCR_UPLOAD_CONFIG = {
  maxFileSizeBytes: 10 * 1024 * 1024,
  allowedContentTypes: new Set<string>(['application/pdf', 'image/jpeg', 'image/png']),
  maxImageWidth: 10_000,
  maxImageHeight: 10_000,
  maxImagePixels: 40_000_000,
} as const;

export function isAllowedDeclaredOcrMimeType(mimeType: string): boolean {
  const normalizedMime = mimeType.toLowerCase();
  return OCR_UPLOAD_CONFIG.allowedContentTypes.has(normalizedMime) || normalizedMime === 'image/jpg';
}

export function declaredOcrMimeMatchesContent(declaredMimeType: string, detectedMimeType: string): boolean {
  const normalizedDeclared = declaredMimeType.toLowerCase();
  return normalizedDeclared === detectedMimeType || (normalizedDeclared === 'image/jpg' && detectedMimeType === 'image/jpeg');
}
