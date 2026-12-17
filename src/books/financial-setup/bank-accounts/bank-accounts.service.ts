import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { ChartAccountStatus, Prisma } from '#gr8neo/prisma/books';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { MaintenanceTransactionOptions } from '../../../common/constants/transaction.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { cleanCurrencyCode } from '../../../common/utils/string-normalization.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { ChartAccountBankSyncService } from '../chart-of-accounts/services/chart-account-bank-sync.service';
import { CreateBankAccountDto } from './dto/create-bank-account.dto';
import { GetBankAccountListQueryDto } from './dto/get-bank-account-list-query.dto';
import { ImportBankAccountsDto } from './dto/import-bank-accounts.dto';
import { UpdateBankAccountStatusDto } from './dto/update-bank-account-status.dto';
import { UpdateBankAccountDto } from './dto/update-bank-account.dto';
import { mapBankAccountsWithAuditUsers } from './mappers/bank-account.mapper';
import { BankAccountInclude } from './prisma/bank-account.include';
import { BankAccountsSupportService } from './services/bank-accounts-support.service';
import {
  buildBankAccountListWhere,
  buildBankAccountOrderBy,
  ensureAtMostOneDefaultImportedBank,
  ensureNoDuplicateImportedBankAccounts,
  resolveBankAccountName,
  toBankAccountDtoLike,
  toCreateBankAccountData,
  toUpdateBankAccountData,
  validateBankInput,
} from './utils/bank-account-data.util';

import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction, getModulePermissions } from '../../../common/utils/module-permissions.util';
import { throwConflictOnPrismaUniqueError } from '../../../common/utils/prisma-error.util';

