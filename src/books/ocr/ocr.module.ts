import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../common/access/access-control.module';
import { PrismaModule } from '../../prisma/prisma.module';
import { AuthModule } from '../../core/auth/auth.module';
import { OcrMaintenanceModule } from '../system-administration/ocr-maintenance/ocr-maintenance.module';
import { OcrPolicyEvaluator } from './evaluators/ocr-policy.evaluator';
import { OcrNormalizer } from './normalizers/ocr.normalizer';
import { OcrController } from './ocr.controller';
import { OcrService } from './ocr.service';
import { OcrImagePreprocessorService } from './processors/ocr-image-preprocessor.service';
import { AwsTextractService } from './providers/aws-textract.service';
import { OcrResultValidator } from './validators/ocr-result.validator';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, OcrMaintenanceModule],
  controllers: [OcrController],
  providers: [OcrService, AwsTextractService, OcrNormalizer, OcrPolicyEvaluator, OcrImagePreprocessorService, OcrResultValidator],
  exports: [OcrService, AwsTextractService, OcrNormalizer, OcrPolicyEvaluator, OcrImagePreprocessorService, OcrResultValidator],
})
export class OcrModule {}
