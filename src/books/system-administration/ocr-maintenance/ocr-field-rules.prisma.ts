import type { Prisma } from '#gr8neo/prisma/books';
import type { OcrFieldRuleDto } from './dto/save-ocr-module-config.dto';

/** Converts the validated OCR rule DTO into Prisma's JSON input shape. */
export function toPrismaOcrFieldRules(rules: readonly OcrFieldRuleDto[]): Prisma.InputJsonValue {
  return rules.map((rule): Prisma.InputJsonObject => {
    const { alwaysReview, ...requiredProperties } = rule;
    return alwaysReview === undefined ? requiredProperties : { ...requiredProperties, alwaysReview };
  });
}