@Injectable()
export class BankAccountsService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly chartAccountBankSyncService: ChartAccountBankSyncService,
    private readonly support: BankAccountsSupportService,
  ) {}

  async findAll(user: AuthUser, query: GetBankAccountListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'BM', PermissionAction.VIEW, 'You do not have permission to manage bank accounts records.');

    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const skip = (page - 1) * limit;
    const where = buildBankAccountListWhere(companyId, query);
    const orderBy = buildBankAccountOrderBy(query);

    const [bankAccounts, total, statistics] = await Promise.all([
      this.prisma.bankAccount.findMany({
        where,
        include: BankAccountInclude,
        orderBy,
        skip,
        take: limit,
      }),
      this.prisma.bankAccount.count({ where }),
      this.support.getStatistics(companyId),
    ]);

    return {
      bankAccounts: await mapBankAccountsWithAuditUsers(this.core, bankAccounts),
      statistics,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      permissions: getModulePermissions(user, companyId, 'BM', { includeImport: true }),
    };
  }

  async findOptions(user: AuthUser, query: GetBankAccountListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const search = query.search?.trim();
    const currencyCode = query.currencyCode ? cleanCurrencyCode(query.currencyCode) : undefined;

    const banks = await this.prisma.bankAccount.findMany({
      where: {
        companyId,
        status: ChartAccountStatus.ACTIVE,
        ...(currencyCode ? { currencyCode: { equals: currencyCode, mode: 'insensitive' } } : {}),
        ...(search
          ? {
              OR: [
                { bankName: { contains: search, mode: 'insensitive' } },
                { branch: { contains: search, mode: 'insensitive' } },
                { accountName: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        bankName: true,
        accountName: true,
        accountNumber: true,
        currencyCode: true,
        status: true,
      },
      orderBy: [{ bankName: 'asc' }, { accountName: 'asc' }, { id: 'asc' }],
    });

    return {
      banks: banks.map((bank) => ({
        id: bank.id.toString(),
        bankName: bank.bankName,
        accountName: bank.accountName,
        maskedAccountNumber: this.maskAccountNumber(bank.accountNumber),
        currencyCode: bank.currencyCode,
        status: bank.status,
      })),
    };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'BM', PermissionAction.VIEW, 'You do not have permission to manage bank accounts records.');
    const bankAccount = await this.support.findBankAccountOrThrow(companyId, parsePositiveBigIntId(id));

    return {
      bankAccount: (await mapBankAccountsWithAuditUsers(this.core, [bankAccount]))[0],
      permissions: getModulePermissions(user, companyId, 'BM', { includeImport: true }),
    };
  }

  async create(user: AuthUser, dto: CreateBankAccountDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'BM', PermissionAction.CREATE, 'You do not have permission to manage bank accounts records.');
    validateBankInput(dto);
    const [currencyExchangeRate] = await this.support.resolveExchangeRates(companyId, [dto]);

    try {
      const bankAccount = await this.prisma.$transaction(async (tx) => {
        const chartAccount = await this.support.findLinkableChartAccountOrThrow(companyId, dto, tx);
        const accountName = resolveBankAccountName(dto);
        const requestedStatus = dto.status ?? ChartAccountStatus.ACTIVE;
        await this.support.ensureBankAccountAvailable(companyId, dto);

        if (dto.isDefault === true) {
          await tx.bankAccount.updateMany({
            where: { companyId, isDefault: true },
            data: { isDefault: false },
          });
        }

        const bankAccount = await tx.bankAccount.create({
          data: {
            companyId,
            coaId: chartAccount.id,
            ...toCreateBankAccountData(dto, accountName),
            currencyExchangeRate,
            status: ChartAccountStatus.INACTIVE,
            createdByUserId: user.id,
          },
          include: BankAccountInclude,
        });

        if (requestedStatus !== ChartAccountStatus.ACTIVE) {
          return bankAccount;
        }

        await this.chartAccountBankSyncService.validateLinkedPairOrThrow({
          companyId,
          bankAccount,
          chartAccount,
          tx,
        });

        return tx.bankAccount.update({
          where: { id: bankAccount.id },
          data: { status: ChartAccountStatus.ACTIVE },
          include: BankAccountInclude,
        });
      }, MaintenanceTransactionOptions);

      return {
        message: 'Bank account created successfully.',
        bankAccount: (await mapBankAccountsWithAuditUsers(this.core, [bankAccount]))[0],
      };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'This bank accounts record already exists.');
      throw error;
    }
  }

  async importBankAccounts(user: AuthUser, dto: ImportBankAccountsDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'BM', PermissionAction.CREATE, 'You do not have permission to manage bank accounts records.');

    dto.banks.forEach((bank) => validateBankInput(bank, { allowBlankSeries: true }));
    ensureNoDuplicateImportedBankAccounts(dto.banks);
    ensureAtMostOneDefaultImportedBank(dto.banks);
    await this.support.ensureImportedBankAccountsAvailable(companyId, dto.banks);
    const exchangeRates = await this.support.resolveExchangeRates(companyId, dto.banks);

    try {
      const bankAccounts = await this.prisma.$transaction(async (tx) => {
        if (dto.banks.some((bank) => bank.isDefault === true)) {
          await tx.bankAccount.updateMany({
            where: { companyId, isDefault: true },
            data: { isDefault: false },
          });
        }

        const createdBankAccountIds: bigint[] = [];

        for (const [index, bank] of dto.banks.entries()) {
          const chartAccount = await this.support.findLinkableChartAccountOrThrow(companyId, bank, tx);
          const accountName = resolveBankAccountName(bank);
          const requestedStatus = bank.status ?? ChartAccountStatus.ACTIVE;
          const bankAccount = await tx.bankAccount.create({
            data: {
              companyId,
              coaId: chartAccount.id,
              ...toCreateBankAccountData(bank, accountName),
              currencyExchangeRate: exchangeRates[index],
              status: ChartAccountStatus.INACTIVE,
              createdByUserId: user.id,
            },
            include: BankAccountInclude,
          });

          if (requestedStatus === ChartAccountStatus.ACTIVE) {
            await this.chartAccountBankSyncService.validateLinkedPairOrThrow({
              companyId,
              bankAccount,
              chartAccount,
              tx,
            });

            await tx.bankAccount.update({
              where: { id: bankAccount.id },
              data: { status: ChartAccountStatus.ACTIVE },
            });
          }

          createdBankAccountIds.push(bankAccount.id);
        }

        return tx.bankAccount.findMany({
          where: { id: { in: createdBankAccountIds } },
          include: BankAccountInclude,
          orderBy: [{ bankName: 'asc' }, { id: 'asc' }],
        });
      }, MaintenanceTransactionOptions);

      return {
        message: `${bankAccounts.length} bank account${bankAccounts.length === 1 ? '' : 's'} imported successfully.`,
        bankAccounts: await mapBankAccountsWithAuditUsers(this.core, bankAccounts),
      };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'This bank accounts record already exists.');
      throw error;
    }
  }
  async update(user: AuthUser, id: string, dto: UpdateBankAccountDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'BM', PermissionAction.UPDATE, 'You do not have permission to manage bank accounts records.');
    const bankAccountId = parsePositiveBigIntId(id);
    const currentBankAccount = await this.support.findBankAccountOrThrow(companyId, bankAccountId);

    const nextDto = { ...toBankAccountDtoLike(currentBankAccount), ...dto };
    const nextAccountName = resolveBankAccountName(nextDto);
    validateBankInput(nextDto);
    // Check the merged values: a branch-only change can still collide with another bank.
    await this.support.ensureBankAccountAvailable(companyId, nextDto, bankAccountId);
    const [currencyExchangeRate] = await this.support.resolveExchangeRates(companyId, [nextDto]);

    try {
      const bankAccount = await this.prisma.$transaction(async (tx) => {
        const nextChartAccount = dto.coaId || dto.accountCode ? await this.support.findLinkableChartAccountOrThrow(companyId, dto, tx) : null;

        if (dto.isDefault === true) {
          await tx.bankAccount.updateMany({
            where: { companyId, id: { not: bankAccountId }, isDefault: true },
            data: { isDefault: false },
          });
        }

        const refreshedBankAccount = await tx.bankAccount.update({
          where: { id: bankAccountId },
          data: {
            ...toUpdateBankAccountData(dto, nextAccountName),
            currencyExchangeRate,
            ...(nextChartAccount ? { coa: { connect: { id: nextChartAccount.id } } } : {}),
            updatedByUserId: user.id,
          },
          include: BankAccountInclude,
        });

        if (refreshedBankAccount.status === ChartAccountStatus.ACTIVE) {
          await this.chartAccountBankSyncService.validateLinkedPairOrThrow({
            companyId,
            bankAccount: refreshedBankAccount,
            chartAccount: refreshedBankAccount.coa,
            tx,
          });
        }

        return refreshedBankAccount;
      }, MaintenanceTransactionOptions);

      return {
        message: 'Bank account updated successfully.',
        bankAccount: (await mapBankAccountsWithAuditUsers(this.core, [bankAccount]))[0],
      };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'This bank accounts record already exists.');
      throw error;
    }
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdateBankAccountStatusDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'BM', PermissionAction.UPDATE, 'You do not have permission to manage bank accounts records.');
    const bankAccountId = parsePositiveBigIntId(id);
    const currentBankAccount = await this.support.findBankAccountOrThrow(companyId, bankAccountId);

    const bankAccount = await this.prisma.$transaction(async (tx) => {
      if (dto.status === ChartAccountStatus.ACTIVE) {
        await this.chartAccountBankSyncService.validateLinkedPairOrThrow({
          companyId,
          bankAccount: currentBankAccount,
          chartAccount: currentBankAccount.coa,
          tx,
        });
      }

      return tx.bankAccount.update({
        where: { id: bankAccountId },
        data: {
          status: dto.status,
          updatedByUserId: user.id,
        },
        include: BankAccountInclude,
      });
    }, MaintenanceTransactionOptions);

    return {
      message: dto.status === ChartAccountStatus.ACTIVE ? 'Bank account activated successfully.' : 'Bank account inactivated successfully.',
      bankAccount: (await mapBankAccountsWithAuditUsers(this.core, [bankAccount]))[0],
    };
  }

  private maskAccountNumber(accountNumber: string) {
    const trimmed = accountNumber.trim();
    if (trimmed.length <= 4) {
      return trimmed ? '*'.repeat(trimmed.length) : '';
    }

    return `${'*'.repeat(Math.max(0, trimmed.length - 4))}${trimmed.slice(-4)}`;
  }
}

