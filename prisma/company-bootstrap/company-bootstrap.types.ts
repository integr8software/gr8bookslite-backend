import type { Prisma as CorePrisma } from '#gr8neo/prisma/core';
import type { Prisma as BooksPrisma } from '#gr8neo/prisma/books';

export type BootstrapTransaction = CorePrisma.TransactionClient & BooksPrisma.TransactionClient;

export type CompanyBootstrapStatus = 'ok' | 'missing' | 'warning' | 'error';

export type CompanyBootstrapInspection = {
  status: CompanyBootstrapStatus;
  summary: string;
  actions: string[];
  details?: Record<string, unknown>;
};

export type CompanyBootstrapBackup = {
  key: string;
  data: unknown;
};

export type CompanyBootstrapHandler = {
  key: string;
  label: string;
  inspect(
    companyId: number,
    tx: BootstrapTransaction,
  ): Promise<CompanyBootstrapInspection>;
  backup?(
    companyId: number,
    tx: BootstrapTransaction,
  ): Promise<CompanyBootstrapBackup>;
  apply?(companyId: number, tx: BootstrapTransaction): Promise<void>;
};
