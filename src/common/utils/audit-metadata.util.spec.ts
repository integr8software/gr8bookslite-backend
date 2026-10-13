import { stringifyAuditMetadataValue } from './audit-metadata.util';

describe('stringifyAuditMetadataValue', () => {
  it('returns an empty string when value is null or undefined', () => {
    expect(stringifyAuditMetadataValue(null)).toBe('');
    expect(stringifyAuditMetadataValue(undefined)).toBe('');
  });

  it('converts primitive values to their string representations', () => {
    expect(stringifyAuditMetadataValue('test')).toBe('test');
    expect(stringifyAuditMetadataValue('')).toBe('');
    expect(stringifyAuditMetadataValue(42)).toBe('42');
    expect(stringifyAuditMetadataValue(0)).toBe('0');
    expect(stringifyAuditMetadataValue(-12.5)).toBe('-12.5');
    expect(stringifyAuditMetadataValue(true)).toBe('true');
    expect(stringifyAuditMetadataValue(false)).toBe('false');
    expect(stringifyAuditMetadataValue(1234567890123456789n)).toBe('1234567890123456789');
  });

  it('serializes plain objects and arrays to JSON strings', () => {
    expect(stringifyAuditMetadataValue({ status: 'ACTIVE', count: 5 })).toBe('{"status":"ACTIVE","count":5}');
    expect(stringifyAuditMetadataValue(['a', 'b', 3])).toBe('["a","b",3]');
    expect(stringifyAuditMetadataValue({ nested: { id: 10 } })).toBe('{"nested":{"id":10}}');
  });

  it('returns an empty string when JSON.stringify returns undefined for non-serializable values', () => {
    expect(stringifyAuditMetadataValue(() => {})).toBe('');
    expect(stringifyAuditMetadataValue(Symbol('audit'))).toBe('');
  });
});
