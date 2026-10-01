import { InternalServerErrorException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { OcrFieldRuleDto } from './dto/save-ocr-module-config.dto';

const INVALID_OCR_CONFIGURATION_MESSAGE = 'Stored OCR configuration is invalid. Contact an administrator.';

/**
 * Validates persisted Prisma JSON before it enters OCR policy or normalization.
 * JSON strings are retained for compatibility with legacy rows, but are parsed
 * and subjected to the same strict validation as native Prisma JSON values.
 */
export function parseOcrFieldRules(value: unknown): OcrFieldRuleDto[] {
  let parsedValue = value;

  if (typeof parsedValue === 'string') {
    try {
      parsedValue = JSON.parse(parsedValue);
    } catch {
      throw new InternalServerErrorException(INVALID_OCR_CONFIGURATION_MESSAGE);
    }
  }

  if (!Array.isArray(parsedValue)) {
    throw new InternalServerErrorException(INVALID_OCR_CONFIGURATION_MESSAGE);
  }

  const rules: OcrFieldRuleDto[] = [];
  for (const candidate of parsedValue) {
    if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) {
      throw new InternalServerErrorException(INVALID_OCR_CONFIGURATION_MESSAGE);
    }

    const rule = plainToInstance(OcrFieldRuleDto, candidate);
    const errors = validateSync(rule, {
      whitelist: true,
      forbidNonWhitelisted: true,
      forbidUnknownValues: true,
    });

    if (errors.length > 0) {
      throw new InternalServerErrorException(INVALID_OCR_CONFIGURATION_MESSAGE);
    }

    rules.push(rule);
  }

  return rules;
}
