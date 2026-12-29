import { ModuleCatalog } from './moduleCatalog';

type ModuleSystemSidebarSeedItem =
  | {
      itemType: 'LINK';
      key: string;
      code: string;
      label?: string;
      iconName?: string;
    }
  | {
      itemType: 'SECTION' | 'CONTAINER';
      key: string;
      label: string;
      iconName: string;
      children: readonly ModuleSystemSidebarSeedItem[];
    };

function link(key: string, code: string, iconName: string, label?: string): ModuleSystemSidebarSeedItem {
  return {
    itemType: 'LINK',
    key,
    code,
    iconName,
    ...(label ? { label } : {}),
  };
}

export const AccountingReportLinks = [
  link('reports-financial', 'FRPT', 'fileCheck', 'Financial Reports'),
  link('reports-books-journals', 'ABJ', 'journal', 'Accounting Books & Journals'),
  link('reports-receivables', 'RCOL', 'receipt', 'Receivables & Collections'),
  link('reports-payables', 'PDIS', 'payable', 'Payables & Disbursements'),
  link('reports-cash-funds', 'CFR', 'cashOut', 'Cash & Fund Reports'),
  link('reports-registers', 'RREG', 'receipt', 'Registers'),
  link('reports-tax', 'TAXR', 'fileCheck', 'Tax & BIR Reports'),
  link('reports-audit-management', 'AMR', 'activity', 'Audit & Management Reports'),
] as const satisfies readonly ModuleSystemSidebarSeedItem[];

export const TradingInventoryReportLinks = [
  link('reports-sales', 'SREP', 'sales', 'Sales Reports'),
  link('reports-purchasing', 'PREP', 'purchasing', 'Purchasing Reports'),
  link('reports-inventory', 'IREP', 'inventory', 'Inventory Reports'),
] as const satisfies readonly ModuleSystemSidebarSeedItem[];

function reportsSection(children: readonly ModuleSystemSidebarSeedItem[]): ModuleSystemSidebarSeedItem {
  return {
    itemType: 'SECTION',
    key: 'reports-and-analytics',
    label: 'Reports & Analytics',
    iconName: 'fileCheck',
    children,
  };
}

