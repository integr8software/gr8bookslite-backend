import { PartyClassification } from '#gr8neo/prisma/books';
import { resolvePartyImportAtc } from './party-import-atc.util';

const option = (officialAtcCode: string, natureOfIncome: string, taxCode = officialAtcCode, taxAlias: string | null = null) => ({
  officialAtcCode,
  natureOfIncome,
  taxCode,
  taxAlias,
  atc: officialAtcCode,
  taxDescription: natureOfIncome,
});
const catalog = [
  option('WC 100', 'Rental Fees'),
  option('WC 100', 'Rentals: real and personal properties', 'W5', 'Rental'),
  option('WC 101', 'Rental fees paid for specific equipment and facilities'),
  option('WI 100', 'Rental Fees'),
  option('WC 158', 'Purchase of local goods', 'W1'),
  option('WC 159', 'Other income payments to suppliers of local goods and materials'),
  option('WI 158', 'Purchase of local goods'),
  option('WC 010', 'Professional services'),
  option('WC 011', 'Professional services'),
];

describe('party import ATC matching', () => {
  it.each(['wc100', 'WC-100', 'WC 100 Rental fees', 'Rental', 'rent fee', 'W5'])('matches %s to WC 100', (value) => {
    expect(resolvePartyImportAtc(value, PartyClassification.NON_INDIVIDUAL, catalog)).toBe('WC 100');
  });

  it('resolves omitted zeros and uses classification for description matches', () => {
    expect(resolvePartyImportAtc('WC10', PartyClassification.NON_INDIVIDUAL, catalog)).toBe('WC 010');
    expect(resolvePartyImportAtc('local goods', PartyClassification.INDIVIDUAL, catalog)).toBe('WI 158');
    expect(resolvePartyImportAtc('local goods', PartyClassification.NON_INDIVIDUAL, catalog)).toBe('WC 158');
  });

  it.each(['WC999', 'unknown', 'professional services', 'WC999 Rental Fees', 'WC100 / WC158', '', 'NULL'])('leaves %s blank', (value) => {
    expect(resolvePartyImportAtc(value, PartyClassification.NON_INDIVIDUAL, catalog)).toBe('');
  });
});
