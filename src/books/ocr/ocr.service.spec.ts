import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import sharp from 'sharp';
import { OcrImagePreprocessorService } from './processors/ocr-image-preprocessor.service';
import { AppRole } from '../../common/enums/app-role.enum';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import type { PrismaService } from '../../prisma/prisma.service';
import type { OcrModuleConfigResponseDto } from '../system-administration/ocr-maintenance/dto/ocr-module-config-response.dto';
import type { OcrMaintenanceService } from '../system-administration/ocr-maintenance/ocr-maintenance.service';
import type { OcrPolicyEvaluator } from './evaluators/ocr-policy.evaluator';
import type { OcrNormalizer } from './normalizers/ocr.normalizer';
import { OcrService } from './ocr.service';
import type { AwsTextractService } from './providers/aws-textract.service';
import type { UploadedOcrDocumentFile } from './types/uploaded-ocr-document-file.type';
import type { OcrResultValidator } from './validators/ocr-result.validator';

describe('OcrService', () => {
  let service: OcrService;
  let mockPrisma: Partial<PrismaService>;
  let mockOcrMaintenance: Partial<OcrMaintenanceService>;
  let mockTextractService: Partial<AwsTextractService>;
  let mockNormalizer: Partial<OcrNormalizer>;
  let mockPolicyEvaluator: Partial<OcrPolicyEvaluator>;
  let mockPreprocessor: Partial<OcrImagePreprocessorService>;
  let mockValidator: Partial<OcrResultValidator>;

  const authUser = {
    id: 1,
    companyId: 10,
    role: AppRole.ADMIN,
    membershipStatus: 'ACTIVE',
    membershipRole: 'ADMIN',
    permissions: [],
  } as unknown as AuthUser;

  const validFile: UploadedOcrDocumentFile = {
    originalname: 'test_invoice.pdf',
    mimetype: 'application/pdf',
    size: 250000,
    buffer: Buffer.from('%PDF-1.4 test stream'),
  };

  const activeApvConfig: OcrModuleConfigResponseDto = {
    id: 'cfg-apv-1',
    companyId: 10,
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
    fieldRules: [],
  };

  beforeEach(() => {
    mockPrisma = {
      membership: {
        findUnique: jest.fn().mockResolvedValue({ status: 'ACTIVE' }),
      } as unknown as PrismaService['membership'],
    };

    mockOcrMaintenance = {
      findConfigByModuleCode: jest.fn().mockResolvedValue(activeApvConfig),
    };

    mockTextractService = {
      analyzeExpense: jest.fn().mockResolvedValue({ ExpenseDocuments: [] }),
    };

    mockNormalizer = {
      normalize: jest.fn().mockReturnValue({ fieldCandidates: {}, lineItems: [], pageCount: 1 }),
    };

    mockPolicyEvaluator = {
      evaluate: jest.fn().mockReturnValue({
        success: true,
        moduleCode: 'APV',
        companyId: 10,
        overallConfidence: 95,
        reviewRequired: true,
        reviewPolicy: 'Always Require Review',
        status: 'SUCCESS',
        fields: {},
        lineItems: [],
        warnings: [],
      }),
    };

    mockPreprocessor = {
      preprocess: jest.fn().mockImplementation((buffer: Buffer, mime: string) =>
        Promise.resolve({
          buffer,
          mimeType: mime,
          preprocessingApplied: mime.startsWith('image/'),
          operations: mime.startsWith('image/') ? ['auto-rotate', 'grayscale', 'normalize', 'sharpen'] : [],
          metadata: { originalSizeBytes: buffer.length, processedSizeBytes: buffer.length, processingDurationMs: 5 },
        }),
      ),
    };

    mockValidator = {
      validate: jest.fn().mockReturnValue([]),
    };

    service = new OcrService(
      mockPrisma as PrismaService,
      mockOcrMaintenance as OcrMaintenanceService,
      mockTextractService as AwsTextractService,
      mockNormalizer as OcrNormalizer,
      mockPolicyEvaluator as OcrPolicyEvaluator,
      mockPreprocessor as OcrImagePreprocessorService,
      mockValidator as OcrResultValidator,
    );
  });

  it('should throw BadRequestException when file is missing or buffer is empty', async () => {
    await expect(service.extractDocument(authUser, undefined, { moduleCode: 'APV' })).rejects.toThrow(BadRequestException);

    const emptyFile: UploadedOcrDocumentFile = {
      originalname: 'empty.pdf',
      mimetype: 'application/pdf',
      size: 0,
      buffer: Buffer.alloc(0),
    };

    await expect(service.extractDocument(authUser, emptyFile, { moduleCode: 'APV' })).rejects.toThrow(BadRequestException);
  });

  it('should throw BadRequestException when file exceeds 10MB', async () => {
    const hugeFile: UploadedOcrDocumentFile = {
      originalname: 'huge.pdf',
      mimetype: 'application/pdf',
      size: 11 * 1024 * 1024,
      buffer: Buffer.alloc(11 * 1024 * 1024),
    };

    await expect(service.extractDocument(authUser, hugeFile, { moduleCode: 'APV' })).rejects.toThrow('exceeds the maximum allowed size of 10MB');
  });

  it('should throw BadRequestException for unsupported file types', async () => {
    const invalidFile: UploadedOcrDocumentFile = {
      originalname: 'archive.zip',
      mimetype: 'application/zip',
      size: 500,
      buffer: Buffer.from('fake zip'),
    };

    await expect(service.extractDocument(authUser, invalidFile, { moduleCode: 'APV' })).rejects.toThrow('Only PDF, JPEG, and PNG files are supported');
  });

  it.each([
    ['JPEG', 'image/jpeg'],
    ['PNG', 'image/png'],
    ['PDF', 'application/pdf'],
  ])('accepts valid %s content when declared MIME matches', async (_label, expectedMime) => {
    let buffer: Buffer;
    if (expectedMime === 'application/pdf') {
      buffer = Buffer.from('%PDF-1.7\nvalid test PDF bytes');
    } else {
      const image = sharp({ create: { width: 32, height: 24, channels: 3, background: '#fff' } });
      buffer = await (expectedMime === 'image/png' ? image.png() : image.jpeg()).toBuffer();
    }
    const declaredMime = expectedMime;
    const file: UploadedOcrDocumentFile = {
      originalname: 'invoice.bin',
      mimetype: declaredMime,
      size: buffer.length,
      buffer,
    };

    await expect(service.extractDocument(authUser, file, { moduleCode: 'APV' })).resolves.toBeDefined();
    expect(mockTextractService.analyzeExpense).toHaveBeenCalledWith(expect.any(Buffer));
  });

  it.each([
    ['fake JPEG MIME with random bytes', 'image/jpeg', Buffer.from('random executable-like content')],
    ['unsupported content', 'image/jpeg', Buffer.from('not an image')],
  ])('rejects %s before Textract', async (_label, mimetype, buffer) => {
    const file: UploadedOcrDocumentFile = {
      originalname: 'invoice.jpg',
      mimetype,
      size: buffer.length,
      buffer,
    };

    await expect(service.extractDocument(authUser, file, { moduleCode: 'APV' })).rejects.toThrow(BadRequestException);
    expect(mockTextractService.analyzeExpense).not.toHaveBeenCalled();
  });

  it('rejects PNG content declared as PDF before Textract', async () => {
    const buffer = await sharp({ create: { width: 12, height: 12, channels: 3, background: '#fff' } })
      .png()
      .toBuffer();
    const file: UploadedOcrDocumentFile = { originalname: 'invoice.pdf', mimetype: 'application/pdf', size: buffer.length, buffer };
    await expect(service.extractDocument(authUser, file, { moduleCode: 'APV' })).rejects.toThrow(BadRequestException);
    expect(mockTextractService.analyzeExpense).not.toHaveBeenCalled();
  });

  it('rejects an unsafe image before Textract', async () => {
    const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#fff' } })
      .png()
      .toBuffer();
    const unsafePng = Buffer.from(png);
    unsafePng.writeUInt32BE(10_001, 16);
    unsafePng.writeUInt32BE(8, 20);
    const actualPreprocessor = new OcrImagePreprocessorService();
    service = new OcrService(
      mockPrisma as PrismaService,
      mockOcrMaintenance as OcrMaintenanceService,
      mockTextractService as AwsTextractService,
      mockNormalizer as OcrNormalizer,
      mockPolicyEvaluator as OcrPolicyEvaluator,
      actualPreprocessor,
      mockValidator as OcrResultValidator,
    );

    await expect(
      service.extractDocument(
        authUser,
        {
          originalname: 'oversized.png',
          mimetype: 'image/png',
          size: unsafePng.length,
          buffer: unsafePng,
        },
        { moduleCode: 'APV' },
      ),
    ).rejects.toThrow(BadRequestException);
    expect(mockTextractService.analyzeExpense).not.toHaveBeenCalled();
  });

  it('does not send a recognized but corrupted JPEG to Textract', async () => {
    const actualPreprocessor = new OcrImagePreprocessorService();
    service = new OcrService(
      mockPrisma as PrismaService,
      mockOcrMaintenance as OcrMaintenanceService,
      mockTextractService as AwsTextractService,
      mockNormalizer as OcrNormalizer,
      mockPolicyEvaluator as OcrPolicyEvaluator,
      actualPreprocessor,
      mockValidator as OcrResultValidator,
    );
    const buffer = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x12, 0x34, 0x56]);

    await expect(
      service.extractDocument(
        authUser,
        {
          originalname: 'damaged.jpg',
          mimetype: 'image/jpeg',
          size: buffer.length,
          buffer,
        },
        { moduleCode: 'APV' },
      ),
    ).rejects.toThrow(BadRequestException);
    expect(mockTextractService.analyzeExpense).not.toHaveBeenCalled();
  });

  it('should throw BadRequestException if module OCR is disabled or inactive', async () => {
    (mockOcrMaintenance.findConfigByModuleCode as jest.Mock).mockResolvedValueOnce({
      ...activeApvConfig,
      ocrEnabled: false,
    });

    await expect(service.extractDocument(authUser, validFile, { moduleCode: 'APV' })).rejects.toThrow('OCR extraction is currently disabled');
  });

  it('does not normalize or evaluate OCR data when persisted module configuration validation fails', async () => {
    (mockOcrMaintenance.findConfigByModuleCode as jest.Mock).mockRejectedValueOnce(new Error('Stored OCR configuration is invalid. Contact an administrator.'));

    await expect(service.extractDocument(authUser, validFile, { moduleCode: 'APV' })).rejects.toThrow('Stored OCR configuration is invalid');
    expect(mockTextractService.analyzeExpense).not.toHaveBeenCalled();
    expect(mockNormalizer.normalize).not.toHaveBeenCalled();
    expect(mockPolicyEvaluator.evaluate).not.toHaveBeenCalled();
  });

  it('should execute end-to-end extraction when file and configuration are valid', async () => {
    const result = await service.extractDocument(authUser, validFile, { moduleCode: 'APV' });

    expect(result.success).toBe(true);
    expect(result.moduleCode).toBe('APV');
    expect(mockOcrMaintenance.findConfigByModuleCode).toHaveBeenCalledWith(10, 'APV');
    expect(mockTextractService.analyzeExpense).toHaveBeenCalledWith(validFile.buffer);
    expect(mockNormalizer.normalize).toHaveBeenCalledTimes(1);
    expect(mockPolicyEvaluator.evaluate).toHaveBeenCalledTimes(1);
  });

  it('should resolve tenant context exclusively from user active company and reject if active company is missing', async () => {
    const userWithoutCompany = {
      ...authUser,
      companyId: null,
    } as unknown as AuthUser;

    await expect(service.extractDocument(userWithoutCompany, validFile, { moduleCode: 'APV' })).rejects.toThrow('Select an active company first.');

    expect(mockOcrMaintenance.findConfigByModuleCode).not.toHaveBeenCalled();
  });

  it('should ignore any external company scoping and always use authenticated active company', async () => {
    const customUser = {
      ...authUser,
      companyId: 99,
    } as unknown as AuthUser;

    await service.extractDocument(customUser, validFile, { moduleCode: 'APV' });

    // Verifies companyId 99 from active user was used, never anything from external input
    expect(mockOcrMaintenance.findConfigByModuleCode).toHaveBeenCalledWith(99, 'APV');
  });

  it('should preprocess JPEG/PNG image files before calling Textract', async () => {
    const processedBuffer = Buffer.from('processed-bytes');
    (mockPreprocessor.preprocess as jest.Mock).mockResolvedValueOnce({
      buffer: processedBuffer,
      mimeType: 'image/jpeg',
      preprocessingApplied: true,
      operations: ['auto-rotate', 'grayscale', 'normalize', 'sharpen'],
      metadata: { originalSizeBytes: 500, processedSizeBytes: 450, processingDurationMs: 12 },
    });

    const imageBuffer = await sharp({ create: { width: 24, height: 16, channels: 3, background: '#fff' } })
      .jpeg()
      .toBuffer();
    const imageFile: UploadedOcrDocumentFile = {
      originalname: 'receipt.jpg',
      mimetype: 'image/jpeg',
      size: imageBuffer.length,
      buffer: imageBuffer,
    };

    await service.extractDocument(authUser, imageFile, { moduleCode: 'APV' });

    expect(mockPreprocessor.preprocess).toHaveBeenCalledWith(imageFile.buffer, 'image/jpeg');
    expect(mockTextractService.analyzeExpense).toHaveBeenCalledWith(processedBuffer);
    expect(mockPolicyEvaluator.evaluate).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({
        preprocessingApplied: true,
        preprocessingOperations: ['auto-rotate', 'grayscale', 'normalize', 'sharpen'],
      }),
      expect.anything(),
    );
  });

  it('should bypass image preprocessing for PDF documents and pass original buffer to Textract', async () => {
    await service.extractDocument(authUser, validFile, { moduleCode: 'APV' });

    expect(mockPreprocessor.preprocess).toHaveBeenCalledWith(validFile.buffer, 'application/pdf');
    expect(mockTextractService.analyzeExpense).toHaveBeenCalledWith(validFile.buffer);
    expect(mockPolicyEvaluator.evaluate).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({
        preprocessingApplied: false,
        preprocessingOperations: [],
      }),
      expect.anything(),
    );
  });

  it('should propagate validation warnings from OcrResultValidator to OcrPolicyEvaluator', async () => {
    (mockValidator.validate as jest.Mock).mockReturnValueOnce(['Amount consistency discrepancy: Subtotal + Tax != Total']);

    await service.extractDocument(authUser, validFile, { moduleCode: 'APV' });

    expect(mockValidator.validate).toHaveBeenCalledTimes(1);
    expect(mockPolicyEvaluator.evaluate).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.anything(), [
      'Amount consistency discrepancy: Subtotal + Tax != Total',
    ]);
  });
});
