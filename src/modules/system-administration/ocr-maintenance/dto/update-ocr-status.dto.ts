import { IsIn } from 'class-validator';
import { OcrSupportedStatuses } from './save-ocr-module-config.dto';

export class UpdateOcrStatusDto {
  @IsIn(OcrSupportedStatuses, { message: 'Status must be Active or Inactive' })
  status!: 'Active' | 'Inactive';
}
