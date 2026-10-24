export type AddressAutocompleteRow = {
  code: string;
  name: string;
  cityMunicipality: { code: string; name: string };
  province: { code: string; name: string };
  region: { code: string; name: string };
};
