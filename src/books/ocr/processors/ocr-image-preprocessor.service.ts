import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import sharp from 'sharp';
import { OCR_UPLOAD_CONFIG } from '../ocr-upload.config';

export interface PreprocessImageMetadata {
  originalWidth?: number;
  originalHeight?: number;
  processedWidth?: number;
  processedHeight?: number;
  originalSizeBytes: number;
  processedSizeBytes: number;
  processingDurationMs: number;
}

export interface PreprocessImageResult {
  buffer: Buffer;
  mimeType: string;
  preprocessingApplied: boolean;
  operations: string[];
  metadata: PreprocessImageMetadata;
}

export const SUPPORTED_PREPROCESSING_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png']);

@Injectable()
export class OcrImagePreprocessorService {
  private readonly logger = new Logger(OcrImagePreprocessorService.name);

  /**
   * Preprocesses an uploaded document buffer in-memory before sending to AWS Textract.
   *
   * STRICT SAFETY GUARANTEES:
   * 1. Never mutates the original uploaded buffer.
   * 2. PDFs bypass image preprocessing completely.
   * 3. PDFs bypass preprocessing; only previously content-validated JPEG/PNG images are processed.
   * 4. Invalid/unsafe images are rejected; safe images may fall back if enhancement fails.
   */
  async preprocess(inputBuffer: Buffer, mimeType: string): Promise<PreprocessImageResult> {
    const startTime = Date.now();
    const normalizedMime = mimeType.toLowerCase();
    const originalSizeBytes = inputBuffer.length;

    // PDF has already passed content validation and intentionally bypasses image preprocessing.
    if (normalizedMime === 'application/pdf') {
      this.logger.debug('OCR PDF preprocessing bypassed.');
      return {
        buffer: inputBuffer,
        mimeType: normalizedMime,
        preprocessingApplied: false,
        operations: [],
        metadata: {
          originalSizeBytes,
          processedSizeBytes: originalSizeBytes,
          processingDurationMs: Date.now() - startTime,
        },
      };
    }

    // 1. Only image types that the upload validator recognizes reach this processor.
    if (!SUPPORTED_PREPROCESSING_MIME_TYPES.has(normalizedMime)) {
      throw new BadRequestException('The uploaded document content is not a supported OCR image.');
    }

    let metadata: sharp.Metadata;
    try {
      // Parse strictly and enforce the decompression bound inside libvips.
      const inspectedImage = sharp(inputBuffer, {
        failOn: 'error',
        limitInputPixels: OCR_UPLOAD_CONFIG.maxImagePixels,
      });
      metadata = await inspectedImage.metadata();

      if (!metadata.width || !metadata.height) {
        throw new Error('Image dimensions are missing.');
      }
      if (
        metadata.width > OCR_UPLOAD_CONFIG.maxImageWidth ||
        metadata.height > OCR_UPLOAD_CONFIG.maxImageHeight ||
        metadata.width * metadata.height > OCR_UPLOAD_CONFIG.maxImagePixels
      ) {
        throw new BadRequestException('The uploaded image dimensions exceed the safe OCR processing limits.');
      }

      // Force a full decode before any optional enhancement, so corruption cannot take the fallback path.
      await inspectedImage.stats();
    } catch (error: unknown) {
      if (error instanceof BadRequestException) throw error;
      const errorCode = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : 'invalid-image';
      this.logger.warn(JSON.stringify({ event: 'ocr.image_validation_rejected', errorCode }));
      throw new BadRequestException('The uploaded image is invalid or cannot be processed safely.');
    }

    // Enhancement errors are safe to recover from because the source image was fully decoded above.
    try {
      const imageInstance = sharp(inputBuffer, {
        failOn: 'error',
        limitInputPixels: OCR_UPLOAD_CONFIG.maxImagePixels,
      });
      const operations: string[] = [];

      // 3. Chain conservative preprocessing operations
      // a. Auto-rotate based on EXIF orientation tag
      imageInstance.rotate();
      operations.push('auto-rotate');

      // b. Convert to grayscale to remove colored thermal backgrounds and hue artifacts
      imageInstance.grayscale();
      operations.push('grayscale');

      // c. Dynamic range normalization / contrast stretching
      imageInstance.normalize();
      operations.push('normalize');

      // d. Mild unsharp mask to clarify faint thermal receipts without grain exaggeration
      imageInstance.sharpen({
        sigma: 1.0,
        m1: 0.5,
        m2: 2.0,
      });
      operations.push('sharpen');

      // 4. Preserve format or emit high-quality JPEG
      let outputMime = normalizedMime;
      if (normalizedMime === 'image/png') {
        imageInstance.png({ compressionLevel: 6 });
      } else {
        imageInstance.jpeg({ quality: 90 });
        outputMime = 'image/jpeg';
      }

      // 5. Execute processing to buffer
      const processedBuffer = await imageInstance.toBuffer();
      const processedMetadata = await sharp(processedBuffer).metadata();
      const processingDurationMs = Date.now() - startTime;

      this.logger.log(
        `Image preprocessing completed: ${originalSizeBytes}B -> ${processedBuffer.length}B, ` +
          `dim=${metadata.width}x${metadata.height} -> ${processedMetadata.width}x${processedMetadata.height}, ` +
          `operations=[${operations.join(', ')}], duration=${processingDurationMs}ms`,
      );

      return {
        buffer: processedBuffer,
        mimeType: outputMime,
        preprocessingApplied: true,
        operations,
        metadata: {
          originalWidth: metadata.width,
          originalHeight: metadata.height,
          processedWidth: processedMetadata.width,
          processedHeight: processedMetadata.height,
          originalSizeBytes,
          processedSizeBytes: processedBuffer.length,
          processingDurationMs,
        },
      };
    } catch (error: unknown) {
      const errorName = error instanceof Error ? error.name : 'UnknownError';
      const errorCode = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : 'enhancement-failed';
      this.logger.warn(JSON.stringify({ event: 'ocr.image_enhancement_fallback', errorName, errorCode }));

      return {
        buffer: inputBuffer,
        mimeType: normalizedMime,
        preprocessingApplied: false,
        operations: [],
        metadata: {
          originalSizeBytes,
          processedSizeBytes: originalSizeBytes,
          processingDurationMs: Date.now() - startTime,
        },
      };
    }
  }
}
