import { ModuleCategory } from '#gr8neo/prisma/core';

export type ModuleCatalogPermission = {
  code: string;
  name: string;
};

export type ModuleCatalogEntry = {
  code: string;
  name: string;
  icon?: string;
  type?: string[];
  category?: ModuleCategory;
  system?: string;
  /**
   * Permission rows owned by this module besides its primary permission (same code as
   * the module). They are assigned independently and never open module navigation.
   */
  extraPermissions?: ModuleCatalogPermission[];
  /**
   * The module only keys a transaction number sequence (for example one of several document types
   * inside one transaction module). It gets no permission row and no navigation; access comes from
   * the owning module.
   */
  numberingOnly?: boolean;
};

const Dashboard = ['dashboard'];
const Maintenance = ['maintenance'];
const MaintenanceRegistry = ['maintenance', 'registry'];
const Transaction = ['transaction'];
const TransactionRegistry = ['transaction', 'registry'];
const NumberingRegistry = ['registry'];
const ReportModule = ['report'];

export const ModuleCatalog: ModuleCatalogEntry[] = [
  {
    code: 'DO',
    name: 'Dashboard',
    icon: 'dashboard',
    type: Dashboard,
  },
  { code: 'FRPT', name: 'Financial Reports', icon: 'fileCheck', type: ReportModule },
  { code: 'ABJ', name: 'Accounting Books & Journals', icon: 'journal', type: ReportModule },
  { code: 'RCOL', name: 'Receivables & Collections', icon: 'receipt', type: ReportModule },
  { code: 'PDIS', name: 'Payables & Disbursements', icon: 'payable', type: ReportModule },
  { code: 'CFR', name: 'Cash & Fund Reports', icon: 'cashOut', type: ReportModule },
  { code: 'SREP', name: 'Sales Reports', icon: 'sales', type: ReportModule },
  { code: 'PREP', name: 'Purchasing Reports', icon: 'purchasing', type: ReportModule },
  { code: 'IREP', name: 'Inventory Reports', icon: 'inventory', type: ReportModule },
  { code: 'RREG', name: 'Registers', icon: 'receipt', type: ReportModule },
  { code: 'TAXR', name: 'Tax & BIR Reports', icon: 'fileCheck', type: ReportModule },
  { code: 'AMR', name: 'Audit & Management Reports', icon: 'activity', type: ReportModule },
  {
    code: 'COA',
    name: 'Chart of Accounts',
    icon: 'scale',
    type: Maintenance,
  },
  {
    code: 'DFA',
    name: 'Default Accounts',
    icon: 'fileCog',
    type: Maintenance,
  },
  {
    code: 'DTM',
    name: 'Disbursement Types',
    icon: 'fileCog',
    type: Maintenance,
  },
  {
    code: 'CATM',
    name: 'Cash Advance Types',
    icon: 'cashOut',
    type: MaintenanceRegistry,
  },
  {
    code: 'FUND',
    name: 'Funds',
    icon: 'cashOut',
    // 'transaction' lists it in Approval Management: its rules approve Existing Fund openings.
    type: ['maintenance', 'transaction', 'registry'],
  },
  {
    code: 'CTM',
    name: 'Collection Types',
    icon: 'receipt',
    type: Maintenance,
  },
  {
    code: 'BM',
    name: 'Bank Accounts',
    icon: 'bank',
    type: Maintenance,
  },
  {
    code: 'CDM',
    name: 'Credit & Debit Types',
    icon: 'receipt',
    type: Maintenance,
  },
  {
    code: 'SM',
    name: 'Services',
    icon: 'receipt',
    type: Maintenance,
  },
  {
    code: 'PM',
    name: 'Parties',
    icon: 'users',
    type: MaintenanceRegistry,
  },
  {
    code: 'PJM',
    name: 'Projects',
    icon: 'folder',
    type: MaintenanceRegistry,
  },
  {
    code: 'I',
    name: 'Items',
    icon: 'package',
    type: MaintenanceRegistry,
  },
  {
    code: 'IB',
    name: 'Item Bundles',
    icon: 'packageCheck',
    type: Maintenance,
  },
  {
    code: 'IC',
    name: 'Item Categories',
    icon: 'tags',
    type: Maintenance,
  },
  {
    code: 'IV',
    name: 'Item Variations',
    icon: 'clipboard',
    type: Maintenance,
  },
  {
    code: 'UOM',
    name: 'Units of Measurement',
    icon: 'ruler',
    type: Maintenance,
  },
  {
    code: 'IPR',
    name: 'Item Promotions',
    icon: 'promotion',
    type: Maintenance,
  },
  {
    code: 'PLS',
    name: 'Item Price Lists',
    icon: 'tags',
    type: Maintenance,
  },
  {
    code: 'WM',
    name: 'Warehouses',
    icon: 'warehouse',
    type: MaintenanceRegistry,
  },
  {
    code: 'WA',
    name: 'Warehouse Access',
    icon: 'shieldCheck',
    type: Maintenance,
  },
  {
    code: 'WS',
    name: 'Warehouse Storage',
    icon: 'mapPin',
    type: Maintenance,
  },
  {
    code: 'WSI',
    name: 'Warehouse Inventory Stock',
    icon: 'search',
    type: Maintenance,
  },
  {
    code: 'WT',
    name: 'Warehouse Inventory Transfer',
    icon: 'arrowRightLeft',
    type: Maintenance,
  },
  {
    code: 'DVE',
    name: 'Delivery Vehicles',
    icon: 'inventory',
    type: MaintenanceRegistry,
  },
  {
    code: 'DVT',
    name: 'Vehicle Types',
    icon: 'tags',
    type: Maintenance,
  },
  {
    code: 'DVMR',
    name: 'Vehicle Repair and Maintenance',
    icon: 'maintenance',
    type: TransactionRegistry,
  },
  {
    code: 'DSM',
    name: 'Discounts',
    icon: 'promotion',
    type: Maintenance,
  },
  {
    code: 'TM',
    name: 'Payment Terms',
    icon: 'calendar',
    type: Maintenance,
  },
  {
    code: 'TT',
    name: 'Inventory Transaction Types',
    icon: 'receipt',
    type: Maintenance,
  },
  {
    code: 'PT',
    name: 'Payment Methods',
    icon: 'creditCard',
    type: Maintenance,
  },
  {
    code: 'RC',
    name: 'Responsibility Centers',
    icon: 'target',
    type: Maintenance,
  },
  {
    code: 'OR',
    name: 'Official Receipt',
    icon: 'cashIn',
    type: TransactionRegistry,
  },
  {
    code: 'CR',
    name: 'Collection Receipt',
    icon: 'cashIn',
    type: TransactionRegistry,
  },
  {
    code: 'AR',
    name: 'Acknowledgement Receipt',
    icon: 'cashIn',
    type: TransactionRegistry,
  },
  {
    code: 'PVR',
    name: 'Provisional Receipt',
    icon: 'cashIn',
    type: TransactionRegistry,
  },
  {
    code: 'BR',
    name: 'Bank Reconciliation',
    icon: 'cashIn',
    type: TransactionRegistry,
  },
  {
    code: 'BD',
    name: 'Bank Deposit',
    icon: 'cashIn',
    type: TransactionRegistry,
  },
  {
    code: 'PDCW',
    name: 'Post Dated Check',
    icon: 'cashIn',
    type: TransactionRegistry,
  },
  {
    code: 'CV',
    name: 'Cash Voucher',
    icon: 'cashOut',
    type: TransactionRegistry,
    // One permission grants viewing and saving Cash Voucher settings (Default Cash Account).
    extraPermissions: [{ code: 'CV_SETTINGS', name: 'Cash Voucher Settings' }],
  },
  {
    code: 'DV',
    name: 'Disbursement Voucher',
    icon: 'cashOut',
    type: TransactionRegistry,
  },
  {
    code: 'CCR',
    name: 'Cash and Check Release',
    icon: 'cashOut',
    type: Transaction,
  },
  {
    code: 'CA',
    name: 'Cash Advance',
    icon: 'cashOut',
    type: TransactionRegistry,
    // One permission grants viewing, editing, and saving Cash Advance settings.
    extraPermissions: [{ code: 'CA_SETTINGS', name: 'Cash Advance Settings' }],
  },
  {
    code: 'PCF',
    name: 'Petty Cash Fund',
    icon: 'cashOut',
    type: NumberingRegistry,
    numberingOnly: true,
  },
  {
    code: 'RFF',
    name: 'Revolving Fund Account',
    icon: 'cashOut',
    type: NumberingRegistry,
    numberingOnly: true,
  },
  {
    code: 'PCV',
    name: 'Petty Cash Voucher',
    icon: 'cashOut',
    type: TransactionRegistry,
  },
  {
    code: 'PCR',
    name: 'Petty Cash Replenishment',
    icon: 'cashOut',
    type: TransactionRegistry,
  },
  {
    code: 'PRCS',
    name: 'PCF/RF Count Sheet',
    icon: 'cashOut',
    type: Transaction,
  },
  {
    code: 'PCCS',
    name: 'Petty Cash Count Sheet',
    icon: 'cashOut',
    type: NumberingRegistry,
    numberingOnly: true,
  },
  {
    code: 'RFCS',
    name: 'Revolving Fund Count Sheet',
    icon: 'cashOut',
    type: NumberingRegistry,
    numberingOnly: true,
  },
  {
    code: 'RF',
    name: 'Revolving Fund',
    icon: 'cashOut',
    type: TransactionRegistry,
  },
  {
    code: 'RFR',
    name: 'Revolving Fund Replenishment',
    icon: 'cashOut',
    type: TransactionRegistry,
  },
  {
    code: 'RFP',
    name: 'Request For Payment',
    icon: 'cashOut',
    type: TransactionRegistry,
  },
  {
    code: 'ATS',
    name: 'Advances To Suppliers',
    icon: 'cashOut',
    type: TransactionRegistry,
  },
  {
    code: 'RT',
    name: 'Recurring Transactions',
    icon: 'cashOut',
    type: TransactionRegistry,
  },
  {
    code: 'APV',
    name: 'Accounts Payable Voucher',
    icon: 'payable',
    type: TransactionRegistry,
  },
  {
    code: 'JV',
    name: 'Journal Voucher',
    icon: 'journal',
    type: TransactionRegistry,
  },
  {
    code: 'DM',
    name: 'Debit Memo',
    icon: 'sales',
    type: TransactionRegistry,
  },
  {
    code: 'CM',
    name: 'Credit Memo',
    icon: 'sales',
    type: TransactionRegistry,
  },
  {
    code: 'SQ',
    name: 'Sales Quotation',
    icon: 'sales',
    type: TransactionRegistry,
  },
  {
    code: 'SO',
    name: 'Sales Order',
    icon: 'sales',
    type: TransactionRegistry,
  },
  {
    code: 'SI',
    name: 'Sales Invoice',
    icon: 'sales',
    type: TransactionRegistry,
  },
  {
    code: 'B',
    name: 'Billing',
    icon: 'sales',
    type: TransactionRegistry,
  },
  {
    code: 'BS',
    name: 'Billing Statement',
    icon: 'sales',
    type: TransactionRegistry,
  },
  {
    code: 'BI',
    name: 'Billing Invoice',
    icon: 'sales',
    type: TransactionRegistry,
  },
  {
    code: 'SQS',
    name: 'Service Quotation',
    icon: 'sales',
    type: TransactionRegistry,
  },
  {
    code: 'SVI',
    name: 'Service Invoice',
    icon: 'sales',
    type: TransactionRegistry,
  },
  {
    code: 'CSI',
    name: 'Cash Sales Invoice',
    icon: 'sales',
    type: TransactionRegistry,
  },
  {
    code: 'SJ',
    name: 'Sales Journal',
    icon: 'sales',
    type: TransactionRegistry,
  },
  {
    code: 'SOA',
    name: 'Statement of Account',
    icon: 'sales',
    type: TransactionRegistry,
  },
  {
    code: 'RR',
    name: 'Receiving Report',
    icon: 'inventory',
    type: TransactionRegistry,
  },
  {
    code: 'GR',
    name: 'Goods Receipt',
    icon: 'inventory',
    type: TransactionRegistry,
  },
  {
    code: 'INC',
    name: 'Inventory Count',
    icon: 'inventory',
    type: TransactionRegistry,
  },
  {
    code: 'MR',
    name: 'Material Request',
    icon: 'inventory',
    type: TransactionRegistry,
  },
  {
    code: 'PL',
    name: 'Pick List',
    icon: 'inventory',
    type: TransactionRegistry,
  },
  {
    code: 'GI',
    name: 'Goods Issue',
    icon: 'inventory',
    type: TransactionRegistry,
  },
  {
    code: 'DR',
    name: 'Delivery Receipt',
    icon: 'inventory',
    type: TransactionRegistry,
  },
  {
    code: 'PR',
    name: 'Purchase Request',
    icon: 'purchasing',
    type: TransactionRegistry,
  },
  {
    code: 'CF',
    name: 'Canvass Form',
    icon: 'purchasing',
    type: TransactionRegistry,
  },
  {
    code: 'PO',
    name: 'Purchase Order',
    icon: 'purchasing',
    type: TransactionRegistry,
  },
  {
    code: 'PJ',
    name: 'Purchase Journal',
    icon: 'purchasing',
    type: TransactionRegistry,
  },
  {
    code: 'FA',
    name: 'Fixed Asset',
    icon: 'asset',
    type: TransactionRegistry,
  },
  {
    code: 'BBU',
    name: 'Beginning Balance Uploader',
    icon: 'journal',
    type: TransactionRegistry,
  },
  { code: 'QG', name: 'Query Generator', icon: 'journal', type: ReportModule },
  { code: 'TU', name: 'Transaction Uploader', icon: 'journal', type: TransactionRegistry },
  {
    code: 'U',
    name: 'Users',
    icon: 'users',
    type: Maintenance,
  },
  {
    code: 'UR',
    name: 'User Roles',
    icon: 'users',
    type: Maintenance,
  },
  {
    code: 'AM',
    name: 'Approval Management',
    icon: 'shieldCheck',
    type: Maintenance,
  },
  {
    code: 'AT',
    name: 'Audit Trail',
    icon: 'activity',
    type: Maintenance,
  },
  {
    code: 'TNS',
    name: 'Transaction Number Setup',
    icon: 'receipt',
    type: Maintenance,
  },
  {
    code: 'MCS',
    name: 'Multi Currency Setup',
    icon: 'coins',
    type: Maintenance,
  },
  {
    code: 'FS',
    name: 'Form Signatory',
    icon: 'fileSignature',
    type: Maintenance,
  },
  {
    code: 'CRPT',
    name: 'Customize Report',
    icon: 'fileCog',
    type: Maintenance,
  },
  {
    code: 'FM',
    name: 'Field Management',
    icon: 'listTree',
    type: Maintenance,
  },
  {
    code: 'MS',
    name: 'Module Settings',
    icon: 'settings',
    type: Maintenance,
  },
  {
    code: 'MM',
    name: 'Mail Maintenance',
    icon: 'mail',
    type: Maintenance,
  },
  // Payroll Modules
  { code: 'PRD', name: 'Payroll Dashboard', icon: 'dashboard', type: Dashboard, system: 'PAYROLL' },
  { code: 'ORG', name: 'Organization Setup', icon: 'building', type: Maintenance, system: 'PAYROLL' },
  { code: 'CI', name: 'Company Information', icon: 'fileText', type: Maintenance, system: 'PAYROLL' },
  { code: 'EMP', name: 'Employee Management', icon: 'users', type: MaintenanceRegistry, system: 'PAYROLL' },
  { code: 'ER', name: 'Employee Records', icon: 'userCheck', type: MaintenanceRegistry, system: 'PAYROLL' },
  { code: 'CAL', name: 'Payroll Calendar', icon: 'calendar', type: Maintenance, system: 'PAYROLL' },
  { code: 'PTR', name: 'Payroll & Timekeeping Rules', icon: 'scale', type: Maintenance, system: 'PAYROLL' },
  { code: 'SS', name: 'Schedules & Shifts', icon: 'clock', type: Maintenance, system: 'PAYROLL' },
  { code: 'LT', name: 'Leave Types', icon: 'calendar', type: Maintenance, system: 'PAYROLL' },
  { code: 'HOL', name: 'Holidays', icon: 'calendar', type: Maintenance, system: 'PAYROLL' },
  { code: 'LED', name: 'Ledger Types', icon: 'journal', type: Maintenance, system: 'PAYROLL' },
  { code: 'STAT', name: 'Statutory References', icon: 'fileCheck', type: Maintenance, system: 'PAYROLL' },
  { code: 'BP', name: 'Bank Payments', icon: 'bank', type: Maintenance, system: 'PAYROLL' },
  { code: 'SIG', name: 'Signatories', icon: 'fileSignature', type: Maintenance, system: 'PAYROLL' },
  // CRM Modules
  { code: 'CRMD', name: 'CRM Dashboard', icon: 'dashboard', type: Dashboard, system: 'CRM' },
  { code: 'LEAD', name: 'Leads', icon: 'userPlus', type: TransactionRegistry, system: 'CRM' },
  { code: 'CONT', name: 'Contacts & Accounts', icon: 'users', type: MaintenanceRegistry, system: 'CRM' },
  { code: 'DEAL', name: 'Deals & Pipeline', icon: 'target', type: TransactionRegistry, system: 'CRM' },
  { code: 'ACT', name: 'Activities & Tasks', icon: 'calendar', type: ['transaction'], system: 'CRM' },
  { code: 'CREP', name: 'CRM Reports', icon: 'fileCheck', type: ReportModule, system: 'CRM' },
];
