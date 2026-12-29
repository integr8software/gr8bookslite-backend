import {
  AnalyzeDocumentCommand,
  AnalyzeExpenseCommand,
  type AnalyzeDocumentCommandOutput,
  type AnalyzeExpenseCommandOutput,
  TextractClient,
} from '@aws-sdk/client-textract';
import { BadRequestException, Injectable, InternalServerErrorException, Logger, ServiceUnavailableException } from '@nestjs/common';

@Injectable()
export class AwsTextractService {
  private readonly logger = new Logger(AwsTextractService.name);
  private client: TextractClient;

  constructor() {
    const region = process.env.AWS_REGION || 'ap-southeast-1';
    this.client = new TextractClient({ region });
  }

  /**
   * Allows overriding the internal TextractClient (e.g. for unit tests)
   */
  setClient(client: TextractClient): void {
    this.client = client;
  }

  /**
   * Calls AWS Textract AnalyzeExpenseCommand synchronously using in-memory document buffer bytes.
   */
  async analyzeExpense(documentBuffer: Buffer): Promise<AnalyzeExpenseCommandOutput> {
    const command = new AnalyzeExpenseCommand({
      Document: {
        Bytes: documentBuffer,
      },
    });

    try {
      return await this.client.send(command);
    } catch (error: unknown) {
      this.handleTextractError(error);
      throw error;
    }
  }

  async analyzeTables(documentBuffer: Buffer): Promise<AnalyzeDocumentCommandOutput> {
    const command = new AnalyzeDocumentCommand({
      Document: { Bytes: documentBuffer },
      FeatureTypes: ['TABLES'],
    });
    try {
      return await this.client.send(command);
    } catch (error: unknown) {
      this.handleTextractError(error);
      throw error;
    }
  }

  private handleTextractError(error: unknown): void {
    const err = error as { name?: string; message?: string };
    const errName = err?.name ?? 'UnknownError';
    const errMsg = err?.message ?? 'Unknown error occurred while contacting AWS Textract.';

    this.logger.error(`AWS Textract error [${errName}]: ${errMsg}`);

    switch (errName) {
      case 'UnsupportedDocumentException':
        throw new BadRequestException('The uploaded document format is not supported by AWS Textract.');
      case 'BadDocumentException':
        throw new BadRequestException('The document is corrupted, password-protected, or unreadable.');
      case 'InvalidParameterException':
        throw new BadRequestException(`Invalid parameter provided to AWS Textract: ${errMsg}`);
      case 'DocumentTooLargeException':
        throw new BadRequestException('The document exceeds the maximum size allowed by AWS Textract.');
      case 'ProvisionedThroughputExceededException':
      case 'ThrottlingException':
        throw new ServiceUnavailableException('OCR service throughput limit reached. Please try again in a few moments.');
      case 'AccessDeniedException':
      case 'UnauthorizedException':
        throw new InternalServerErrorException('AWS Textract access denied. Please check AWS IAM credentials and permissions.');
      default:
        // Let unexpected errors pass through to standard 500 handler with sanitized message
        throw new InternalServerErrorException(`AWS Textract processing failed: ${errMsg}`);
    }
  }
}
