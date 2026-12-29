import { AccountNature, BankAccountType, ChartAccountLevel, ChartAccountStatus, ChartAccountType, PartyClassification } from '#gr8neo/prisma/books';

export const WorkbookSheetKinds = ['CHART_OF_ACCOUNTS', 'BANK_ACCOUNTS', 'PARTIES', 'RECORDS', 'UNUSED'] as const;
export type WorkbookSheetKind = (typeof WorkbookSheetKinds)[number];

const YesNo = ['Yes', 'No'];
const Statuses = Object.values(ChartAccountStatus);

type FieldSpec = { label: string; aliases?: string[]; values?: readonly string[] };

/** Our fields per sheet kind. `values` lists the only values a file value may be mapped to. */
export const WorkbookFields: Record<Exclude<WorkbookSheetKind, 'UNUSED'>, Record<string, FieldSpec>> = {
  CHART_OF_ACCOUNTS: {
    accountCode: { label: 'Account Code', aliases: ['code', 'accountno', 'accountnumber', 'acctcode'] },
    accountTitle: { label: 'Account Title', aliases: ['title', 'accountname', 'description'] },
    parentAccountCode: { label: 'Parent Account Code', aliases: ['parentcode', 'parent'] },
    accountLevel: { label: 'Account Level', aliases: ['level'], values: Object.values(ChartAccountLevel) },
    accountType: { label: 'Account Type', values: Object.values(ChartAccountType) },
    accountNature: { label: 'Account Nature', aliases: ['nature', 'normalbalance'], values: Object.values(AccountNature) },
    statementSection: { label: 'Statement Section' },
    reportAlias: { label: 'Report Alias', aliases: ['alias', 'reportalias'] },
    isPostingAccount: { label: 'Posting Account', aliases: ['posting'], values: YesNo },
    contraAccount: { label: 'Contra Account', aliases: ['contra'], values: YesNo },
    showTotal: { label: 'Show Total', values: YesNo },
    status: { label: 'Status', values: Statuses },
  },
  BANK_ACCOUNTS: {
    bankName: { label: 'Bank Name', aliases: ['bank'] },
    branch: { label: 'Branch' },
    accountNumber: { label: 'Account Number', aliases: ['accountno'] },
    accountName: { label: 'Account Name' },
    accountType: { label: 'Account Type', aliases: ['type'], values: Object.values(BankAccountType) },
    seriesStart: { label: 'Series Start' },
    seriesEnd: { label: 'Series End' },
    seriesDigits: { label: 'Series Digits' },
    accountCode: { label: 'Account Code', aliases: ['coacode', 'glcode'] },
    currencyCode: { label: 'Currency', aliases: ['currencycode'] },
    status: { label: 'Status', values: Statuses },
  },
  PARTIES: {
    partyCodeNo: { label: 'Party Code', aliases: ['code', 'partycodeno'] },
    classification: { label: 'Classification', values: Object.values(PartyClassification) },
    partyEntityType: { label: 'Entity Type' },
    partyName: { label: 'Party Name', aliases: ['name', 'registeredname'] },
    tradeName: { label: 'Trade Name' },
    firstName: { label: 'First Name' },
    middleName: { label: 'Middle Name' },
    lastName: { label: 'Last Name' },
    tin: { label: 'TIN', aliases: ['tinno'] },
    address: { label: 'Address' },
    contactPerson: { label: 'Contact Person' },
    email: { label: 'Email', aliases: ['contactemail'] },
    contactNo: { label: 'Contact No', aliases: ['contactcellphone', 'mobile', 'cellphone'] },
    landline: { label: 'Landline', aliases: ['contacttelephone', 'telephone'] },
    isVendor: { label: 'Is Vendor', aliases: ['vendor', 'supplier'], values: YesNo },
    isCustomer: { label: 'Is Customer', aliases: ['customer'], values: YesNo },
    isEmployee: { label: 'Is Employee', aliases: ['employee'], values: YesNo },
    isMember: { label: 'Is Member', aliases: ['member'], values: YesNo },
    status: { label: 'Status', values: Statuses },
  },
  RECORDS: {
    name: { label: 'Name', aliases: ['recordname', 'description'] },
    accountCode: { label: 'Account Code', aliases: ['code', 'coacode'] },
  },
};

/** Fields a sheet needs before it can be used. */
const RequiredFields: Record<Exclude<WorkbookSheetKind, 'UNUSED'>, string[]> = {
  CHART_OF_ACCOUNTS: ['accountCode', 'accountTitle'],
  BANK_ACCOUNTS: ['bankName', 'accountCode'],
  PARTIES: ['partyName'],
  RECORDS: ['name'],
};

export type WorkbookSheetSample = { name: string; headers: string[]; sampleRows: string[][]; distinctValues: Record<string, string[]> };

export type WorkbookSheetMapping = {
  name: string;
  kind: WorkbookSheetKind;
  columns: Record<string, string>;
  values: Record<string, Record<string, string>>;
};

export type WorkbookAnalysis = { source: 'AI' | 'HEADERS'; sheets: WorkbookSheetMapping[] };

