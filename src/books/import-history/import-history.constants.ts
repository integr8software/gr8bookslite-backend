export const ImportHistoryModules = {
  'bank-masterfile': { code: 'BM', name: 'Bank Masterfile' },
  'collection-type': { code: 'CTM', name: 'Collection Type' },
  'disbursement-type': { code: 'DTM', name: 'Disbursement Type' },
  funds: { code: 'FUND', name: 'Funds' },
  'credit-debit-types': { code: 'CDM', name: 'Credit & Debit Types' },
  'discount-maintenance': { code: 'DSM', name: 'Discount Maintenance' },
  'payment-type': { code: 'PT', name: 'Payment Type' },
  'services-maintenance': { code: 'SM', name: 'Services Maintenance' },
  'terms-maintenance': { code: 'TM', name: 'Terms Maintenance' },
  'party-management': { code: 'PM', name: 'Party Management' },
  'project-maintenance': { code: 'PJM', name: 'Project Maintenance' },
  items: { code: 'I', name: 'Items' },
  'unit-of-measurement': { code: 'UOM', name: 'Unit of Measurement' },
  'delivery-vehicles': { code: 'DVE', name: 'Delivery Vehicles' },
  'vehicle-types': { code: 'DVT', name: 'Vehicle Types' },
  'vehicle-repair-maintenance': { code: 'DVMR', name: 'Vehicle Repair Maintenance' },
  'material-request': { code: 'MR', name: 'Material Request' },
  'transaction-uploader': { code: 'TU', name: 'Transaction Uploader' },
} as const;

export type ImportHistoryModuleKey = keyof typeof ImportHistoryModules;
