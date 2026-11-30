import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { AccountNature, ChartAccountLevel, ChartAccountStatus, ChartAccountType, Prisma } from '#gr8neo/prisma/books';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { MaintenanceTransactionOptions } from '../../../common/constants/transaction.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { cleanCurrencyCode } from '../../../common/utils/string-normalization.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { ChartAccountBankSyncService } from '../chart-of-accounts/services/chart-account-bank-sync.service';
import { mergeAccountGroupTags } from '../chart-of-accounts/utils/system-account-groups.util';
import { CreateBankAccountDto } from './dto/create-bank-account.dto';
import { GetBankAccountListQueryDto } from './dto/get-bank-account-list-query.dto';
import { ImportBankAccountsDto } from './dto/import-bank-accounts.dto';
import { UpdateBankAccountStatusDto } from './dto/update-bank-account-status.dto';
import { UpdateBankAccountDto } from './dto/update-bank-account.dto';
import { mapBankAccountsWithAuditUsers } from './mappers/bank-account.mapper';
import { BankAccountInclude } from './prisma/bank-account.include';
import { BankMasterfileSupportService } from './services/bank-masterfile-support.service';
import {
  buildBankAccountListWhere,
  buildBankAccountOrderBy,
  ensureAtMostOneDefaultImportedBank,
  ensureNoDuplicateImportedAccountCodes,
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
const CashInBankGroup = 'Cash in Bank';

@Injectable()
export class BankMasterfileService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly chartAccountBankSyncService: ChartAccountBankSyncService,
    private readonly support: BankMasterfileSupportService,
  ) {}

  async findAll(user: AuthUser, query: GetBankAccountListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'BM', PermissionAction.VIEW, 'You do not have permission to manage bank masterfile records.');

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

  async getNextAccountCode(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'BM', PermissionAction.CREATE, 'You do not have permission to manage bank masterfile records.');

    const cashInBankAccount = await this.support.findCashInBankParentOrThrow(companyId);
    const accountCode = await this.support.generateNextCashInBankAccountCode(companyId, cashInBankAccount.id, cashInBankAccount.accountCode, this.prisma);

    return {
      accountCode,
      parentAccountCode: cashInBankAccount.accountCode,
      parentAccountTitle: cashInBankAccount.accountTitle,
    };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'BM', PermissionAction.VIEW, 'You do not have permission to manage bank masterfile records.');
    const bankAccount = await this.support.findBankAccountOrThrow(companyId, parsePositiveBigIntId(id));

    return {
      bankAccount: (await mapBankAccountsWithAuditUsers(this.core, [bankAccount]))[0],
      permissions: getModulePermissions(user, companyId, 'BM', { includeImport: true }),
    };
  }

  async create(user: AuthUser, dto: CreateBankAccountDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'BM', PermissionAction.CREATE, 'You do not have permission to manage bank masterfile records.');
    validateBankInput(dto);

    try {
      const bankAccount = await this.prisma.$transaction(async (tx) => {
        const cashInBankAccount = await this.support.findCashInBankParentOrThrow(companyId, tx);
        const indicatedAccountCode = dto.accountCode?.trim();

        let accountCode: string;
        if (indicatedAccountCode) {
          const isTaken = await this.support.isAccountCodeTaken(companyId, indicatedAccountCode, tx);
          if (!isTaken) {
            accountCode = indicatedAccountCode;
          } else {
            accountCode = await this.support.generateNextCashInBankAccountCode(companyId, cashInBankAccount.id, cashInBankAccount.accountCode, tx);
          }
        } else {
          accountCode = await this.support.generateNextCashInBankAccountCode(companyId, cashInBankAccount.id, cashInBankAccount.accountCode, tx);
        }

        const accountName = resolveBankAccountName(dto);
        const requestedStatus = dto.status ?? ChartAccountStatus.ACTIVE;
        await this.support.ensureBankAccountAvailable(companyId, dto);
        const chartAccount = await tx.chartAccount.create({
          data: {
            companyId,
            parentAccountId: cashInBankAccount.id,
            accountCode,
            accountTitle: accountName,
            accountLevel: ChartAccountLevel.SPECIFIC,
            accountType: ChartAccountType.ASSET,
            accountNature: AccountNature.DEBIT,
            accountGroup: mergeAccountGroupTags(CashInBankGroup),
            isPostingAccount: true,
            currencyCode: cleanCurrencyCode(dto.currencyCode),
            status: ChartAccountStatus.INACTIVE,
            deletedAt: new Date(),
            whoCreated: String(user.id),
          },
        });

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

        await tx.chartAccount.update({
          where: { id: chartAccount.id },
          data: { status: ChartAccountStatus.ACTIVE, deletedAt: null },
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
      throwConflictOnPrismaUniqueError(error, 'This bank masterfile record already exists.');
      throw error;
    }
  }

  async importBankAccounts(user: AuthUser, dto: ImportBankAccountsDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'BM', PermissionAction.CREATE, 'You do not have permission to manage bank masterfile records.');

    dto.banks.forEach(validateBankInput);
    ensureNoDuplicateImportedBankAccounts(dto.banks);
    ensureNoDuplicateImportedAccountCodes(dto.banks);
    ensureAtMostOneDefaultImportedBank(dto.banks);
    await this.support.ensureImportedBankAccountsAvailable(companyId, dto.banks);
    await this.support.ensureImportedAccountCodesAvailable(companyId, dto.banks);

    try {
      const bankAccounts = await this.prisma.$transaction(async (tx) => {
        const cashInBankAccount = await this.support.findCashInBankParentOrThrow(companyId, tx);

        if (dto.banks.some((bank) => bank.isDefault === true)) {
          await tx.bankAccount.updateMany({
            where: { companyId, isDefault: true },
            data: { isDefault: false },
          });
        }

        const createdBankAccountIds: bigint[] = [];

        for (const bank of dto.banks) {
          const accountCode = bank.accountCode?.trim()
            ? await this.support.validateManualAccountCode(companyId, bank.accountCode, tx)
            : await this.support.generateNextCashInBankAccountCode(companyId, cashInBankAccount.id, cashInBankAccount.accountCode, tx);
          const accountName = resolveBankAccountName(bank);
          const requestedStatus = bank.status ?? ChartAccountStatus.ACTIVE;
          const chartAccount = await tx.chartAccount.create({
            data: {
              companyId,
              parentAccountId: cashInBankAccount.id,
              accountCode,
              accountTitle: accountName,
              accountLevel: ChartAccountLevel.SPECIFIC,
              accountType: ChartAccountType.ASSET,
              accountNature: AccountNature.DEBIT,
              accountGroup: mergeAccountGroupTags(CashInBankGroup),
              isPostingAccount: true,
              currencyCode: cleanCurrencyCode(bank.currencyCode),
              status: ChartAccountStatus.INACTIVE,
              deletedAt: new Date(),
              whoCreated: String(user.id),
            },
          });
          const bankAccount = await tx.bankAccount.create({
            data: {
              companyId,
              coaId: chartAccount.id,
              ...toCreateBankAccountData(bank, accountName),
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

            await tx.chartAccount.update({
              where: { id: chartAccount.id },
              data: { status: ChartAccountStatus.ACTIVE, deletedAt: null },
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
      throwConflictOnPrismaUniqueError(error, 'This bank masterfile record already exists.');
      throw error;
    }
  }
  async update(user: AuthUser, id: string, dto: UpdateBankAccountDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'BM', PermissionAction.UPDATE, 'You do not have permission to manage bank masterfile records.');
    const bankAccountId = parsePositiveBigIntId(id);
    const currentBankAccount = await this.support.findBankAccountOrThrow(companyId, bankAccountId);

    if (dto.accountCode !== undefined) {
      throw new BadRequestException('Account code cannot be changed here.');
    }

    const nextDto = { ...toBankAccountDtoLike(currentBankAccount), ...dto };
    const nextAccountName = resolveBankAccountName(nextDto);
    validateBankInput(nextDto);
    await this.support.ensureBankAccountAvailable(companyId, dto, bankAccountId);

    try {
      const bankAccount = await this.prisma.$transaction(async (tx) => {
        if (dto.isDefault === true) {
          await tx.bankAccount.updateMany({
            where: { companyId, id: { not: bankAccountId }, isDefault: true },
            data: { isDefault: false },
          });
        }

        const updatedBankAccount = await tx.bankAccount.update({
          where: { id: bankAccountId },
          data: {
            ...toUpdateBankAccountData(dto, nextAccountName),
            updatedByUserId: user.id,
          },
          include: BankAccountInclude,
        });

        await tx.chartAccount.update({
          where: { id: updatedBankAccount.coaId },
          data: {
            accountTitle: nextAccountName,
            currencyCode: dto.currencyCode !== undefined ? cleanCurrencyCode(dto.currencyCode) : undefined,
            status: dto.status,
            deletedAt: dto.status === undefined ? undefined : dto.status === ChartAccountStatus.INACTIVE ? new Date() : null,
            whoModified: String(user.id),
          },
        });

        const refreshedBankAccount = await tx.bankAccount.findUniqueOrThrow({
          where: { id: bankAccountId },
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
      throwConflictOnPrismaUniqueError(error, 'This bank masterfile record already exists.');
      throw error;
    }
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdateBankAccountStatusDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'BM', PermissionAction.UPDATE, 'You do not have permission to manage bank masterfile records.');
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

      await tx.chartAccount.update({
        where: { id: currentBankAccount.coaId },
        data: {
          status: dto.status,
          deletedAt: dto.status === ChartAccountStatus.INACTIVE ? new Date() : null,
          whoModified: String(user.id),
        },
      });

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
