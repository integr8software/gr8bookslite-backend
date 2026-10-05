import { MasterDefaultRoleApplicability } from '@prisma/client';

export type MasterDefaultRoleCatalogEntry = {
  code: string;
  name: string;
  description: string;
  applicability: MasterDefaultRoleApplicability;
  isActive: boolean;
  systemCodes: string[];
  permissions: Array<{
    moduleCode: string;
    canView: boolean;
    canCreate: boolean;
    canUpdate: boolean;
    canCancel: boolean;
    canUncancel: boolean;
    canExport: boolean;
  }>;
  companyIds: number[];
};

export const MasterDefaultRoleCatalog: MasterDefaultRoleCatalogEntry[] = [
  {
    code: 'ACCOUNTANT',
    name: 'Accountant',
    description: 'Default accounting role for company accounting staff with full ledger, voucher, and reconciliation access.',
    applicability: MasterDefaultRoleApplicability.ALL,
    isActive: true,
    systemCodes: ['ACCOUNTING'],
    permissions: [
      {
        moduleCode: 'COA',
        canView: true,
        canCreate: true,
        canUpdate: true,
        canCancel: false,
        canUncancel: false,
        canExport: true,
      },
      {
        moduleCode: 'APV',
        canView: true,
        canCreate: true,
        canUpdate: true,
        canCancel: true,
        canUncancel: true,
        canExport: true,
      },
      {
        moduleCode: 'CR',
        canView: true,
        canCreate: true,
        canUpdate: true,
        canCancel: true,
        canUncancel: true,
        canExport: true,
      },
      {
        moduleCode: 'CD',
        canView: true,
        canCreate: true,
        canUpdate: true,
        canCancel: true,
        canUncancel: true,
        canExport: true,
      },
      {
        moduleCode: 'BR',
        canView: true,
        canCreate: true,
        canUpdate: true,
        canCancel: false,
        canUncancel: false,
        canExport: true,
      },
      {
        moduleCode: 'JV',
        canView: true,
        canCreate: true,
        canUpdate: true,
        canCancel: true,
        canUncancel: true,
        canExport: true,
      },
      {
        moduleCode: 'CDM',
        canView: true,
        canCreate: true,
        canUpdate: true,
        canCancel: true,
        canUncancel: false,
        canExport: true,
      },
    ],
    companyIds: [],
  },
  {
    code: 'PURCHASING_OFFICER',
    name: 'Purchasing Officer',
    description: 'Standard procurement role handling purchase requests, purchase orders, and goods receipts.',
    applicability: MasterDefaultRoleApplicability.NEW_ONLY,
    isActive: true,
    systemCodes: ['ACCOUNTING_AND_INVENTORY'],
    permissions: [
      {
        moduleCode: 'PR',
        canView: true,
        canCreate: true,
        canUpdate: true,
        canCancel: true,
        canUncancel: true,
        canExport: true,
      },
      {
        moduleCode: 'PO',
        canView: true,
        canCreate: true,
        canUpdate: true,
        canCancel: true,
        canUncancel: true,
        canExport: true,
      },
      {
        moduleCode: 'GR',
        canView: true,
        canCreate: true,
        canUpdate: true,
        canCancel: true,
        canUncancel: false,
        canExport: true,
      },
    ],
    companyIds: [],
  },
  {
    code: 'INVENTORY_SPECIALIST',
    name: 'Inventory Specialist',
    description: 'Inventory and warehouse management role handling stock movements and receipts.',
    applicability: MasterDefaultRoleApplicability.ALL,
    isActive: true,
    systemCodes: ['ACCOUNTING_AND_INVENTORY'],
    permissions: [
      {
        moduleCode: 'WIS',
        canView: true,
        canCreate: true,
        canUpdate: true,
        canCancel: false,
        canUncancel: false,
        canExport: true,
      },
      {
        moduleCode: 'WS',
        canView: true,
        canCreate: true,
        canUpdate: true,
        canCancel: false,
        canUncancel: false,
        canExport: true,
      },
      {
        moduleCode: 'WAR',
        canView: true,
        canCreate: true,
        canUpdate: true,
        canCancel: false,
        canUncancel: false,
        canExport: true,
      },
    ],
    companyIds: [],
  },
  {
    code: 'EXTERNAL_AUDITOR',
    name: 'External Auditor (Read Only)',
    description: 'Restricted audit review role with read and export permissions across accounting books.',
    applicability: MasterDefaultRoleApplicability.SELECTED,
    isActive: true,
    systemCodes: ['ACCOUNTING'],
    permissions: [
      {
        moduleCode: 'COA',
        canView: true,
        canCreate: false,
        canUpdate: false,
        canCancel: false,
        canUncancel: false,
        canExport: true,
      },
      {
        moduleCode: 'APV',
        canView: true,
        canCreate: false,
        canUpdate: false,
        canCancel: false,
        canUncancel: false,
        canExport: true,
      },
      {
        moduleCode: 'CR',
        canView: true,
        canCreate: false,
        canUpdate: false,
        canCancel: false,
        canUncancel: false,
        canExport: true,
      },
      {
        moduleCode: 'JV',
        canView: true,
        canCreate: false,
        canUpdate: false,
        canCancel: false,
        canUncancel: false,
        canExport: true,
      },
      {
        moduleCode: 'BR',
        canView: true,
        canCreate: false,
        canUpdate: false,
        canCancel: false,
        canUncancel: false,
        canExport: true,
      },
    ],
    companyIds: [],
  },
];