const AccountingBaseSidebarTemplate = [
  link('dashboard', 'DO', 'dashboard'),
  {
    itemType: 'SECTION',
    key: 'financial-setup',
    label: 'Financial Setup',
    iconName: 'accounting',
    children: [
      link('financial-setup-chart-of-accounts', 'COA', 'scale'),
      link('financial-setup-account-defaults', 'DFA', 'fileCog'),
      link('financial-setup-bank-accounts', 'BM', 'bank'),
      link('financial-setup-disbursement-types', 'DTM', 'fileCog'),
      link('financial-setup-collection-types', 'CTM', 'receipt'),
      link('financial-setup-services', 'SM', 'receipt'),
      link('financial-setup-credit-debit-types', 'CDM', 'receipt'),
      link('financial-setup-cash-advance-types', 'CATM', 'cashOut'),
      link('financial-setup-funds', 'FUND', 'cashOut'),
      link('financial-setup-payment-methods', 'PT', 'creditCard'),
      link('financial-setup-discounts', 'DSM', 'promotion'),
      link('financial-setup-payment-terms', 'TM', 'calendar'),
      link('financial-setup-responsibility-centers', 'RC', 'target'),
      link('financial-setup-recurring-transactions', 'RT', 'calendar'),
    ],
  },
  {
    itemType: 'SECTION',
    key: 'cash-receipts',
    label: 'Cash Receipts',
    iconName: 'cashIn',
    children: [
      link('cash-receipts-official-receipt', 'OR', 'cashIn'),
      link('cash-receipts-collection-receipt', 'CR', 'cashIn'),
      link('cash-receipts-acknowledgement-receipt', 'AR', 'cashIn'),
      link('cash-receipts-provisional-receipt', 'PVR', 'cashIn'),
      link('cash-receipts-bank-deposit', 'BD', 'bank'),
      link('cash-receipts-bank-reconciliation', 'BR', 'bank'),
      link('cash-receipts-post-dated-check', 'PDCW', 'calendar'),
    ],
  },
  {
    itemType: 'SECTION',
    key: 'cash-disbursements',
    label: 'Cash Disbursements',
    iconName: 'cashOut',
    children: [
      link('cash-disbursements-request-for-payment', 'RFP', 'cashOut'),
      link('cash-disbursements-cash-voucher', 'CV', 'cashOut'),
      link('cash-disbursements-disbursement-voucher', 'DV', 'cashOut'),
      link('cash-disbursements-cash-advance', 'CA', 'cashOut'),
      link('cash-disbursements-advances-to-suppliers', 'ATS', 'cashOut'),
      link('cash-disbursements-petty-cash-voucher', 'PCV', 'cashOut'),
      link('cash-disbursements-petty-cash-replenishment', 'PCR', 'cashOut'),
      link('cash-disbursements-revolving-fund', 'RF', 'cashOut'),
      link('cash-disbursements-revolving-fund-replenishment', 'RFR', 'cashOut'),
      link('cash-disbursements-cash-and-check-release', 'CCR', 'cashOut', 'Cash and Check Release'),
      link('cash-disbursements-pcf-rf-count-sheet', 'PRCS', 'cashOut', 'PCF/RF Count Sheet'),
    ],
  },
  {
    itemType: 'SECTION',
    key: 'accounts-payable',
    label: 'Accounts Payable',
    iconName: 'payable',
    children: [link('accounts-payable-accounts-payable-voucher', 'APV', 'payable')],
  },
  {
    itemType: 'SECTION',
    key: 'general-journal',
    label: 'General Journal',
    iconName: 'journal',
    children: [
      link('general-journal-journal-voucher', 'JV', 'journal'),
      link('general-journal-debit-memo', 'DM', 'journal', 'Debit Memo'),
      link('general-journal-credit-memo', 'CM', 'journal', 'Credit Memo'),
    ],
  },
  {
    itemType: 'SECTION',
    key: 'other-transactions',
    label: 'Other Transactions',
    iconName: 'asset',
    children: [
      link('others-fixed-asset', 'FA', 'asset'),
      link('others-beginning-balance-uploader', 'BBU', 'journal'),
      link('others-query-generator', 'QG', 'journal'),
      link('others-transaction-uploader', 'TU', 'journal'),
    ],
  },
  reportsSection(AccountingReportLinks),
  {
    itemType: 'SECTION',
    key: 'approval-management',
    label: 'Approval Management',
    iconName: 'shieldCheck',
    children: [link('system-administration-approval-management', 'AM', 'shieldCheck', 'Approval Management')],
  },
  {
    itemType: 'SECTION',
    key: 'system-administration',
    label: 'System Administration',
    iconName: 'settings',
    children: [
      {
        itemType: 'CONTAINER',
        key: 'system-administration-user-management',
        label: 'User Management',
        iconName: 'users',
        children: [link('system-administration-users', 'U', 'users'), link('system-administration-user-role', 'UR', 'security', 'User Role')],
      },
      link('system-administration-audit-trail', 'AT', 'activity'),
      link('system-administration-transaction-number-setup', 'TNS', 'receipt'),
      link('system-administration-multi-currency-setup', 'MCS', 'coins'),
      link('system-administration-form-signatory', 'FS', 'fileSignature'),
      link('system-administration-customized-reports', 'CRPT', 'fileCog', 'Customize Report'),
      link('system-administration-field-management', 'FM', 'listTree'),
      link('system-administration-module-settings', 'MS', 'settings'),
      link('system-administration-mail-maintenance', 'MM', 'mail'),
    ],
  },
] as const satisfies readonly ModuleSystemSidebarSeedItem[];

const DeliveryReceiptLink = link('inventory-delivery-receipt', 'DR', 'inventory');