export const WorkbookMappingAiPrompt = `You map the sheets of a company's Excel workbook to accounting software fields.
You receive "sheets" (name, headers, sampleRows, distinctValues per header) and "fields" (per sheet kind: field name, label, allowed values).
For each sheet return its kind: CHART_OF_ACCOUNTS, BANK_ACCOUNTS, PARTIES (suppliers, customers, employees, members), RECORDS
(a list of expense or income items such as disbursement types, collection types or services) or UNUSED.
Map each field to the one header that holds it ("columns"), and for fields with allowed values map every distinct file value to one allowed value ("values").
Return JSON only: {"sheets":[{"name":"<sheet name>","kind":"<kind>","columns":{"<field>":"<header>"},"values":{"<field>":{"<file value>":"<allowed value>"}}}]}
Rules: use only headers and values from the input. Skip a field when no header clearly holds it.
For a chart of accounts, prefer the header whose values name the account type (assets, liabilities, equity, revenue or income, expenses) for accountType,
map header values that mark grouping or posting rows to isPostingAccount, and map a header to parentAccountCode only when it holds parent codes.
Map accountLevel to a header whose values name hierarchy levels (for example "Account Type", "Account Sub Type", "Category", "Main Account",
"Sub Account"), mapping the top level to MAJOR, posting accounts to SPECIFIC and the levels between, top-down, to SUB1, SUB2 and SUB3.
Map statementSection to a header whose values name a financial statement (Balance Sheet, Income Statement); never use it for accountType.
For parties, map headers that flag vendor, customer, employee or member to isVendor, isCustomer, isEmployee and isMember (1 or true means Yes).`;

export type AiWorkbookAnswer = {
  sheets?: Array<{ name?: string; kind?: string; columns?: Record<string, unknown>; values?: Record<string, Record<string, unknown>> }>;
};

const StatementValue = /^(balance sheet|income statement|profit (and|&) loss|statement of financial position|statement of comprehensive income)$/i;

export const normalizeHeader = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Keeps only kinds, fields, headers and values that exist; a sheet missing its required fields becomes UNUSED. */
export function sanitizeWorkbookMapping(answer: AiWorkbookAnswer, samples: WorkbookSheetSample[]): WorkbookSheetMapping[] {
  return samples.map((sample) => {
    const suggested = answer.sheets?.find((sheet) => sheet.name === sample.name);
    const kind = WorkbookSheetKinds.find((item) => item === suggested?.kind) ?? 'UNUSED';
    return completeMapping(sample, kind, suggested?.columns ?? {}, suggested?.values ?? {});
  });
}

/** Without AI: a sheet's kind and columns come from header names that match our labels or aliases. */
export function mapWorkbookByHeaders(samples: WorkbookSheetSample[]): WorkbookSheetMapping[] {
  return samples.map((sample) => {
    const candidates = (Object.keys(WorkbookFields) as Array<keyof typeof WorkbookFields>).map((kind) => {
      const columns = matchHeaders(sample.headers, WorkbookFields[kind]);
      return { kind, columns, matched: Object.keys(columns).length };
    });
    const best = candidates
      .filter((candidate) => RequiredFields[candidate.kind].every((field) => candidate.columns[field]))
      .sort((a, b) => b.matched - a.matched)[0];
    // Old-system exports name the statement column "AccountType" (Balance Sheet, Income Statement) and keep the type in "Type".
    const typeHeader = best?.kind === 'CHART_OF_ACCOUNTS' ? best.columns.accountType : undefined;
    const typeValues = typeHeader ? (sample.distinctValues[typeHeader] ?? []).filter(Boolean) : [];
    if (typeHeader && typeValues.length > 0 && typeValues.every((value) => StatementValue.test(value))) {
      best.columns.statementSection ??= typeHeader;
      const other = sample.headers.find((header) => normalizeHeader(header) === 'type');
      if (other) best.columns.accountType = other;
      else delete best.columns.accountType;
    }
    return best ? completeMapping(sample, best.kind, best.columns, {}) : { name: sample.name, kind: 'UNUSED', columns: {}, values: {} };
  });
}

function matchHeaders(headers: string[], fields: Record<string, FieldSpec>) {
  const columns: Record<string, string> = {};
  for (const [field, spec] of Object.entries(fields)) {
    const names = [spec.label, field, ...(spec.aliases ?? [])].map(normalizeHeader);
    const header = headers.find((item) => names.includes(normalizeHeader(item)) && !Object.values(columns).includes(item));
    if (header) columns[field] = header;
  }
  return columns;
}

function completeMapping(
  sample: WorkbookSheetSample,
  kind: WorkbookSheetKind,
  rawColumns: Record<string, unknown>,
  rawValues: Record<string, Record<string, unknown>>,
): WorkbookSheetMapping {
  if (kind === 'UNUSED') return { name: sample.name, kind, columns: {}, values: {} };
  const fields = WorkbookFields[kind];
  const columns: Record<string, string> = {};
  const values: Record<string, Record<string, string>> = {};

  for (const [field, spec] of Object.entries(fields)) {
    const header = rawColumns[field];
    // One column feeds one field: an AI answer mapping "Code" to both code and parent makes every row its own parent.
    if (typeof header !== 'string' || !sample.headers.includes(header) || Object.values(columns).includes(header)) continue;
    columns[field] = header;
    if (!spec.values) continue;
    const known = new Set(sample.distinctValues[header] ?? []);
    const fieldValues = Object.entries(rawValues[field] ?? {}).filter(
      (entry): entry is [string, string] => known.has(entry[0]) && typeof entry[1] === 'string' && spec.values!.includes(entry[1]),
    );
    if (fieldValues.length > 0) values[field] = Object.fromEntries(fieldValues);
  }

  if (!RequiredFields[kind].every((field) => columns[field])) return { name: sample.name, kind: 'UNUSED', columns: {}, values: {} };
  return { name: sample.name, kind, columns, values };
}

/** What the AI is told about our fields. */
export const workbookFieldCatalog = () =>
  Object.fromEntries(
    Object.entries(WorkbookFields).map(([kind, fields]) => [
      kind,
      Object.entries(fields).map(([field, spec]) => ({ field, label: spec.label, ...(spec.values ? { allowed: spec.values } : {}) })),
    ]),
  );
