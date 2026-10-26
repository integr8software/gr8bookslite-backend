import { BadRequestException } from '@nestjs/common';
import { IS_PUBLIC_KEY } from '../../common/decorators/public.decorator';
import { CorePrismaService } from '../../prisma/core-prisma.service';
import { AddressController } from './address.controller';
import { AddressService } from './address.service';

describe('Address autocomplete', () => {
  const row = {
    code: '001',
    name: 'Barangay One',
    cityMunicipality: { code: '002', name: 'City Two' },
    province: { code: '003', name: 'Province Three' },
    region: { code: '004', name: 'Region Four' },
  };
  const findMany = jest.fn().mockResolvedValue([row]);
  const service = new AddressService({ persistence: { barangay: { findMany } } } as unknown as CorePrismaService);

  beforeEach(() => {
    findMany.mockReset().mockResolvedValue([row]);
  });

  it('uses Prisma relations for autocomplete and name resolution', async () => {
    await expect(service.listAutocomplete({ query: 'One, City', regionCode: '004', limit: 5 })).resolves.toEqual({
      addresses: [
        {
          label: 'Barangay One, City Two, Province Three, Region Four',
          barangay: { code: '001', name: 'Barangay One' },
          cityMunicipality: { code: '002', name: 'City Two' },
          province: { code: '003', name: 'Province Three' },
          region: { code: '004', name: 'Region Four' },
        },
      ],
    });
    await service.resolveNames({ barangay: 'Barangay One', cityMunicipality: 'City Two', province: 'Province Three' });

    expect(findMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: expect.objectContaining({ regionCode: '004', AND: expect.any(Array) }),
        take: 100,
      }),
    );
    expect(findMany.mock.calls[0][0].where.AND).toHaveLength(2);
    expect(findMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: expect.objectContaining({
          name: { equals: 'barangay one', mode: 'insensitive' },
          cityMunicipality: { name: { equals: 'city two', mode: 'insensitive' } },
          province: { name: { equals: 'province three', mode: 'insensitive' } },
        }),
        take: 2,
      }),
    );
  });

  it('treats wildcard characters as literal search text', async () => {
    await expect(service.listAutocomplete({ query: '%', limit: 5 })).resolves.toEqual({ addresses: [] });
    expect(findMany.mock.calls[0][0].where.AND[0].OR[0].name.contains).toBe('\\%');
  });

  it('continues to the next page when the first candidate page has no full-label matches', async () => {
    findMany.mockResolvedValueOnce(Array.from({ length: 100 }, () => ({ ...row, name: 'Barangay Other' }))).mockResolvedValueOnce([row]);

    const result = await service.listAutocomplete({ query: 'One, City', limit: 1 });
    expect(result.addresses).toHaveLength(1);
    expect(result.addresses[0].barangay.code).toBe('001');
    expect(findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({ skip: 100 }));
  });

  it('rejects ambiguous exact name matches', async () => {
    findMany.mockResolvedValueOnce([row, { ...row, code: '005' }]);
    await expect(service.resolveNames({ barangay: 'Barangay One', cityMunicipality: 'City Two', province: 'Province Three' })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('requires authentication for the autocomplete route', () => {
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, AddressController)).toBe(true);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, AddressController.prototype.listAutocomplete)).toBe(false);
  });
});
