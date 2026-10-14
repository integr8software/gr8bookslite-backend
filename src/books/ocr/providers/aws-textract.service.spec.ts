import type { TextractClient } from '@aws-sdk/client-textract';
import { BadRequestException, InternalServerErrorException, ServiceUnavailableException } from '@nestjs/common';
import { AwsTextractService } from './aws-textract.service';

describe('AwsTextractService', () => {
  let service: AwsTextractService;
  let mockClient: Partial<TextractClient>;

  beforeEach(() => {
    service = new AwsTextractService();
    mockClient = {
      send: jest.fn(),
    };
    service.setClient(mockClient as TextractClient);
  });

  it('should call AnalyzeExpenseCommand and return result on success', async () => {
    const mockOutput = {
      DocumentMetadata: { Pages: 1 },
      ExpenseDocuments: [{ SummaryFields: [] }],
    };
    (mockClient.send as jest.Mock).mockResolvedValue(mockOutput);

    const result = await service.analyzeExpense(Buffer.from('fake pdf content'));
    expect(result).toBe(mockOutput);
    expect(mockClient.send).toHaveBeenCalledTimes(1);
  });

  it('should map UnsupportedDocumentException to BadRequestException', async () => {
    const awsError = new Error('File format unsupported');
    awsError.name = 'UnsupportedDocumentException';
    (mockClient.send as jest.Mock).mockRejectedValue(awsError);

    await expect(service.analyzeExpense(Buffer.from('corrupt'))).rejects.toThrow(BadRequestException);
  });

  it('should map BadDocumentException to BadRequestException', async () => {
    const awsError = new Error('Document cannot be read');
    awsError.name = 'BadDocumentException';
    (mockClient.send as jest.Mock).mockRejectedValue(awsError);

    await expect(service.analyzeExpense(Buffer.from('bad'))).rejects.toThrow(BadRequestException);
  });

  it('should map ProvisionedThroughputExceededException to ServiceUnavailableException', async () => {
    const awsError = new Error('Rate limit exceeded');
    awsError.name = 'ProvisionedThroughputExceededException';
    (mockClient.send as jest.Mock).mockRejectedValue(awsError);

    await expect(service.analyzeExpense(Buffer.from('busy'))).rejects.toThrow(ServiceUnavailableException);
  });

  it('should map AccessDeniedException to InternalServerErrorException', async () => {
    const awsError = new Error('IAM role lacks permissions');
    awsError.name = 'AccessDeniedException';
    (mockClient.send as jest.Mock).mockRejectedValue(awsError);

    await expect(service.analyzeExpense(Buffer.from('unauthorized'))).rejects.toThrow(InternalServerErrorException);
  });
});