type BankCheckDocument = 'CR' | 'AR' | 'OR' | 'PVR' | 'CV' | 'DV';

function bankCheckNumberKey(checkNo: string): string {
  const value = checkNo.trim();
  return /^\d+$/.test(value) ? String(BigInt(value)) : value.toLowerCase();
}

export async function assertBankCheckNumbersAvailable(
  tx: Prisma.TransactionClient,
  input: { companyId: number; bankId: bigint; checkNumbers: string[]; document: BankCheckDocument; documentId?: bigint },
) {
  const requested = new Map<string, string>();
  for (const number of input.checkNumbers) {
    if (!number.trim()) continue;
    const key = bankCheckNumberKey(number);
    if (requested.has(key)) throw new ConflictException(`Check No. ${number.trim()} is repeated in this transaction.`);
    requested.set(key, number.trim());
  }
  if (!requested.size) return;

  // Serialize check-number validation for this bank until the surrounding transaction commits.
  // Adding zero locks the bank row without changing its series or audit fields.
  const locked = await tx.bankAccount.updateMany({
    where: { id: input.bankId, companyId: input.companyId },
    data: { seriesDigits: { increment: 0 } },
  });
  if (!locked.count) throw new BadRequestException('Selected bank account was not found.');
  const bank = await tx.bankAccount.findFirst({
    where: { id: input.bankId, companyId: input.companyId },
    select: { coa: { select: { id: true, accountCode: true } } },
  });
  if (!bank) throw new BadRequestException('Selected bank account was not found.');

  const exclude = (document: BankCheckDocument) => (document === input.document && input.documentId ? { id: { not: input.documentId } } : {});
  // Receipts hold the payer's checks deposited to this bank; CV/DV hold checks this bank issues.
  // They are different check series, so each side is compared only with its own documents.
  const isIssuedCheck = input.document === 'CV' || input.document === 'DV';
  const receiptSelect = { transactionNo: true, details: { select: { checkNo: true } } } as const;
  const [collection, acknowledgement, official, provisional, cashVouchers, disbursementVouchers] = await Promise.all([
    isIssuedCheck
      ? []
      : tx.collectionReceipt.findMany({ where: { companyId: input.companyId, fromBankId: input.bankId, ...exclude('CR') }, select: receiptSelect }),
    isIssuedCheck
      ? []
      : tx.acknowledgementReceipt.findMany({ where: { companyId: input.companyId, fromBankId: input.bankId, ...exclude('AR') }, select: receiptSelect }),
    isIssuedCheck
      ? []
      : tx.officialReceipt.findMany({ where: { companyId: input.companyId, fromBankId: input.bankId, ...exclude('OR') }, select: receiptSelect }),
    isIssuedCheck
      ? []
      : tx.provisionalReceipt.findMany({ where: { companyId: input.companyId, fromBankId: input.bankId, ...exclude('PVR') }, select: receiptSelect }),
    isIssuedCheck
      ? tx.cashVoucher.findMany({ where: { companyId: input.companyId, creditAccountId: bank.coa.id, ...exclude('CV') }, select: receiptSelect })
      : [],
    isIssuedCheck
      ? tx.disbursementVoucher.findMany({
          where: { companyId: input.companyId, paymentDetails: { path: ['bankAccountCode'], equals: bank.coa.accountCode }, ...exclude('DV') },
          select: { transactionNo: true, paymentDetails: true, details: { select: { checkNo: true } } },
        })
      : [],
  ]);

  const assertAvailable = (checkNo: string | null | undefined, document: BankCheckDocument, transactionNo: string) => {
    if (checkNo && requested.has(bankCheckNumberKey(checkNo))) {
      throw new ConflictException(`Check No. ${requested.get(bankCheckNumberKey(checkNo))} is already used for this bank in ${document} ${transactionNo}.`);
    }
  };
  for (const [document, records] of [
    ['CR', collection],
    ['AR', acknowledgement],
    ['OR', official],
    ['PVR', provisional],
  ] as const) {
    for (const record of records) {
      for (const detail of record.details) assertAvailable(detail.checkNo, document, record.transactionNo);
    }
  }
  for (const record of cashVouchers) {
    for (const detail of record.details) assertAvailable(detail.checkNo, 'CV', record.transactionNo);
  }
  for (const [document, records] of [['DV', disbursementVouchers]] as const) {
    for (const record of records) {
      const paymentDetails = record.paymentDetails;
      const headerCheckNo = paymentDetails && typeof paymentDetails === 'object' && !Array.isArray(paymentDetails) ? paymentDetails.checkNo : undefined;
      if (typeof headerCheckNo === 'string') assertAvailable(headerCheckNo, document, record.transactionNo);
      for (const detail of record.details) assertAvailable(detail.checkNo, document, record.transactionNo);
    }
  }
}

