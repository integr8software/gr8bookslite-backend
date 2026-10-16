import { createHash } from 'node:crypto';
import { Prisma } from '#gr8neo/prisma/books';

type Node = [string, ...Prisma.InputJsonValue[]];

/** Tagged structure avoids collisions with user keys and preserves Prisma result types. */
export function encodeFinancialReplay(value: unknown, canonicalKeys = false): Node {
  if (value === undefined) return ['undefined'];
  if (value === null) return ['null'];
  if (typeof value === 'bigint') return ['bigint', value.toString()];
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) throw new Error('Invalid financial response date.');
    return ['date', value.toISOString()];
  }
  if (Prisma.Decimal.isDecimal(value)) {
    if (!value.isFinite()) throw new Error('Invalid financial decimal.');
    return ['decimal', value.toString()];
  }
  if (Array.isArray(value)) return ['array', value.map((item) => encodeFinancialReplay(item, canonicalKeys))];
  if (typeof value === 'object') {
    const prototype = Object.getPrototypeOf(value) as object | null;
    if (prototype !== Object.prototype && prototype !== null) {
      // Validated DTO class instances are plain own-property records; do not invoke toJSON.
      if (!prototype.constructor.name.endsWith('Dto')) throw new Error('Unsupported financial replay value.');
    }
    return [
      'object',
      (canonicalKeys ? Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)) : Object.entries(value)).map(([key, item]) => [
        key,
        encodeFinancialReplay(item, canonicalKeys),
      ]),
    ];
  }
  if (typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) return ['value', value];
  throw new Error('Unsupported financial replay value.');
}

export function decodeFinancialReplay(value: Prisma.JsonValue): unknown {
  if (!Array.isArray(value) || typeof value[0] !== 'string') throw new Error('Invalid financial replay envelope.');
  const [kind, data] = value;
  switch (kind) {
    case 'undefined':
      return undefined;
    case 'null':
      return null;
    case 'bigint':
      if (typeof data === 'string' && /^-?\d+$/.test(data)) return BigInt(data);
      break;
    case 'decimal':
      if (typeof data === 'string') return new Prisma.Decimal(data);
      break;
    case 'date':
      if (typeof data === 'string' && Number.isFinite(new Date(data).getTime())) return new Date(data);
      break;
    case 'value':
      if (typeof data === 'string' || typeof data === 'boolean' || (typeof data === 'number' && Number.isFinite(data))) return data;
      break;
    case 'array':
      if (Array.isArray(data)) return data.map(decodeFinancialReplay);
      break;
    case 'object':
      if (Array.isArray(data))
        return Object.fromEntries(
          data.map((pair) => {
            if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string') throw new Error('Invalid replay object entry.');
            return [pair[0], decodeFinancialReplay(pair[1])];
          }),
        );
      break;
  }
  throw new Error('Invalid financial replay envelope.');
}

export function financialRequestFingerprint(payload: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(encodeFinancialReplay(payload, true)))
    .digest('hex');
}
