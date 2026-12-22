import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { CreatePartyDto } from './create-party.dto';
import { ImportPartiesDto } from './import-parties.dto';

describe('party import contact validation', () => {
  it('accepts ATC income descriptions in imported rows before catalog matching', () => {
    const atcCode = 'Income Payment Made by Top Withholding Agents to Their Local Resident Supplier of Goods';
    const [party] = plainToInstance(ImportPartiesDto, { parties: [{ atcCode }] }).parties;
    expect(party.atcCode).toBe(atcCode);
    expect(validateSync(party).find(({ property }) => property === 'atcCode')).toBeUndefined();
  });
  it.each([
    ['09171234567', '123456789', '+63 917 123 4567', '123-456-789'],
    [9171234567, 123456789123, '+63 917 123 4567', '123-456-789-123'],
    ['+63 (917) 123-4567', '123 456 789 12345', '+63 917 123 4567', '123-456-789-12345'],
    [null, '008-154-412-0000', null, '008-154-412-000'],
    [null, '008-154-412-0', null, '008-154-412-000'],
    [null, '008-154-412-01', null, '008-154-412-001'],
    [null, '008-154-412-0001', null, '008-154-412-001'],
    [null, '008-154-412-00000', null, '008-154-412-00000'],
    ['NULL', ' null ', null, null],
    [null, null, null, null],
    [null, 0, null, null],
    [null, '0', null, null],
    [null, '000', null, null],
    [null, '000-000-000-000', null, null],
    [null, 123456, null, null],
    [null, '123-456', null, null],
    [null, '12345', null, null],
  ])('normalizes mobile %p and TIN %p before nested DTO validation', (contactNo, tin, expectedMobile, expectedTin) => {
    const importDto = plainToInstance(ImportPartiesDto, { parties: [{ contactNo, tin }] });
    const [party] = importDto.parties;

    expect(party).toMatchObject({ contactNo: expectedMobile, tin: expectedTin });
    expect(validateSync(party).filter(({ property }) => ['contactNo', 'tin'].includes(property))).toEqual([]);
  });

  it.each([
    ['+1 917 123 4567', '123456789123456'],
    ['0917abc4567', 'ABC123456789'],
    ['0917123', '12345678'],
    ['0917123', '1234567'],
    ['0917123456', '1234567890'],
    ['0917123456', '008-154-412-1234'],
  ])('rejects malformed mobile %p and TIN %p', (contactNo, tin) => {
    const party = plainToInstance(CreatePartyDto, { contactNo, tin });
    expect(validateSync(party).map(({ property }) => property)).toEqual(expect.arrayContaining(['contactNo', 'tin']));
  });
});
