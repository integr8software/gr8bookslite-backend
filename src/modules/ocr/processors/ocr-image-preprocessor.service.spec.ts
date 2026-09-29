import sharp from 'sharp';
import { BadRequestException } from '@nestjs/common';
import { OCR_UPLOAD_CONFIG } from '../ocr-upload.config';
import { OcrImagePreprocessorService } from './ocr-image-preprocessor.service';

describe('OcrImagePreprocessorService', () => {
  let service: OcrImagePreprocessorService;

  beforeEach(() => {
    service = new OcrImagePreprocessorService();
  });

  // Helper to create valid in-memory test images using Sharp
  const createTestImage = async (width: number, height: number, format: 'jpeg' | 'png' = 'jpeg'): Promise<Buffer> => {
    const s = sharp({
      create: {
        width,
        height,
        channels: 3,
        background: { r: 240, g: 240, b: 240 },
      },
    });

    return format === 'png' ? s.png().toBuffer() : s.jpeg().toBuffer();
  };

  const withPngDimensions = (buffer: Buffer, width: number, height: number): Buffer => {
    const resizedHeader = Buffer.from(buffer);
    resizedHeader.writeUInt32BE(width, 16);
    resizedHeader.writeUInt32BE(height, 20);
    return resizedHeader;
  };

  it('should accept and preprocess JPEG images with expected operations', async () => {
    const inputBuffer = await createTestImage(300, 200, 'jpeg');
    const result = await service.preprocess(inputBuffer, 'image/jpeg');

    expect(result.preprocessingApplied).toBe(true);
    expect(result.mimeType).toBe('image/jpeg');
    expect(result.operations).toEqual(['auto-rotate', 'grayscale', 'normalize', 'sharpen']);
    expect(result.metadata.originalWidth).toBe(300);
    expect(result.metadata.originalHeight).toBe(200);
    expect(result.metadata.processedWidth).toBe(300);
    expect(result.metadata.processedHeight).toBe(200);
    expect(result.metadata.processingDurationMs).toBeGreaterThanOrEqual(0);

    // Verify output is a valid decodable image
    const outputMeta = await sharp(result.buffer).metadata();
    expect(outputMeta.format).toBe('jpeg');
    expect(outputMeta.width).toBe(300);
    expect(outputMeta.height).toBe(200);
  });

  it('should accept and preprocess PNG images', async () => {
    const inputBuffer = await createTestImage(250, 150, 'png');
    const result = await service.preprocess(inputBuffer, 'image/png');

    expect(result.preprocessingApplied).toBe(true);
    expect(result.mimeType).toBe('image/png');
    expect(result.operations).toContain('grayscale');
    expect(result.operations).toContain('normalize');
    expect(result.operations).toContain('sharpen');

    const outputMeta = await sharp(result.buffer).metadata();
    expect(outputMeta.format).toBe('png');
    expect(outputMeta.width).toBe(250);
  });

  it('should bypass image preprocessing completely for PDF documents', async () => {
    const fakePdfBuffer = Buffer.from('%PDF-1.4 sample content');
    const result = await service.preprocess(fakePdfBuffer, 'application/pdf');

    expect(result.preprocessingApplied).toBe(false);
    expect(result.operations).toEqual([]);
    expect(result.buffer).toBe(fakePdfBuffer); // Exact reference
    expect(result.mimeType).toBe('application/pdf');
  });

  it('rejects unsupported content types at the processor boundary', async () => {
    const fakeBuffer = Buffer.from('plain text data');
    await expect(service.preprocess(fakeBuffer, 'text/plain')).rejects.toThrow(BadRequestException);
  });

  it('should strictly never mutate the original input buffer', async () => {
    const inputBuffer = await createTestImage(100, 100, 'jpeg');
    const bufferCopy = Buffer.from(inputBuffer);

    const result = await service.preprocess(inputBuffer, 'image/jpeg');

    expect(result.buffer).not.toBe(inputBuffer); // Separate processed buffer
    expect(inputBuffer.equals(bufferCopy)).toBe(true); // Original bytes intact
  });

  it('should handle very small images without errors', async () => {
    const smallBuffer = await createTestImage(5, 5, 'jpeg');
    const result = await service.preprocess(smallBuffer, 'image/jpeg');

    expect(result.preprocessingApplied).toBe(true);
    expect(result.metadata.originalWidth).toBe(5);
    expect(result.metadata.originalHeight).toBe(5);
  });

  it('accepts ordinary receipt dimensions', async () => {
    const largeBuffer = await createTestImage(1500, 1200, 'jpeg');
    const result = await service.preprocess(largeBuffer, 'image/jpeg');

    expect(result.preprocessingApplied).toBe(true);
    expect(result.metadata.originalWidth).toBe(1500);
    expect(result.metadata.originalHeight).toBe(1200);
  });

  it('rejects corrupted images instead of falling back to Textract', async () => {
    const corruptedBuffer = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x12, 0x34, 0x56]); // Invalid JPEG header
    await expect(service.preprocess(corruptedBuffer, 'image/jpeg')).rejects.toThrow(BadRequestException);
  });

  it.each([
    ['width', 10_001, 8],
    ['height', 8, 10_001],
    ['total pixel count', 8_000, 6_000],
  ])('rejects images exceeding the %s safety limit before transformation', async (_case, width, height) => {
    const smallPng = await createTestImage(8, 8, 'png');
    const oversizedHeader = withPngDimensions(smallPng, width, height);

    await expect(service.preprocess(oversizedHeader, 'image/png')).rejects.toThrow(BadRequestException);
    expect(width * height > OCR_UPLOAD_CONFIG.maxImagePixels || width > OCR_UPLOAD_CONFIG.maxImageWidth || height > OCR_UPLOAD_CONFIG.maxImageHeight).toBe(
      true,
    );
  });

  it('falls back to the unchanged safe source image if enhancement fails', async () => {
    const original = await createTestImage(80, 60, 'jpeg');
    const originalCopy = Buffer.from(original);
    const toBuffer = jest.spyOn(sharp.prototype, 'toBuffer').mockRejectedValueOnce(new Error('simulated enhancement failure'));

    try {
      const result = await service.preprocess(original, 'image/jpeg');
      expect(result.preprocessingApplied).toBe(false);
      expect(result.operations).toEqual([]);
      expect(result.buffer).toBe(original);
      expect(original.equals(originalCopy)).toBe(true);
    } finally {
      toBuffer.mockRestore();
    }
  });
});
