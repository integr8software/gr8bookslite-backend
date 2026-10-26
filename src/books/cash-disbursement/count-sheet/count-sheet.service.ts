import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CompanyUnitType } from '#gr8neo/prisma/core';
import { Prisma, RevolvingFundStatus } from '#gr8neo/prisma/books';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { roundMoney } from '../../../common/utils/money.util';
import { cleanOptional } from '../../../common/utils/string-normalization.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import {
  generateTemporaryTransactionNumberForCompanyBranch,
  resolveTransactionNumberForCompanyBranch,
  suggestTemporaryTransactionNumberForCompanyBranch,
  suggestTransactionNumberForCompanyBranch,
} from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { CreateCountSheetDto } from './dto/create-count-sheet.dto';
import { GetCountSheetListQueryDto } from './dto/get-count-sheet-list-query.dto';
import { UpdateCountSheetDto } from './dto/update-count-sheet.dto';
import { CountSheetMapper } from './mappers/count-sheet.mapper';
import { CountSheetInclude } from './prisma/count-sheet.include';

export const CountSheetModuleCode = 'CS';

@Injectable()
export class CountSheetService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  async suggestSheetNumber(user: AuthUser, branchUnitId?: number) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const resolvedBranchUnitId = await this.resolveBranchUnitId(companyId, branchUnitId);

    const suggestion = await suggestTransactionNumberForCompanyBranch(
      this.prisma,
      {
        branchUnitId: resolvedBranchUnitId,
        companyId,
        moduleCode: CountSheetModuleCode,
      },
      this.core.numberingReferences(),
    );

    const temporarySheetNo = await suggestTemporaryTransactionNumberForCompanyBranch(
      this.prisma,
      {
        branchUnitId: resolvedBranchUnitId,
        companyId,
        moduleCode: CountSheetModuleCode,
      },
      this.core.numberingReferences(),
    );

    return {
      branchUnitId: resolvedBranchUnitId,
      inputMode: suggestion.inputMode,
      sheetNo: temporarySheetNo,
      temporarySheetNo,
    };
  }

  async getDefaultBank(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);

    const defaultBank = await this.prisma.bankAccount.findFirst({
      where: {
        companyId,
        isDefault: true,
      },
      select: {
        id: true,
        bankName: true,
        branch: true,
        accountName: true,
        accountNumber: true,
      },
    });

    if (!defaultBank) {
      return { defaultBank: null };
    }

    const bankLabel = defaultBank.branch ? `${defaultBank.bankName} - ${defaultBank.branch}` : `${defaultBank.bankName} - ${defaultBank.accountName}`;

    return {
      defaultBank: bankLabel,
      bankAccount: {
        id: defaultBank.id.toString(),
        bankName: defaultBank.bankName,
        branch: defaultBank.branch,
        accountName: defaultBank.accountName,
      },
    };
  }

  async findUnreimbursedPcvs(user: AuthUser, search?: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);

    const cleanSearch = cleanOptional(search);
    const searchFilter: Prisma.PettyCashVoucherWhereInput | null = cleanSearch
      ? {
          OR: [
            { transactionNo: { contains: cleanSearch, mode: 'insensitive' } },
            { partyNameSnapshot: { contains: cleanSearch, mode: 'insensitive' } },
            { remarks: { contains: cleanSearch, mode: 'insensitive' } },
          ],
        }
      : null;

    const where: Prisma.PettyCashVoucherWhereInput = {
      companyId,
      deletedAt: null,
      replenishmentDetails: {
        none: {},
      },
      ...(searchFilter ? searchFilter : {}),
    };

    const pcvs = await this.prisma.pettyCashVoucher.findMany({
      where,
      orderBy: [{ documentDate: 'desc' }, { transactionNo: 'desc' }],
      take: 100,
      include: {
        details: true,
      },
    });

    return {
      records: pcvs.map((pcv) => {
        const firstParticulars = pcv.details?.[0]?.particulars || pcv.remarks || pcv.partyNameSnapshot || '';
        return {
          pcvId: pcv.id.toString(),
          pcvNo: pcv.transactionNo,
          pcvDate: pcv.documentDate.toISOString().slice(0, 10),
          payeeParticulars: firstParticulars,
          amount: Number(pcv.amount),
        };
      }),
    };
  }

  async findUnreimbursedRevolvingFunds(user: AuthUser, search?: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, CountSheetModuleCode, PermissionAction.VIEW, 'You do not have permission to view Count Sheet records.');

    const cleanSearch = cleanOptional(search);
    const records = await this.prisma.revolvingFund.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: { in: [RevolvingFundStatus.SAVED, RevolvingFundStatus.CLOSED] },
        replenishmentDetails: { none: {} },
        ...(cleanSearch
          ? {
              OR: [
                { transactionNo: { contains: cleanSearch, mode: 'insensitive' } },
                { partyNameSnapshot: { contains: cleanSearch, mode: 'insensitive' } },
                { remarks: { contains: cleanSearch, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: [{ documentDate: 'desc' }, { transactionNo: 'desc' }],
      take: 100,
      include: { details: true },
    });

    return {
      records: records.map((fund) => ({
        pcvNo: fund.transactionNo,
        pcvDate: fund.documentDate.toISOString().slice(0, 10),
        payeeParticulars: fund.details[0]?.particulars || fund.remarks || fund.partyNameSnapshot,
        amount: Number(fund.amount),
      })),
    };
  }

  async findAll(user: AuthUser, query: GetCountSheetListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, CountSheetModuleCode, PermissionAction.VIEW, 'You do not have permission to view Count Sheet records.');

    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const skip = (page - 1) * limit;
    const search = cleanOptional(query.search);
    const status = cleanOptional(query.status);
    const branchUnitId = query.branchUnitId;

    const where: Prisma.PettyCashCountSheetWhereInput = {
      companyId,
      deletedAt: null,
      ...(branchUnitId ? { branchUnitId } : {}),
      ...(status ? { status: { equals: status, mode: 'insensitive' } } : {}),
      ...(query.startDate || query.endDate
        ? {
            countDate: {
              ...(query.startDate ? { gte: new Date(query.startDate) } : {}),
              ...(query.endDate ? { lte: new Date(query.endDate) } : {}),
            },
          }
        : {}),
      ...(search
        ? {
            OR: [
              { sheetNo: { contains: search, mode: 'insensitive' } },
              { custodianName: { contains: search, mode: 'insensitive' } },
              { pettyCashFundName: { contains: search, mode: 'insensitive' } },
              { fundCode: { contains: search, mode: 'insensitive' } },
              { countedBy: { contains: search, mode: 'insensitive' } },
              { remarks: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const orderBy: Prisma.PettyCashCountSheetOrderByWithRelationInput = query.sortBy ? { [query.sortBy]: query.sortOrder ?? 'desc' } : { countDate: 'desc' };

    const [records, total] = await Promise.all([
      this.prisma.pettyCashCountSheet.findMany({
        where,
        include: CountSheetInclude,
        orderBy: [orderBy, { id: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.pettyCashCountSheet.count({ where }),
    ]);

    const actorIds = [...new Set(records.flatMap((record) => [record.createdByUserId, record.updatedByUserId]).filter((id): id is number => id !== null))];
    const actors = actorIds.length ? await this.core.users(actorIds) : [];
    const actorNames = new Map(actors.map((actor) => [actor.id, actor.name]));

    return {
      records: records.map((r) => ({
        ...CountSheetMapper.toResponseDto(r),
        createdBy: r.createdByUserId ? (actorNames.get(r.createdByUserId) ?? null) : null,
        updatedBy: r.updatedByUserId ? (actorNames.get(r.updatedByUserId) ?? null) : null,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, CountSheetModuleCode, PermissionAction.VIEW, 'You do not have permission to view Count Sheet records.');

    const sheetId = parsePositiveBigIntId(id);
    const record = await this.prisma.pettyCashCountSheet.findFirst({
      where: {
        id: sheetId,
        companyId,
        deletedAt: null,
      },
      include: CountSheetInclude,
    });

    if (!record) {
      throw new NotFoundException('Petty cash count sheet not found.');
    }

    return CountSheetMapper.toResponseDto(record);
  }

  async create(user: AuthUser, dto: CreateCountSheetDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, CountSheetModuleCode, PermissionAction.CREATE, 'You do not have permission to create Count Sheet records.');

    // Compute Section A (Cash on Hand)
    let totalCashOnHand = 0;
    const denominationsData = (dto.denominations ?? []).map((item, index) => {
      const amount = roundMoney(Number(item.denomination) * Number(item.quantity));
      totalCashOnHand = roundMoney(totalCashOnHand + amount);
      return {
        denomination: new Prisma.Decimal(item.denomination),
        quantity: item.quantity,
        amount: new Prisma.Decimal(amount),
        sortOrder: index,
      };
    });

    // Compute Section B (Checks on Hand)
    let totalChecksOnHand = 0;
    const checksData = (dto.checks ?? []).map((check, index) => {
      const amount = roundMoney(Number(check.amount));
      totalChecksOnHand = roundMoney(totalChecksOnHand + amount);
      return {
        bankPayee: check.bankPayee,
        checkNo: check.checkNo,
        checkDate: check.checkDate ? new Date(check.checkDate) : null,
        amount: new Prisma.Decimal(amount),
        sortOrder: index,
      };
    });

    // Combined Cash & Checks
    const totalCashAndChecks = roundMoney(totalCashOnHand + totalChecksOnHand);

    // Compute Section C (Outstanding PCVs)
    let totalOutstandingPcvs = 0;
    const vouchersData = (dto.vouchers ?? []).map((v, index) => {
      const amount = roundMoney(Number(v.amount));
      totalOutstandingPcvs = roundMoney(totalOutstandingPcvs + amount);
      return {
        pcvId: v.pcvId ? parsePositiveBigIntId(v.pcvId) : null,
        pcvNo: v.pcvNo,
        pcvDate: v.pcvDate ? new Date(v.pcvDate) : null,
        payeeParticulars: v.payeeParticulars ?? '',
        amount: new Prisma.Decimal(amount),
        sortOrder: index,
      };
    });

    // Section D Summary
    const actualPettyCashOnHand = roundMoney(totalCashAndChecks - totalOutstandingPcvs);
    const authorizedFundAmount = roundMoney(Number(dto.authorizedFundAmount ?? 0));
    const overShortAmount = roundMoney(actualPettyCashOnHand - authorizedFundAmount);

    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    return this.prisma.$transaction(async (tx) => {
      const temporarySheetNo =
        dto.status === 'Submitted'
          ? null
          : await generateTemporaryTransactionNumberForCompanyBranch(
              tx,
              {
                branchUnitId,
                companyId,
                moduleCode: CountSheetModuleCode,
              },
              this.core.numberingReferences(),
            );
      const sheetNo =
        dto.status === 'Submitted'
          ? await resolveTransactionNumberForCompanyBranch(
              tx,
              {
                branchUnitId,
                companyId,
                moduleCode: CountSheetModuleCode,
                requestedTransactionNumber: cleanOptional(dto.sheetNo)?.includes('TMP-') ? null : cleanOptional(dto.sheetNo),
              },
              this.core.numberingReferences(),
            )
          : temporarySheetNo!;

      const created = await tx.pettyCashCountSheet.create({
        data: {
          companyId,
          branchUnitId,
          sheetNo,
          temporarySheetNo,
          countDate: new Date(dto.countDate),
          countTime: dto.countTime || '12:00 PM',
          fundType: dto.fundType ?? 'PETTY_CASH',
          pettyCashFundId: dto.pettyCashFundId ? parsePositiveBigIntId(dto.pettyCashFundId) : null,
          pettyCashFundName: dto.pettyCashFundName || 'Petty Cash Fund',
          fundCode: dto.fundCode || '',
          custodianName: dto.custodianName || '',
          countedBy: dto.countedBy || '',
          location: dto.location || '',
          remarks: dto.remarks ?? '',
          totalCashOnHand: new Prisma.Decimal(totalCashOnHand),
          totalChecksOnHand: new Prisma.Decimal(totalChecksOnHand),
          totalCashAndChecks: new Prisma.Decimal(totalCashAndChecks),
          totalOutstandingPcvs: new Prisma.Decimal(totalOutstandingPcvs),
          actualPettyCashOnHand: new Prisma.Decimal(actualPettyCashOnHand),
          authorizedFundAmount: new Prisma.Decimal(authorizedFundAmount),
          overShortAmount: new Prisma.Decimal(overShortAmount),
          status: dto.status || 'Draft',
          preparedByName: dto.preparedByName ?? '',
          preparedByTitle: dto.preparedByTitle ?? '',
          preparedAt: dto.preparedAt ? new Date(dto.preparedAt) : new Date(),
          witnessedByName: dto.witnessedByName ?? '',
          witnessedByTitle: dto.witnessedByTitle ?? '',
          witnessedAt: dto.witnessedAt ? new Date(dto.witnessedAt) : null,
          approvedByName: dto.approvedByName ?? '',
          approvedByTitle: dto.approvedByTitle ?? '',
          approvedAt: dto.approvedAt ? new Date(dto.approvedAt) : null,
          createdByUserId: user.id,
          denominations: {
            create: denominationsData,
          },
          checks: {
            create: checksData,
          },
          vouchers: {
            create: vouchersData,
          },
        },
        include: CountSheetInclude,
      });

      return CountSheetMapper.toResponseDto(created);
    });
  }

  async update(user: AuthUser, id: string, dto: UpdateCountSheetDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, CountSheetModuleCode, PermissionAction.UPDATE, 'You do not have permission to update Count Sheet records.');

    const sheetId = parsePositiveBigIntId(id);
    const existing = await this.prisma.pettyCashCountSheet.findFirst({
      where: { id: sheetId, companyId, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException('Petty cash count sheet not found.');
    }

    const branchUnitId =
      dto.branchUnitId !== undefined
        ? await this.resolveBranchUnitId(companyId, dto.branchUnitId)
        : (existing.branchUnitId ?? (await this.resolveBranchUnitId(companyId)));

    return this.prisma.$transaction(async (tx) => {
      // Recompute Section A
      let totalCashOnHand = 0;
      let denominationsData:
        | Array<{
            denomination: Prisma.Decimal;
            quantity: number;
            amount: Prisma.Decimal;
            sortOrder: number;
          }>
        | undefined;
      if (dto.denominations) {
        denominationsData = dto.denominations.map((item, index) => {
          const amount = roundMoney(Number(item.denomination) * Number(item.quantity));
          totalCashOnHand = roundMoney(totalCashOnHand + amount);
          return {
            denomination: new Prisma.Decimal(item.denomination),
            quantity: item.quantity,
            amount: new Prisma.Decimal(amount),
            sortOrder: index,
          };
        });
      } else {
        totalCashOnHand = Number(existing.totalCashOnHand);
      }

      // Recompute Section B
      let totalChecksOnHand = 0;
      let checksData:
        | Array<{
            checkNo: string;
            checkDate: Date | null;
            bankPayee: string;
            amount: Prisma.Decimal;
            sortOrder: number;
          }>
        | undefined;
      if (dto.checks) {
        checksData = dto.checks.map((check, index) => {
          const amount = roundMoney(Number(check.amount));
          totalChecksOnHand = roundMoney(totalChecksOnHand + amount);
          return {
            bankPayee: check.bankPayee,
            checkNo: check.checkNo,
            checkDate: check.checkDate ? new Date(check.checkDate) : null,
            amount: new Prisma.Decimal(amount),
            sortOrder: index,
          };
        });
      } else {
        totalChecksOnHand = Number(existing.totalChecksOnHand);
      }

      const totalCashAndChecks = roundMoney(totalCashOnHand + totalChecksOnHand);

      // Recompute Section C
      let totalOutstandingPcvs = 0;
      let vouchersData:
        | Array<{
            pcvId: bigint | null;
            pcvNo: string;
            pcvDate: Date | null;
            payeeParticulars: string;
            amount: Prisma.Decimal;
            sortOrder: number;
          }>
        | undefined;
      if (dto.vouchers) {
        vouchersData = dto.vouchers.map((v, index) => {
          const amount = roundMoney(Number(v.amount));
          totalOutstandingPcvs = roundMoney(totalOutstandingPcvs + amount);
          return {
            pcvId: v.pcvId ? parsePositiveBigIntId(v.pcvId) : null,
            pcvNo: v.pcvNo,
            pcvDate: v.pcvDate ? new Date(v.pcvDate) : null,
            payeeParticulars: v.payeeParticulars ?? '',
            amount: new Prisma.Decimal(amount),
            sortOrder: index,
          };
        });
      } else {
        totalOutstandingPcvs = Number(existing.totalOutstandingPcvs);
      }

      const actualPettyCashOnHand = roundMoney(totalCashAndChecks - totalOutstandingPcvs);
      const authorizedFundAmount =
        dto.authorizedFundAmount !== undefined ? roundMoney(Number(dto.authorizedFundAmount)) : Number(existing.authorizedFundAmount);
      const overShortAmount = roundMoney(actualPettyCashOnHand - authorizedFundAmount);

      const targetStatus = dto.status ?? existing.status;
      const temporarySheetNo =
        targetStatus === 'Submitted'
          ? null
          : (existing.temporarySheetNo ??
            (await generateTemporaryTransactionNumberForCompanyBranch(
              tx,
              {
                branchUnitId,
                companyId,
                moduleCode: CountSheetModuleCode,
              },
              this.core.numberingReferences(),
            )));
      const sheetNo =
        targetStatus === 'Submitted' && existing.temporarySheetNo
          ? await resolveTransactionNumberForCompanyBranch(
              tx,
              {
                branchUnitId,
                companyId,
                moduleCode: CountSheetModuleCode,
                requestedTransactionNumber: cleanOptional(dto.sheetNo)?.includes('TMP-') ? null : cleanOptional(dto.sheetNo),
              },
              this.core.numberingReferences(),
            )
          : targetStatus === 'Submitted'
            ? existing.sheetNo
            : temporarySheetNo!;

      // If detail arrays provided, replace them
      if (denominationsData) {
        await tx.pettyCashCountDenomination.deleteMany({ where: { countSheetId: sheetId } });
        await tx.pettyCashCountDenomination.createMany({
          data: denominationsData.map((d) => ({ ...d, countSheetId: sheetId })),
        });
      }
      if (checksData) {
        await tx.pettyCashCountCheck.deleteMany({ where: { countSheetId: sheetId } });
        await tx.pettyCashCountCheck.createMany({
          data: checksData.map((c) => ({ ...c, countSheetId: sheetId })),
        });
      }
      if (vouchersData) {
        await tx.pettyCashCountVoucher.deleteMany({ where: { countSheetId: sheetId } });
        await tx.pettyCashCountVoucher.createMany({
          data: vouchersData.map((v) => ({ ...v, countSheetId: sheetId })),
        });
      }

      const updated = await tx.pettyCashCountSheet.update({
        where: { id: sheetId },
        data: {
          branchUnitId,
          sheetNo,
          temporarySheetNo,
          ...(dto.countDate ? { countDate: new Date(dto.countDate) } : {}),
          ...(dto.countTime ? { countTime: dto.countTime } : {}),
          ...(dto.fundType ? { fundType: dto.fundType } : {}),
          ...(dto.pettyCashFundId ? { pettyCashFundId: parsePositiveBigIntId(dto.pettyCashFundId) } : {}),
          ...(dto.pettyCashFundName ? { pettyCashFundName: dto.pettyCashFundName } : {}),
          ...(dto.fundCode ? { fundCode: dto.fundCode } : {}),
          ...(dto.custodianName ? { custodianName: dto.custodianName } : {}),
          ...(dto.countedBy ? { countedBy: dto.countedBy } : {}),
          ...(dto.location ? { location: dto.location } : {}),
          ...(dto.remarks !== undefined ? { remarks: dto.remarks } : {}),
          totalCashOnHand: new Prisma.Decimal(totalCashOnHand),
          totalChecksOnHand: new Prisma.Decimal(totalChecksOnHand),
          totalCashAndChecks: new Prisma.Decimal(totalCashAndChecks),
          totalOutstandingPcvs: new Prisma.Decimal(totalOutstandingPcvs),
          actualPettyCashOnHand: new Prisma.Decimal(actualPettyCashOnHand),
          authorizedFundAmount: new Prisma.Decimal(authorizedFundAmount),
          overShortAmount: new Prisma.Decimal(overShortAmount),
          ...(dto.status ? { status: dto.status } : {}),
          ...(dto.preparedByName !== undefined ? { preparedByName: dto.preparedByName } : {}),
          ...(dto.preparedByTitle !== undefined ? { preparedByTitle: dto.preparedByTitle } : {}),
          ...(dto.witnessedByName !== undefined ? { witnessedByName: dto.witnessedByName } : {}),
          ...(dto.witnessedByTitle !== undefined ? { witnessedByTitle: dto.witnessedByTitle } : {}),
          ...(dto.approvedByName !== undefined ? { approvedByName: dto.approvedByName } : {}),
          ...(dto.approvedByTitle !== undefined ? { approvedByTitle: dto.approvedByTitle } : {}),
          updatedByUserId: user.id,
        },
        include: CountSheetInclude,
      });

      return CountSheetMapper.toResponseDto(updated);
    });
  }

  async delete(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, CountSheetModuleCode, PermissionAction.CANCEL, 'You do not have permission to delete Count Sheet records.');

    const sheetId = parsePositiveBigIntId(id);
    const existing = await this.prisma.pettyCashCountSheet.findFirst({
      where: { id: sheetId, companyId, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException('Petty cash count sheet not found.');
    }

    await this.prisma.pettyCashCountSheet.update({
      where: { id: sheetId },
      data: { deletedAt: new Date() },
    });

    return { message: 'Petty cash count sheet deleted successfully.' };
  }

  private async resolveBranchUnitId(companyId: number, branchUnitId?: number): Promise<number> {
    const unit = (
      await this.core.findManyCompanyUnits({
        where: {
          companyId,
          isActive: true,
          ...(branchUnitId !== undefined ? { id: branchUnitId } : {}),
          type: { in: [CompanyUnitType.HEAD_OFFICE, CompanyUnitType.BRANCH, CompanyUnitType.SATELLITE] },
        },
        orderBy: [{ type: 'asc' }, { name: 'asc' }, { id: 'asc' }],
        select: { id: true },
      })
    )[0];
    if (!unit) {
      throw new BadRequestException('Select an active branch.');
    }
    return unit.id;
  }
}