export const AccountingAndInventorySidebarTemplate = [
  AccountingBaseSidebarTemplate[0],
  {
    ...AccountingBaseSidebarTemplate[1],
    children: [
      ...AccountingBaseSidebarTemplate[1].children.slice(0, -1),
      link('project-maintenance', 'PJM', 'folder'),
      ...AccountingBaseSidebarTemplate[1].children.slice(-1),
    ],
  },
  link('parties', 'PM', 'users'),
  {
    itemType: 'SECTION',
    key: 'item-management',
    label: 'Items',
    iconName: 'package',
    children: [
      link('item-management-items', 'I', 'package'),
      link('item-management-item-bundles', 'IB', 'packageCheck'),
      link('item-management-item-category', 'IC', 'tags'),
      link('item-management-item-variations', 'IV', 'clipboard'),
      link('item-management-unit-of-measurement', 'UOM', 'ruler'),
      link('item-management-item-promotions', 'IPR', 'promotion'),
      link('item-management-price-lists', 'PLS', 'tags'),
      link('item-management-inventory-transaction-type', 'TT', 'receipt'),
    ],
  },
  {
    itemType: 'SECTION',
    key: 'warehouse-management',
    label: 'Warehouses',
    iconName: 'warehouse',
    children: [
      link('warehouse-management-warehouses', 'WM', 'warehouse', 'Warehouses'),
      link('warehouse-management-warehouse-access', 'WA', 'shieldCheck'),
      link('warehouse-management-warehouse-storage', 'WS', 'mapPin', 'Warehouse Storage'),
      link('warehouse-management-inventory-stock', 'WSI', 'search', 'Warehouse Inventory Stock'),
      link('warehouse-management-inventory-transfer', 'WT', 'arrowRightLeft', 'Warehouse Inventory Transfer'),
    ],
  },
  {
    itemType: 'SECTION',
    key: 'delivery-vehicle-management',
    label: 'Delivery Vehicles',
    iconName: 'inventory',
    children: [
      link('delivery-vehicle-management-delivery-vehicles', 'DVE', 'inventory'),
      link('delivery-vehicle-management-vehicle-types', 'DVT', 'tags'),
      link('delivery-vehicle-management-vehicle-repair-maintenance', 'DVMR', 'maintenance'),
    ],
  },
  AccountingBaseSidebarTemplate[2],
  AccountingBaseSidebarTemplate[3],
  AccountingBaseSidebarTemplate[4],
  AccountingBaseSidebarTemplate[5],
  {
    itemType: 'SECTION',
    key: 'sales',
    label: 'Sales',
    iconName: 'sales',
    children: [
      link('sales-sales-quotation', 'SQ', 'sales'),
      link('sales-sales-order', 'SO', 'sales'),
      link('sales-sales-invoice', 'SI', 'sales'),
      link('sales-billing', 'B', 'billing'),
      link('sales-billing-statement', 'BS', 'billing'),
      link('sales-billing-invoice', 'BI', 'billing'),
      link('sales-service-quotation', 'SQS', 'sales'),
      link('sales-service-invoice', 'SVI', 'sales'),
      link('sales-cash-sales-invoice', 'CSI', 'cashIn'),
      link('sales-sales-journal', 'SJ', 'journal'),
      link('sales-statement-of-account', 'SOA', 'receipt'),
    ],
  },
  {
    itemType: 'SECTION',
    key: 'inventory',
    label: 'Inventory',
    iconName: 'inventory',
    children: [
      DeliveryReceiptLink,
      link('inventory-pick-list', 'PL', 'clipboard'),
      link('inventory-goods-issue', 'GI', 'inventory'),
      link('inventory-goods-receipt', 'GR', 'inventory'),
      link('inventory-receiving-report', 'RR', 'fileCheck'),
      link('inventory-material-request', 'MR', 'clipboard'),
      link('inventory-inventory-count', 'INC', 'inventory'),
    ],
  },
  {
    itemType: 'SECTION',
    key: 'purchasing',
    label: 'Purchasing',
    iconName: 'purchasing',
    children: [
      link('purchasing-purchase-request', 'PR', 'purchasing'),
      link('purchasing-canvass-form', 'CF', 'clipboard', 'Canvass Form'),
      link('purchasing-purchase-order', 'PO', 'purchasing'),
      link('purchasing-purchase-journal', 'PJ', 'journal'),
    ],
  },
  AccountingBaseSidebarTemplate[6],
  reportsSection([...AccountingReportLinks, ...TradingInventoryReportLinks]),
  AccountingBaseSidebarTemplate[8],
  AccountingBaseSidebarTemplate[9],
] as const satisfies readonly ModuleSystemSidebarSeedItem[];

