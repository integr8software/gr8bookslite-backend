export const OrganizationTypeOptions = [
  'Partnership',
  'Corporation',
  'Non Stock',
  'Association',
  'Cooperative',
  'Non Profit Organization',
  'NGO / Non-Government Organization',
  'Foundation',
  'Government Agency',
  'Local Government Unit',
  'Government-Owned or Controlled Corporation',
  'Educational Institution',
  'Religious Organization',
  'Healthcare Institution',
  'Foreign Company',
  'International Organization',
  'Other',
] as const;

export const PartyEntityTypeNameOptions = ['Individual / Sole Proprietor', 'Professional / Freelancer', ...OrganizationTypeOptions] as const;
