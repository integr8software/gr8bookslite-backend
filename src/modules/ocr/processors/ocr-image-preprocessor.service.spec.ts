import sharp from 'sharp';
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

  it('should bypass preprocessing for other unsupported MIME types', async () => {
    const fakeBuffer = Buffer.from('plain text data');
    const result = await service.preprocess(fakeBuffer, 'text/plain');

    expect(result.preprocessingApplied).toBe(false);
    expect(result.operations).toHaveLength(0);
    expect(result.buffer).toBe(fakeBuffer);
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

  it('should handle large dimension images without errors', async () => {
    const largeBuffer = await createTestImage(1500, 1200, 'jpeg');
    const result = await service.preprocess(largeBuffer, 'image/jpeg');

    expect(result.preprocessingApplied).toBe(true);
    expect(result.metadata.originalWidth).toBe(1500);
    expect(result.metadata.originalHeight).toBe(1200);
  });

  it('should gracefully fall back to original buffer when image data is corrupted', async () => {
    const corruptedBuffer = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x12, 0x34, 0x56]); // Invalid JPEG header
    const result = await service.preprocess(corruptedBuffer, 'image/jpeg');

    expect(result.preprocessingApplied).toBe(false);
    expect(result.operations).toEqual([]);
    expect(result.buffer).toEqual(corruptedBuffer);
  });
});