export async function assertVoucherBankCheckNumbersAvailable(
  tx: Prisma.TransactionClient,
  input: { companyId: number; paymentDetails: unknown; details: Array<{ checkNo?: string | null }>; document: 'DV'; documentId?: bigint },
) {
  const payment =
    input.paymentDetails && typeof input.paymentDetails === 'object' && !Array.isArray(input.paymentDetails)
      ? (input.paymentDetails as Record<string, unknown>)
      : {};
  const detailCheckNumbers = input.details
    .map((detail) => detail.checkNo)
    .filter((value): value is string => typeof value === 'string' && Boolean(value.trim()));
  const headerCheckNo = typeof payment.checkNo === 'string' ? payment.checkNo.trim() : '';
  const checkNumbers = [
    ...detailCheckNumbers,
    ...(headerCheckNo && !detailCheckNumbers.some((number) => bankCheckNumberKey(number) === bankCheckNumberKey(headerCheckNo)) ? [headerCheckNo] : []),
  ];
  const bankAccountCode = typeof payment.bankAccountCode === 'string' ? payment.bankAccountCode.trim() : '';
  if (!checkNumbers.length || !bankAccountCode) return;
  const bank = await tx.bankAccount.findFirst({
    where: { companyId: input.companyId, coa: { accountCode: bankAccountCode } },
    select: { id: true },
  });
  if (!bank) throw new BadRequestException('Selected bank account was not found.');
  await assertBankCheckNumbersAvailable(tx, {
    companyId: input.companyId,
    bankId: bank.id,
    checkNumbers,
    document: input.document,
    documentId: input.documentId,
  });
}

