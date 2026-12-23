import {
  AccountingReportLinks,
  AccountingAndInventorySidebarTemplate,
  AccountingSidebarTemplate,
  collectModuleCodes,
  InventoryOnlyModuleCodes,
  ModuleSystemCatalog,
  TradingInventoryReportLinks,
  type ModuleSystemSidebarSeedItem,
} from '../../../../prisma/core/seeds/moduleSystemCatalog';
import { ModuleCatalog } from '../../../../prisma/core/seeds/moduleCatalog';
import { AccountingDefaultRoles, toRolePermissions } from '../../../../prisma/core/seeds/accountingDefaultRoles';

function getSection(template: readonly ModuleSystemSidebarSeedItem[], key: string) {
  return template.find(
    (item): item is Extract<ModuleSystemSidebarSeedItem, { itemType: 'SECTION' | 'CONTAINER' }> => item.itemType !== 'LINK' && item.key === key,
  );
}

function getLinkCodes(items: readonly ModuleSystemSidebarSeedItem[]) {
  return items.flatMap((item) => (item.itemType === 'LINK' ? [item.code] : []));
}

function getTopLevelKeys(items: readonly ModuleSystemSidebarSeedItem[]) {
  return items.map((item) => item.key);
}

describe('module system sidebar catalog', () => {
  it('nests Project Maintenance under Financial Setup without changing availability or preference keys', () => {
    const projectSystemCodes = ['BOOKS', 'ACCOUNTING', 'ACCOUNTING_AND_INVENTORY'];

    for (const system of ModuleSystemCatalog) {
      const projectLinks: { key: string; parentKey: string | undefined }[] = [];
      const visit = (items: readonly ModuleSystemSidebarSeedItem[], parentKey?: string) => {
        for (const item of items) {
          if (item.itemType === 'LINK') {
            if (item.code === 'PJM') projectLinks.push({ key: item.key, parentKey });
          } else {
            visit(item.children, item.key);
          }
        }
      };
      visit(system.sidebar);

      const includesProjects = projectSystemCodes.includes(system.code);
      expect(projectLinks).toEqual(includesProjects ? [{ key: 'project-maintenance', parentKey: 'financial-setup' }] : []);
      expect(system.moduleCodes.includes('PJM')).toBe(includesProjects);
    }
  });

  it('includes Approval Management in both plan-backed sidebar templates', () => {
    expect(getSection(AccountingSidebarTemplate, 'approval-management')).toBeDefined();
    expect(getSection(AccountingAndInventorySidebarTemplate, 'approval-management')).toBeDefined();
    expect(getSection(AccountingAndInventorySidebarTemplate, 'system-administration')).toBeDefined();
  });

  it('keeps both Approval Management links in the module code catalog', () => {
    for (const template of [AccountingSidebarTemplate, AccountingAndInventorySidebarTemplate]) {
      const approvalSection = getSection(template, 'approval-management');

      expect(approvalSection?.children.map((item) => item.key)).toEqual(['system-administration-approval-management']);
      expect(collectModuleCodes(template)).toContain('AM');
    }
  });

  it('limits the Accounting system to accounting, sales and purchasing reports (no inventory reports)', () => {
    const reportSection = getSection(AccountingSidebarTemplate, 'reports-and-analytics');

    expect(getLinkCodes(reportSection?.children ?? [])).toEqual([...getLinkCodes(AccountingReportLinks), 'SREP', 'PREP']);
    expect(getLinkCodes(TradingInventoryReportLinks)).toContain('IREP');
  });

  it('includes Query Generator and Transaction Uploader in the accounting module list, without inventory-only modules', () => {
    const codes = collectModuleCodes(AccountingSidebarTemplate);

    expect(codes).toHaveLength(82);
    expect(codes).toEqual(expect.arrayContaining(['QG', 'TU']));
    expect(codes).toEqual(expect.arrayContaining(['PM', 'PJM', 'I', 'UOM', 'SI', 'SOA', 'DR', 'PR', 'PO', 'PJ']));
    for (const code of InventoryOnlyModuleCodes) expect(codes).not.toContain(code);
    expect(collectModuleCodes(AccountingAndInventorySidebarTemplate)).toHaveLength(103);
  });

  it('lists Delivery Receipt under Sales in Accounting only, and under Inventory in the combined system', () => {
    expect(getSection(AccountingSidebarTemplate, 'inventory')).toBeUndefined();
    expect(getLinkCodes(getSection(AccountingSidebarTemplate, 'sales')?.children ?? []).slice(0, 4)).toEqual(['SQ', 'SO', 'DR', 'SI']);
    expect(getLinkCodes(getSection(AccountingAndInventorySidebarTemplate, 'sales')?.children ?? [])).not.toContain('DR');
    expect(getLinkCodes(getSection(AccountingAndInventorySidebarTemplate, 'inventory')?.children ?? [])).toContain('DR');
  });

  it('seeds accounting default roles only against Accounting modules', () => {
    const accountingCodes = new Set(collectModuleCodes(AccountingSidebarTemplate));

    expect(AccountingDefaultRoles).toHaveLength(17);
    expect(new Set(AccountingDefaultRoles.map((role) => role.code)).size).toBe(17);
    for (const role of AccountingDefaultRoles) {
      for (const [code, flags] of Object.entries(role.access)) {
        expect(accountingCodes.has(code)).toBe(true);
        expect(flags).toMatch(/^V?C?U?X?N?E?$/);
        expect(flags.startsWith('V')).toBe(true);
      }
    }
    expect(Object.keys(AccountingDefaultRoles.find((role) => role.code === 'SUPERADMIN')!.access)).toHaveLength(79);
    const deliveryReceiptAccess = AccountingDefaultRoles.filter((role) => role.access.DR).map((role) => [role.code, role.access.DR]);
    expect(deliveryReceiptAccess).toEqual([
      ['BILL', 'VCUE'],
      ['SUPERADMIN', 'VCUXNE'],
    ]);
    expect(toRolePermissions({ BR: 'VCUE' })).toEqual([
      { moduleCode: 'BR', canView: true, canCreate: true, canUpdate: true, canCancel: false, canUncancel: false, canExport: true },
    ]);
  });

  it('inherits accounting reports and adds trading and inventory reports to the combined system', () => {
    const reportSection = getSection(AccountingAndInventorySidebarTemplate, 'reports-and-analytics');

    expect(getLinkCodes(reportSection?.children ?? [])).toEqual([...getLinkCodes(AccountingReportLinks), ...getLinkCodes(TradingInventoryReportLinks)]);
  });

  it('keeps unique top-level sidebar keys in every system', () => {
    for (const system of ModuleSystemCatalog) {
      expect(new Set(getTopLevelKeys(system.sidebar)).size).toBe(system.sidebar.length);
    }
  });

  it('keeps PCF/RF count sheet and fund code numbering-only modules out of plans and navigation', () => {
    const numberingOnly = ModuleCatalog.filter((module) => module.numberingOnly).map((module) => module.code);
    expect(numberingOnly).toEqual(['PCF', 'RFF', 'PCCS', 'RFCS']);
    expect(ModuleCatalog.find((module) => module.code === 'PRCS')?.type).toEqual(['transaction']);
    // The removed PRFM fund master stays gone; the 2026-11-27 Funds module (FUND) replaces it.
    expect(ModuleCatalog.some((module) => module.code === 'PRFM')).toBe(false);
    for (const system of ModuleSystemCatalog) {
      for (const code of numberingOnly) expect(system.moduleCodes).not.toEqual(expect.arrayContaining([code]));
      expect(collectModuleCodes(system.sidebar)).not.toContain('PRFM');
    }
  });

  it('lists Funds in the accounting financial maintenance sidebar', () => {
    const accounting = ModuleSystemCatalog.find((system) => collectModuleCodes(system.sidebar).includes('PCV'));
    expect(accounting?.moduleCodes).toEqual(expect.arrayContaining(['FUND']));
    expect(collectModuleCodes(accounting!.sidebar)).toContain('FUND');
  });
});
