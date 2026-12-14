import { ChartAccountStatus } from '#gr8neo/prisma/books';
import { StandardDefaultAccountMappings } from '../../src/books/financial-setup/chart-of-accounts/seed/chart-of-accounts-system-groups.seed';
import { getCorrectedSeedAccountCode, getSystemTagsForMapping } from '../../src/books/financial-setup/chart-of-accounts/seed/chart-of-accounts.seed';
import { accountGroupHasTag, getAccountRoleIssue } from '../../src/books/financial-setup/chart-of-accounts/utils/system-account-groups.util';
import { booksPrisma } from '../../prisma/seeds/prismaClient';
import { runSeedTask } from '../../prisma/scripts/runSeedTask';

// Tag names used before commit aa755fd1 renamed them; older companies still carry these.
const LegacyTagByCurrentTag: Record<string, string> = {
  'Services Revenue Parent': 'Services Maintenance Revenue Parent',
  'Discounts Sales Parent': 'Discount Maintenance Sales Parent',
  'Discounts Purchase Parent': 'Discount Maintenance Purchase Parent',
  'Parties Accounts Receivable Group': 'Party Management Accounts Receivable Group',
  'Parties Accounts Payable Group': 'Party Management Accounts Payable Group',
  'Parties Other Current Liabilities Group': 'Party Management Other Current Liabilities Group',
  'Parties Default Receivable Account': 'Party Management Default Receivable Account',
  'Parties Default Customer Advance Account': 'Party Management Default Customer Advance Account',
  'Parties Default Payable Account': 'Party Management Default Payable Account',
  'Parties Default Vendor Advance Account': 'Party Management Default Vendor Advance Account',
  'Parties Default Employee Advance Account': 'Party Management Default Employee Advance Account',
  'Parties Default Employee Payable Account': 'Party Management Default Employee Payable Account',
};

/**
 * Fills Default Accounts (company_account_mappings) for companies set up before every role was mapped.
 * Existing mappings are kept. Per role: an account with the role's own tag (current or legacy name), else the standard account code.
 */
void runSeedTask('Backfill account role mappings', async () => {
  const companies = await booksPrisma.chartAccount.groupBy({ by: ['companyId'], orderBy: { companyId: 'asc' } });

  for (const { companyId } of companies) {
    const [accounts, mappings] = await Promise.all([
      booksPrisma.chartAccount.findMany({ where: { companyId, status: ChartAccountStatus.ACTIVE, deletedAt: null }, orderBy: { accountCode: 'asc' } }),
      booksPrisma.companyAccountMapping.findMany({ where: { companyId }, select: { moduleCode: true, accountRole: true } }),
    ]);
    const mapped = new Set(mappings.map((mapping) => `${mapping.moduleCode}:${mapping.accountRole}`));
    const created: string[] = [];
    const unresolved: string[] = [];

    for (const role of StandardDefaultAccountMappings) {
      const key = `${role.moduleCode}:${role.accountRole}`;
      if (mapped.has(key)) continue;

      // The role's own tag is the last one in its list (the first ones are shared group tags such as Revenue).
      const roleTag = getSystemTagsForMapping(role.moduleCode, role.accountRole).at(-1);
      const fits = accounts.filter((account) => !getAccountRoleIssue(role, account));
      const account =
        (roleTag && fits.find((candidate) => accountGroupHasTag(candidate.accountGroup, roleTag))) ||
        (roleTag && LegacyTagByCurrentTag[roleTag] && fits.find((candidate) => accountGroupHasTag(candidate.accountGroup, LegacyTagByCurrentTag[roleTag]))) ||
        fits.find((candidate) => candidate.accountCode === getCorrectedSeedAccountCode(role.accountCode));

      if (!account) {
        unresolved.push(`${key} (${role.label})`);
        continue;
      }

      await booksPrisma.companyAccountMapping.create({
        data: { companyId, moduleCode: role.moduleCode, accountRole: role.accountRole, chartAccountId: account.id },
      });
      created.push(`${key} -> ${account.accountCode} ${account.accountTitle}`);
    }

    console.log(`Company ${companyId}: ${created.length} mapping(s) created, ${unresolved.length} unresolved.`);
    created.forEach((line) => console.log(`  + ${line}`));
    unresolved.forEach((line) => console.log(`  ! ${line}: set it in Default Accounts`));
  }
});
