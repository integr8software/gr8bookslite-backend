import { Injectable, Logger } from '@nestjs/common';
import sharp from 'sharp';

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
   * 3. Unsupported MIME types bypass preprocessing.
   * 4. Corrupted or unprocessable images gracefully fall back to original buffer without throwing.
   */
  async preprocess(inputBuffer: Buffer, mimeType: string): Promise<PreprocessImageResult> {
    const startTime = Date.now();
    const normalizedMime = mimeType.toLowerCase();
    const originalSizeBytes = inputBuffer.length;

    // 1. Check if MIME type is eligible for image preprocessing (PDFs and others bypass)
    if (!SUPPORTED_PREPROCESSING_MIME_TYPES.has(normalizedMime)) {
      this.logger.debug(`Bypassing image preprocessing for non-image MIME type '${mimeType}'.`);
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

    try {
      // 2. Inspect metadata (dimensions, format, orientation)
      // Note: Sharp does not mutate the inputBuffer.
      const imageInstance = sharp(inputBuffer, { failOn: 'none' });
      const metadata = await imageInstance.metadata();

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
      const errMsg = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Image preprocessing failed (${errMsg}). Falling back safely to original buffer.`);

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