// Phase 2 accounting-only release: the Accounting package is the combined template minus these inventory-only modules
// (Gr8Neo_Accounting_and_Inventory_Modules.xlsx, "Accounting Modules" vs "Accounting & Inventory" sheets).
// Delivery Receipt (DR) is intentionally not listed: Accounting includes it, without warehouse or stock checks.
export const InventoryOnlyModuleCodes: ReadonlySet<string> = new Set([
  'IREP',
  'IB',
  'IC',
  'IV',
  'IPR',
  'PLS',
  'WM',
  'WA',
  'WS',
  'WSI',
  'WT',
  'DVE',
  'DVT',
  'DVMR',
  'TT',
  'RR',
  'GR',
  'INC',
  'MR',
  'PL',
  'GI',
]);

function withoutModules(items: readonly ModuleSystemSidebarSeedItem[], codes: ReadonlySet<string>): ModuleSystemSidebarSeedItem[] {
  return items.flatMap((item): ModuleSystemSidebarSeedItem[] => {
    if (item.itemType === 'LINK') return codes.has(item.code) ? [] : [item];
    const children = withoutModules(item.children, codes);
    return children.length > 0 ? [{ ...item, children }] : [];
  });
}

function withDeliveryReceipt(salesItems: readonly ModuleSystemSidebarSeedItem[]) {
  return salesItems.flatMap((item) => (item.itemType === 'LINK' && item.code === 'SO' ? [item, DeliveryReceiptLink] : [item]));
}

export const AccountingSidebarTemplate: readonly ModuleSystemSidebarSeedItem[] = withoutModules(
  AccountingAndInventorySidebarTemplate,
  new Set([...InventoryOnlyModuleCodes, 'DR']),
).map((item) => (item.itemType === 'SECTION' && item.key === 'sales' ? { ...item, children: withDeliveryReceipt(item.children) } : item));

export const PayrollSidebarTemplate = [
  link('payroll-dashboard', 'PRD', 'dashboard', 'Dashboard'),
  {
    itemType: 'SECTION',
    key: 'company-setup',
    label: 'Company Setup',
    iconName: 'building',
    children: [
      link('company-setup-organization', 'ORG', 'building', 'Organization'),
      link('company-setup-information', 'CI', 'fileText', 'Company Information'),
    ],
  },
  {
    itemType: 'SECTION',
    key: 'employee-management',
    label: 'Employee Management',
    iconName: 'users',
    children: [link('employee-management-employees', 'EMP', 'users', 'Employees'), link('employee-management-records', 'ER', 'userCheck', 'Employee Records')],
  },
  {
    itemType: 'SECTION',
    key: 'payroll-setup',
    label: 'Payroll Setup',
    iconName: 'settings',
    children: [
      link('payroll-setup-calendar', 'CAL', 'calendar', 'Payroll Calendar'),
      link('payroll-setup-timekeeping-rules', 'PTR', 'scale', 'Payroll & Timekeeping Rules'),
      link('payroll-setup-ledger-types', 'LED', 'journal', 'Ledger Types'),
      link('payroll-setup-statutory-references', 'STAT', 'fileCheck', 'Statutory References'),
      link('payroll-setup-bank-payments', 'BP', 'bank', 'Bank Payments'),
      link('payroll-setup-signatories', 'SIG', 'fileSignature', 'Signatories'),
    ],
  },
  {
    itemType: 'SECTION',
    key: 'timekeeping-setup',
    label: 'Timekeeping Setup',
    iconName: 'clock',
    children: [
      link('timekeeping-setup-schedules-shifts', 'SS', 'clock', 'Schedules & Shifts'),
      link('timekeeping-setup-leave-types', 'LT', 'calendar', 'Leave Types'),
      link('timekeeping-setup-holidays', 'HOL', 'calendar', 'Holidays'),
    ],
  },
] as const satisfies readonly ModuleSystemSidebarSeedItem[];