export type BankCheckSide = 'ISSUED' | 'RECEIVED';

/**
 * Check numbers already used per bank, read from the same documents assertBankCheckNumbersAvailable checks:
 * issued checks come from Cash and Disbursement Vouchers, received checks from the four receipt types.
 * Forms use it to suggest the next free number in a bank's series, so the suggestion matches the save rule.
 */
export async function findUsedBankCheckNumbers(db: Prisma.TransactionClient, input: { companyId: number; side: BankCheckSide }) {
  const banks = await db.bankAccount.findMany({
    where: { companyId: input.companyId },
    select: { id: true, coa: { select: { id: true, accountCode: true } } },
    orderBy: { id: 'asc' },
  });
  const usedByBank = new Map(banks.map((bank) => [bank.id.toString(), new Set<string>()]));
  const add = (bankId: bigint | null | undefined, checkNo: string | null | undefined) => {
    if (bankId === null || bankId === undefined || typeof checkNo !== 'string' || !checkNo.trim()) return;
    usedByBank.get(bankId.toString())?.add(bankCheckNumberKey(checkNo));
  };

  if (input.side === 'RECEIVED') {
    const where = { companyId: input.companyId, fromBankId: { not: null } };
    const select = { fromBankId: true, details: { select: { checkNo: true } } } as const;
    const receipts = await Promise.all([
      db.collectionReceipt.findMany({ where, select }),
      db.acknowledgementReceipt.findMany({ where, select }),
      db.officialReceipt.findMany({ where, select }),
      db.provisionalReceipt.findMany({ where, select }),
    ]);
    for (const receipt of receipts.flat()) {
      for (const detail of receipt.details) add(receipt.fromBankId, detail.checkNo);
    }
  } else if (banks.length) {
    const bankIdByCoaId = new Map(banks.map((bank) => [bank.coa.id.toString(), bank.id]));
    const bankIdByAccountCode = new Map(banks.map((bank) => [bank.coa.accountCode, bank.id]));
    const [cashVouchers, disbursementVouchers] = await Promise.all([
      db.cashVoucher.findMany({
        where: { companyId: input.companyId, creditAccountId: { in: banks.map((bank) => bank.coa.id) } },
        select: { creditAccountId: true, details: { select: { checkNo: true } } },
      }),
      db.disbursementVoucher.findMany({
        where: {
          companyId: input.companyId,
          OR: banks.map((bank) => ({ paymentDetails: { path: ['bankAccountCode'], equals: bank.coa.accountCode } })),
        },
        select: { paymentDetails: true, details: { select: { checkNo: true } } },
      }),
    ]);
    for (const voucher of cashVouchers) {
      const bankId = voucher.creditAccountId === null ? undefined : bankIdByCoaId.get(voucher.creditAccountId.toString());
      for (const detail of voucher.details) add(bankId, detail.checkNo);
    }
    for (const voucher of disbursementVouchers) {
      const payment =
        voucher.paymentDetails && typeof voucher.paymentDetails === 'object' && !Array.isArray(voucher.paymentDetails) ? voucher.paymentDetails : {};
      const bankId = typeof payment.bankAccountCode === 'string' ? bankIdByAccountCode.get(payment.bankAccountCode) : undefined;
      add(bankId, typeof payment.checkNo === 'string' ? payment.checkNo : undefined);
      for (const detail of voucher.details) add(bankId, detail.checkNo);
    }
  }

  return banks.map((bank) => ({
    bankId: bank.id.toString(),
    accountCode: bank.coa.accountCode,
    checkNumbers: [...(usedByBank.get(bank.id.toString()) ?? [])],
  }));
}
