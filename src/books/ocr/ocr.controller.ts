import { Body, Controller, HttpCode, HttpStatus, Post, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiExtraModels, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { ExtractOcrRequestDto, ExtractOcrUploadDto } from './dto/extract-ocr-request.dto';
import { AlternateCandidateDto, ExtractedFieldDto, ExtractedLineItemDto, OcrExtractionMetadataDto, OcrExtractionResultDto } from './dto/ocr-result.dto';
import { MAX_OCR_FILE_SIZE_BYTES, OcrService } from './ocr.service';
import type { UploadedOcrDocumentFile } from './types/uploaded-ocr-document-file.type';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('OCR')
@ApiExtraModels(OcrExtractionResultDto, ExtractedFieldDto, AlternateCandidateDto, ExtractedLineItemDto, OcrExtractionMetadataDto)
@Controller({
  path: 'ocr',
  version: '1',
})
export class OcrController {
  constructor(private readonly ocrService: OcrService) {}

  @Post('extract')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Extract and normalize document data using AWS Textract and evaluate against company OCR policies',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: ExtractOcrUploadDto })
  @ApiOkResponse({ type: OcrExtractionResultDto })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: MAX_OCR_FILE_SIZE_BYTES,
      },
    }),
  )
  extract(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file: UploadedOcrDocumentFile | undefined,
    @Body() dto: ExtractOcrRequestDto,
  ): Promise<OcrExtractionResultDto> {
    return this.ocrService.extractDocument(user, file, dto);
  }
}