export const CrmSidebarTemplate = [
  link('crm-dashboard', 'CRMD', 'dashboard', 'Dashboard'),
  {
    itemType: 'SECTION',
    key: 'crm-sales',
    label: 'Sales & Pipeline',
    iconName: 'target',
    children: [
      link('crm-leads', 'LEAD', 'userPlus', 'Leads'),
      link('crm-deals', 'DEAL', 'target', 'Deals & Pipeline'),
      link('crm-contacts', 'CONT', 'users', 'Contacts & Accounts'),
      link('crm-activities', 'ACT', 'calendar', 'Activities & Tasks'),
    ],
  },
  {
    itemType: 'SECTION',
    key: 'crm-reports',
    label: 'CRM Reports',
    iconName: 'fileCheck',
    children: [link('crm-reports-overview', 'CREP', 'fileCheck', 'CRM Reports')],
  },
] as const satisfies readonly ModuleSystemSidebarSeedItem[];

// Numbering-only modules key a number sequence; they are never entitled, so they never reach navigation.
const BooksPlanModuleCodes = ModuleCatalog.filter((m) => (!m.system || m.system === 'BOOKS') && !m.numberingOnly).map((m) => m.code);

export const ModuleSystemCatalog = [
  {
    code: 'BOOKS',
    name: 'Books',
    description: 'Financial management, accounting, trading, and inventory workflows.',
    sortOrder: 10,
    moduleCodes: BooksPlanModuleCodes,
    sidebar: AccountingAndInventorySidebarTemplate,
  },
  {
    code: 'PAYROLL',
    name: 'Payroll',
    description: 'Employee management, payroll computation, timekeeping, and government statutory compliance.',
    sortOrder: 20,
    moduleCodes: collectModuleCodes(PayrollSidebarTemplate),
    sidebar: PayrollSidebarTemplate,
  },
  {
    code: 'CRM',
    name: 'CRM',
    description: 'Customer relationship management, leads, pipeline, and sales activity tracking.',
    sortOrder: 30,
    moduleCodes: collectModuleCodes(CrmSidebarTemplate),
    sidebar: CrmSidebarTemplate,
  },
  {
    code: 'ACCOUNTING',
    name: 'Accounting',
    description: 'Accounting modules and workflows.',
    sortOrder: 100,
    moduleCodes: collectModuleCodes(AccountingSidebarTemplate),
    sidebar: AccountingSidebarTemplate,
  },
  {
    code: 'ACCOUNTING_AND_INVENTORY',
    name: 'Accounting and Inventory',
    description: 'Accounting with trading, inventory, sales, and purchasing workflows.',
    sortOrder: 110,
    moduleCodes: BooksPlanModuleCodes,
    sidebar: AccountingAndInventorySidebarTemplate,
  },
] as const;

export function collectModuleCodes(items: readonly ModuleSystemSidebarSeedItem[]) {
  const moduleCodes = new Set<string>();
  const visit = (item: ModuleSystemSidebarSeedItem) => {
    if (item.itemType === 'LINK') {
      moduleCodes.add(item.code);
      return;
    }
    item.children.forEach(visit);
  };
  items.forEach(visit);
  return Array.from(moduleCodes);
}

export type { ModuleSystemSidebarSeedItem };
