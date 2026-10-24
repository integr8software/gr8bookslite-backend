import type { Barangay, CityMunicipality, Province, Region } from '#gr8neo/prisma/core';
import type { AddressAutocompleteRow } from '../types/address-autocomplete-row.type';

export function mapRegion(region: Region) {
  return {
    id: region.id,
    psgcCode: region.psgcCode,
    regionCode: region.code,
    name: region.name,
  };
}

export function mapProvince(province: Province) {
  return {
    id: province.id,
    psgcCode: province.psgcCode,
    provinceCode: province.code,
    regionCode: province.regionCode,
    name: province.name,
  };
}

export function mapCityMunicipality(cityMunicipality: CityMunicipality) {
  return {
    id: cityMunicipality.id,
    psgcCode: cityMunicipality.psgcCode,
    cityMunicipalityCode: cityMunicipality.code,
    regionCode: cityMunicipality.regionCode,
    provinceCode: cityMunicipality.provinceCode,
    name: cityMunicipality.name,
  };
}

export function mapBarangay(barangay: Barangay) {
  return {
    id: barangay.id,
    psgcCode: barangay.psgcCode,
    barangayCode: barangay.code,
    regionCode: barangay.regionCode,
    provinceCode: barangay.provinceCode,
    cityMunicipalityCode: barangay.cityMunicipalityCode,
    name: barangay.name,
  };
}

export function mapAddressAutocomplete(row: AddressAutocompleteRow) {
  return {
    label: [row.name, row.cityMunicipality.name, row.province.name, row.region.name].join(', '),
    barangay: {
      code: row.code,
      name: row.name,
    },
    cityMunicipality: {
      code: row.cityMunicipality.code,
      name: row.cityMunicipality.name,
    },
    province: {
      code: row.province.code,
      name: row.province.name,
    },
    region: {
      code: row.region.code,
      name: row.region.name,
    },
  };
}
