import {
  AccountingReportLinks,
  AccountingAndInventorySidebarTemplate,
  AccountingSidebarTemplate,
  collectModuleCodes,
  ModuleSystemCatalog,
  TradingInventoryReportLinks,
  type ModuleSystemSidebarSeedItem,
} from '../../../../prisma/core/seeds/moduleSystemCatalog';
import { ModuleCatalog } from '../../../../prisma/core/seeds/moduleCatalog';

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

  it('limits the Accounting system to accounting reports', () => {
    const reportSection = getSection(AccountingSidebarTemplate, 'reports');

    expect(getLinkCodes(reportSection?.children ?? [])).toEqual(getLinkCodes(AccountingReportLinks));
    expect(getLinkCodes(reportSection?.children ?? [])).not.toEqual(expect.arrayContaining(getLinkCodes(TradingInventoryReportLinks)));
  });

  it('inherits accounting reports and adds trading and inventory reports to the combined system', () => {
    const reportSection = getSection(AccountingAndInventorySidebarTemplate, 'reports');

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
    // The removed PRFM fund master stays gone; the 2026-11-27 Fund Maintenance module (FUND) replaces it.
    expect(ModuleCatalog.some((module) => module.code === 'PRFM')).toBe(false);
    for (const system of ModuleSystemCatalog) {
      for (const code of numberingOnly) expect(system.moduleCodes).not.toEqual(expect.arrayContaining([code]));
      expect(collectModuleCodes(system.sidebar)).not.toContain('PRFM');
    }
  });

  it('lists Fund Maintenance in the accounting financial maintenance sidebar', () => {
    const accounting = ModuleSystemCatalog.find((system) => collectModuleCodes(system.sidebar).includes('PCV'));
    expect(accounting?.moduleCodes).toEqual(expect.arrayContaining(['FUND']));
    expect(collectModuleCodes(accounting!.sidebar)).toContain('FUND');
  });
});
