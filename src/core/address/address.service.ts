import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/core';
import { CorePrismaService } from '../../prisma/core-prisma.service';
import { AddressAutocompleteQueryDto } from './dto/address-autocomplete-query.dto';
import { BarangayListQueryDto } from './dto/barangay-list-query.dto';
import { mapAddressAutocomplete, mapBarangay, mapCityMunicipality, mapProvince, mapRegion } from './mappers/address.mapper';
import type { AddressNameResolutionInput, AddressNameResolutionResult } from './types/address-name-resolution.type';

const AddressAutocompleteSelect = {
  code: true,
  name: true,
  cityMunicipality: { select: { code: true, name: true } },
  province: { select: { code: true, name: true } },
  region: { select: { code: true, name: true } },
} as const;

@Injectable()
export class AddressService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(private readonly prismaProvider: CorePrismaService) {}

  async listRegions() {
    const regions = await this.prisma.region.findMany({
      orderBy: [{ code: 'asc' }],
    });

    return {
      regions: regions.map(mapRegion),
    };
  }

  async getRegion(regionCode: string) {
    const region = await this.prisma.region.findUnique({
      where: {
        code: regionCode,
      },
    });

    if (!region) {
      throw new NotFoundException('Region not found.');
    }

    return {
      region: mapRegion(region),
    };
  }

  async listProvinces(regionCode?: string) {
    const provinces = await this.prisma.province.findMany({
      where: regionCode ? { regionCode } : undefined,
      orderBy: [{ name: 'asc' }],
    });

    return {
      provinces: provinces.map(mapProvince),
    };
  }

  async getProvince(provinceCode: string) {
    const province = await this.prisma.province.findUnique({
      where: {
        code: provinceCode,
      },
    });

    if (!province) {
      throw new NotFoundException('Province not found.');
    }

    return {
      province: mapProvince(province),
    };
  }

  async listCityMunicipalities(filters: { regionCode?: string; provinceCode?: string }) {
    const cityMunicipalities = await this.prisma.cityMunicipality.findMany({
      where: {
        regionCode: filters.regionCode,
        provinceCode: filters.provinceCode,
      },
      orderBy: [{ name: 'asc' }],
    });

    return {
      cityMunicipalities: cityMunicipalities.map(mapCityMunicipality),
    };
  }

  async getCityMunicipality(cityMunicipalityCode: string) {
    const cityMunicipality = await this.prisma.cityMunicipality.findUnique({
      where: {
        code: cityMunicipalityCode,
      },
    });

    if (!cityMunicipality) {
      throw new NotFoundException('City/municipality not found.');
    }

    return {
      cityMunicipality: mapCityMunicipality(cityMunicipality),
    };
  }

  async listBarangays(query: BarangayListQueryDto = {}) {
    const barangays = await this.prisma.barangay.findMany({
      where: {
        regionCode: query.regionCode,
        provinceCode: query.provinceCode,
        cityMunicipalityCode: query.cityMunicipalityCode,
      },
      orderBy: [{ name: 'asc' }],
    });

    return {
      barangays: barangays.map(mapBarangay),
    };
  }

  async listAutocomplete(query: AddressAutocompleteQueryDto) {
    const limit = query.limit ?? 20;
    const normalizedQuery = query.query?.trim().toLowerCase();
    const searchTerms =
      normalizedQuery
        ?.split(',')
        .map((term) => term.trim())
        .filter(Boolean) ?? [];
    const where: Prisma.BarangayWhereInput = {
      regionCode: query.regionCode,
      provinceCode: query.provinceCode,
      cityMunicipalityCode: query.cityMunicipalityCode,
      AND: searchTerms.map((term) => {
        const value = term.replace(/[\\%_]/g, '\\$&');
        return {
          OR: [
            { name: { contains: value, mode: Prisma.QueryMode.insensitive } },
            { cityMunicipality: { name: { contains: value, mode: Prisma.QueryMode.insensitive } } },
            { province: { name: { contains: value, mode: Prisma.QueryMode.insensitive } } },
            { region: { name: { contains: value, mode: Prisma.QueryMode.insensitive } } },
          ],
        };
      }),
    };
    const addresses: ReturnType<typeof mapAddressAutocomplete>[] = [];
    const batchSize = normalizedQuery ? Math.max(limit * 5, 100) : limit;
    let offset = 0;

    while (addresses.length < limit) {
      const rows = await this.prisma.barangay.findMany({
        where,
        select: AddressAutocompleteSelect,
        orderBy: [{ region: { name: 'asc' } }, { province: { name: 'asc' } }, { cityMunicipality: { name: 'asc' } }, { name: 'asc' }, { code: 'asc' }],
        skip: offset,
        take: batchSize,
      });

      for (const row of rows) {
        const address = mapAddressAutocomplete(row);
        if (!normalizedQuery || address.label.toLowerCase().includes(normalizedQuery)) {
          addresses.push(address);
          if (addresses.length === limit) break;
        }
      }

      if (rows.length < batchSize) break;
      offset += rows.length;
    }

    return {
      addresses,
    };
  }

  async resolveNames(input: AddressNameResolutionInput): Promise<AddressNameResolutionResult | null> {
    const barangay = this.normalizeLookupText(input.barangay);
    const cityMunicipality = this.normalizeLookupText(input.cityMunicipality);
    const province = this.normalizeLookupText(input.province);

    const rows = await this.prisma.barangay.findMany({
      where: {
        name: { equals: barangay, mode: Prisma.QueryMode.insensitive },
        cityMunicipality: { name: { equals: cityMunicipality, mode: Prisma.QueryMode.insensitive } },
        province: { name: { equals: province, mode: Prisma.QueryMode.insensitive } },
      },
      select: AddressAutocompleteSelect,
      orderBy: [{ region: { name: 'asc' } }, { province: { name: 'asc' } }, { cityMunicipality: { name: 'asc' } }, { name: 'asc' }, { code: 'asc' }],
      take: 2,
    });

    if (rows.length === 0) {
      return null;
    }

    if (rows.length > 1) {
      throw new BadRequestException('Address is ambiguous. Select the address from the address reference list.');
    }

    return mapAddressAutocomplete(rows[0]);
  }

  emptyDistricts() {
    return {
      districts: [],
    };
  }

  emptySubMunicipalities() {
    return {
      subMunicipalities: [],
    };
  }

  private normalizeLookupText(value: string) {
    return value.trim().replace(/\s+/g, ' ').toLowerCase();
  }
}
