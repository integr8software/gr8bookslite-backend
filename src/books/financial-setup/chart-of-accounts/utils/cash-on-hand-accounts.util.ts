import { BadRequestException } from '@nestjs/common';
import { ChartAccountStatus, Prisma } from '#gr8neo/prisma/books';
import type { BooksPrismaService } from '../../../../prisma/books-prisma.service';

type Db = Pick<BooksPrismaService['persistence'] | Prisma.TransactionClient, 'companyAccountMapping' | 'chartAccount'>;

export type CashOnHandAccount = { id: bigint; accountCode: string; accountTitle: string };

export async function findCashOnHandPostingAccounts(db: Db, companyId: number): Promise<CashOnHandAccount[]> {
  const mapping = await db.companyAccountMapping.findUnique({
    where: { companyId_moduleCode_accountRole: { companyId, moduleCode: 'BM', accountRole: 'CASH_ON_HAND_PARENT' } },
  });
  const parentId = mapping?.chartAccountId;
  if (!parentId) throw new BadRequestException('Set the Cash on Hand Group account in Default Accounts.');
  const accounts = await db.chartAccount.findMany({
    where: { companyId, deletedAt: null },
    select: { id: true, parentAccountId: true, isPostingAccount: true, status: true, accountCode: true, accountTitle: true },
  });
  const children = new Map<string, bigint[]>();
  const byId = new Map(accounts.map((account) => [account.id.toString(), account]));
  if (byId.get(parentId.toString())?.status !== ChartAccountStatus.ACTIVE) {
    throw new BadRequestException('Cash on Hand account group must be active in Chart of Accounts.');
  }
  for (const account of accounts) {
    const key = account.parentAccountId?.toString();
    if (key) children.set(key, [...(children.get(key) ?? []), account.id]);
  }
  const result: CashOnHandAccount[] = [];
  const stack = [parentId];
  while (stack.length) {
    const id = stack.pop()!;
    const account = byId.get(id.toString());
    if (account?.isPostingAccount && account.status === ChartAccountStatus.ACTIVE) {
      result.push({ id: account.id, accountCode: account.accountCode, accountTitle: account.accountTitle });
    }
    stack.push(...(children.get(id.toString()) ?? []));
  }
  return result.sort((a, b) => a.accountCode.localeCompare(b.accountCode));
}
