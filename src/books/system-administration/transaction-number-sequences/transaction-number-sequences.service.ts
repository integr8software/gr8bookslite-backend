import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { MembershipRole, MembershipStatus } from '#gr8neo/prisma/core';
import { Prisma } from '#gr8neo/prisma/books';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { RegistryModuleTypeWhere, TransactionNumberBranchUnitTypes } from './constants/transaction-number-sequence.constants';
import { UpdateTransactionNumberSequenceDto } from './dto/update-transaction-number-sequence.dto';
import { mapModuleTransactionNumberSetup } from './mappers/transaction-number-sequence.mapper';
import { groupSequencesByModuleId, mapTransactionNumberInputMode, mapTransactionNumberStatus } from './utils/transaction-number-sequence-group.util';
import { generateTransactionNumberForCompanyBranch, suggestTemporaryTransactionNumberForCompanyBranch } from './transaction-number-sequence.helper';

type SequenceWriteClient = Prisma.TransactionClient;

const TransactionNumberRecordSources: Record<string, { delegate: string; numberField: string; branchScoped: boolean }> = {
  APV: { delegate: 'accountsPayableVoucher', numberField: 'transactionNo', branchScoped: true },
  AR: { delegate: 'acknowledgementReceipt', numberField: 'transactionNo', branchScoped: true },
  ATS: { delegate: 'advanceToSupplier', numberField: 'transNo', branchScoped: false },
  B: { delegate: 'billing', numberField: 'transactionNo', branchScoped: true },
  BI: { delegate: 'billingInvoice', numberField: 'transactionNo', branchScoped: true },
  BS: { delegate: 'billingStatement', numberField: 'transactionNo', branchScoped: true },
  CA: { delegate: 'cashAdvance', numberField: 'transNo', branchScoped: false },
  CATM: { delegate: 'cashAdvanceType', numberField: 'code', branchScoped: false },
  CM: { delegate: 'creditMemo', numberField: 'transactionNo', branchScoped: true },
  CR: { delegate: 'collectionReceipt', numberField: 'transactionNo', branchScoped: true },
  CV: { delegate: 'cashVoucher', numberField: 'voucherNo', branchScoped: false },
  DM: { delegate: 'debitMemo', numberField: 'transactionNo', branchScoped: true },
  DV: { delegate: 'disbursementVoucher', numberField: 'transactionNo', branchScoped: false },
  JV: { delegate: 'journalVoucher', numberField: 'transactionNo', branchScoped: true },
  OR: { delegate: 'officialReceipt', numberField: 'transactionNo', branchScoped: true },
  PCV: { delegate: 'pettyCashVoucher', numberField: 'transactionNo', branchScoped: false },
  PCR: { delegate: 'pettyCashReplenishment', numberField: 'transactionNo', branchScoped: false },
  PDCW: { delegate: 'postDatedCheckRegistry', numberField: 'registryNo', branchScoped: true },
  PM: { delegate: 'party', numberField: 'partyCodeNo', branchScoped: false },
  // PCF/RF Count Sheet (module PRCS) is numbered per fund type; both share the company-wide unique sheet number.
  PCCS: { delegate: 'pcfRfCountSheet', numberField: 'sheetNo', branchScoped: false },
  RFCS: { delegate: 'pcfRfCountSheet', numberField: 'sheetNo', branchScoped: false },
  PO: { delegate: 'purchaseOrder', numberField: 'transNo', branchScoped: true },
  PR: { delegate: 'purchaseRequest', numberField: 'transNo', branchScoped: true },
  PVR: { delegate: 'provisionalReceipt', numberField: 'transactionNo', branchScoped: true },
  RF: { delegate: 'revolvingFund', numberField: 'transactionNo', branchScoped: false },
  RFP: { delegate: 'requestForPayment', numberField: 'transactionNo', branchScoped: false },
  RFR: { delegate: 'revolvingFundReplenishment', numberField: 'transactionNo', branchScoped: false },
  SI: { delegate: 'salesInvoice', numberField: 'transactionNo', branchScoped: true },
  SO: { delegate: 'salesOrder', numberField: 'transactionNo', branchScoped: true },
  SQ: { delegate: 'salesQuotation', numberField: 'transactionNo', branchScoped: true },
  SVI: { delegate: 'serviceInvoice', numberField: 'transactionNo', branchScoped: true },
  WM: { delegate: 'warehouse', numberField: 'code', branchScoped: false },
};
export {
  findTransactionNumberForCompanyBranch,
  formatTransactionNumber,
  generateTransactionNumberForCompanyBranch,
} from './transaction-number-sequence.helper';

@Injectable()
export class TransactionNumberSequencesService {
  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  async findBootstrap(user: AuthUser) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    const [branches, modules, sequences] = await Promise.all([this.findBranches(companyId), this.findTransactionSubmodules(), this.findSequences(companyId)]);
    const sequencesByModuleId = groupSequencesByModuleId(sequences);
    const activeBranchIds = branches.map((branch) => branch.id);

    return {
      branches: branches.map((branch) => ({
        id: branch.id,
        code: branch.code,
        name: branch.name,
      })),
      sequences: modules.map((module) =>
        mapModuleTransactionNumberSetup({
          activeBranchIds,
          branchScoped: TransactionNumberRecordSources[module.code]?.branchScoped ?? true,
          module,
          sequences: sequencesByModuleId.get(module.id) ?? [],
        }),
      ),
    };
  }

  async previewTemporary(user: AuthUser, moduleId: number, branchUnitId: number) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    const module = await this.core.findFirstModule({
      where: { OR: RegistryModuleTypeWhere, id: moduleId, isActive: true },
      select: { code: true },
    });
    if (!module) throw new NotFoundException('Transaction module not found.');

    const temporaryId = await this.prisma.$transaction((tx) =>
      suggestTemporaryTransactionNumberForCompanyBranch(
        tx,
        { branchUnitId, companyId, createDefaultIfMissing: true, moduleCode: module.code },
        this.core.numberingReferences(),
      ),
    );
    return { temporaryId };
  }

  async update(user: AuthUser, moduleId: number, dto: UpdateTransactionNumberSequenceDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAdminAccess(user, companyId);
    const [branches, module] = await Promise.all([
      this.findBranches(companyId),
      this.core.findFirstModule({
        where: {
          OR: RegistryModuleTypeWhere,
          id: moduleId,
          isActive: true,
        },
        select: {
          code: true,
          id: true,
          name: true,
        },
      }),
    ]);

    if (!module) {
      throw new NotFoundException('Transaction module not found.');
    }

    if (TransactionNumberRecordSources[module.code]?.branchScoped === false && dto.scope !== 'all') {
      throw new BadRequestException(`${module.name} numbering must cover all branches.`);
    }

    const branchUnitIds = dto.scope === 'all' ? branches.map((branch) => branch.id) : await this.resolveBranchUnitIds(companyId, dto.branchUnitIds);

    if (branchUnitIds.length === 0) {
      throw new BadRequestException('Select at least one branch.');
    }

    await this.ensureStartingNumberAvailable(companyId, module.code, branchUnitIds, dto);

    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(7062::int, hashtext(${`transaction-number:${companyId}:${module.code}`}))`);
      const existingSequences = await tx.transactionNumberSequence.findMany({
        where: { moduleId, branchUnitId: { in: branchUnitIds } },
        select: { currentNumber: true, temporaryCurrentNumber: true },
      });
      const currentNumber = Math.max(dto.currentNumber, dto.startingNumber, ...existingSequences.map((sequence) => sequence.currentNumber));
      const temporaryCurrentNumber = Math.max(dto.startingNumber, ...existingSequences.map((sequence) => sequence.temporaryCurrentNumber));
      const data = {
        currentNumber,
        inputMode: mapTransactionNumberInputMode(dto.inputMode),
        padding: dto.padding,
        prefix: dto.prefix.trim(),
        startingNumber: dto.startingNumber,
        status: mapTransactionNumberStatus(dto.status),
        suffix: dto.suffix?.trim() ?? '',
        temporaryCurrentNumber,
      } satisfies Omit<Prisma.TransactionNumberSequenceUncheckedCreateInput, 'branchUnitId' | 'moduleId'>;
      const companyBranchIds = (await this.core.units(companyId)).map((unit) => unit.id);
      await tx.transactionNumberSequence.deleteMany({
        where: { moduleId, AND: [{ branchUnitId: { in: companyBranchIds } }], branchUnitId: { notIn: branchUnitIds } },
      });
      for (const branchUnitId of branchUnitIds) {
        await tx.transactionNumberSequence.upsert({
          where: { moduleId_branchUnitId: { branchUnitId, moduleId } },
          create: { ...data, branchUnitId, moduleId },
          update: data,
        });
      }
    });

    const updatedSequences = await this.prisma.transactionNumberSequence.findMany({
      where: {
        moduleId,
        AND: [{ branchUnitId: { in: (await this.core.units(companyId)).map((unit) => unit.id) } }],
      },
      orderBy: {
        branchUnitId: 'asc',
      },
    });

    return {
      message: 'Transaction number setup updated.',
      sequence: mapModuleTransactionNumberSetup({
        activeBranchIds: branches.map((branch) => branch.id),
        branchScoped: TransactionNumberRecordSources[module.code]?.branchScoped ?? true,
        module,
        sequences: updatedSequences,
      }),
    };
  }

  async validateStartingNumber(user: AuthUser, moduleId: number, dto: UpdateTransactionNumberSequenceDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAdminAccess(user, companyId);
    const module = await this.core.findFirstModule({
      where: { OR: RegistryModuleTypeWhere, id: moduleId, isActive: true },
      select: { code: true, name: true },
    });
    if (!module) throw new NotFoundException('Transaction module not found.');
    if (TransactionNumberRecordSources[module.code]?.branchScoped === false && dto.scope !== 'all') {
      throw new BadRequestException(`${module.name} numbering must cover all branches.`);
    }

    const branchUnitIds =
      dto.scope === 'all' ? (await this.findBranches(companyId)).map((branch) => branch.id) : await this.resolveBranchUnitIds(companyId, dto.branchUnitIds);
    const candidate = `${dto.prefix.trim()}${String(dto.startingNumber).padStart(dto.padding, '0')}${dto.suffix?.trim() ?? ''}`;
    const recordCount = dto.inputMode === 'Auto' ? await this.countIssuedNumber(this.prisma, companyId, module.code, branchUnitIds, candidate) : 0;

    return { available: recordCount === 0, candidate, message: recordCount > 0 ? `Starting transaction number ${candidate} already exists.` : undefined };
  }

  private async ensureStartingNumberAvailable(companyId: number, moduleCode: string, branchUnitIds: number[], dto: UpdateTransactionNumberSequenceDto) {
    if (dto.inputMode !== 'Auto') {
      return;
    }

    const candidate = `${dto.prefix.trim()}${String(dto.startingNumber).padStart(dto.padding, '0')}${dto.suffix?.trim() ?? ''}`;
    const recordCount = await this.countIssuedNumber(this.prisma, companyId, moduleCode, branchUnitIds, candidate);

    if (recordCount > 0) {
      throw new ConflictException(`Starting transaction number ${candidate} already exists.`);
    }
  }

  async reset(user: AuthUser, moduleId: number, startingNumber: number) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAdminAccess(user, companyId);

    const module = await this.core.findFirstModule({
      where: {
        OR: RegistryModuleTypeWhere,
        id: moduleId,
        isActive: true,
      },
      select: {
        code: true,
        id: true,
        name: true,
      },
    });

    if (!module) {
      throw new NotFoundException('Transaction module not found.');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(7062::int, hashtext(${`transaction-number:${companyId}:${module.code}`}))`);
      const sequences = await tx.transactionNumberSequence.findMany({
        where: {
          moduleId,
          AND: [{ branchUnitId: { in: (await this.core.units(companyId)).map((unit) => unit.id) } }],
        },
        select: {
          branchUnitId: true,
          currentNumber: true,
          padding: true,
          prefix: true,
          startingNumber: true,
          suffix: true,
          temporaryCurrentNumber: true,
        },
        orderBy: {
          branchUnitId: 'asc',
        },
      });

      if (sequences.length === 0) {
        throw new NotFoundException('No transaction number sequence exists for this company.');
      }

      const resetNumber = Math.max(startingNumber, 0);
      // Counters only block a reset while issued records still exist; once the module's records are cleared,
      // stale counters must not prevent restarting the numbering.
      const hasIssuedRecords = TransactionNumberRecordSources[module.code]
        ? (await this.countIssuedRecords(
            tx,
            companyId,
            module.code,
            sequences.map((sequence) => sequence.branchUnitId),
          )) > 0
        : true;
      if (hasIssuedRecords && sequences.some((sequence) => resetNumber < sequence.currentNumber || resetNumber < sequence.temporaryCurrentNumber)) {
        throw new ConflictException('Cannot reset numbering below an already allocated transaction or temporary number.');
      }
      for (const sequence of sequences) {
        const candidate = `${sequence.prefix}${String(resetNumber).padStart(sequence.padding, '0')}${sequence.suffix}`;
        const recordCount = await this.countIssuedNumber(tx, companyId, module.code, [sequence.branchUnitId], candidate);

        if (recordCount > 0) {
          throw new ConflictException(`Cannot reset numbering because starting transaction number ${candidate} already exists.`);
        }
      }

      await tx.transactionNumberSequence.updateMany({
        where: {
          moduleId,
          AND: [{ branchUnitId: { in: (await this.core.units(companyId)).map((unit) => unit.id) } }],
        },
        data: {
          currentNumber: resetNumber,
          startingNumber: resetNumber,
          temporaryCurrentNumber: resetNumber,
        },
      });

      return tx.transactionNumberSequence.findMany({
        where: {
          moduleId,
          AND: [{ branchUnitId: { in: (await this.core.units(companyId)).map((unit) => unit.id) } }],
        },
        orderBy: {
          branchUnitId: 'asc',
        },
      });
    });

    const branches = await this.findBranches(companyId);

    return {
      message: 'Transaction number sequence reset.',
      sequence: mapModuleTransactionNumberSetup({
        activeBranchIds: branches.map((branch) => branch.id),
        branchScoped: TransactionNumberRecordSources[module.code]?.branchScoped ?? true,
        module,
        sequences: result,
      }),
    };
  }

  async generate(user: AuthUser, moduleId: number, branchUnitId: number) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    const module = await this.core.findFirstModule({
      where: { OR: RegistryModuleTypeWhere, id: moduleId, isActive: true },
      select: { code: true },
    });
    if (!module) throw new NotFoundException('Transaction module not found.');

    return this.prisma.$transaction((tx) =>
      generateTransactionNumberForCompanyBranch(
        tx,
        {
          branchUnitId,
          companyId,
          moduleCode: module.code,
        },
        this.core.numberingReferences(),
      ),
    );
  }

  private async countIssuedNumber(client: SequenceWriteClient, companyId: number, moduleCode: string, branchUnitIds: number[], candidate: string) {
    return this.countIssuedRecords(client, companyId, moduleCode, branchUnitIds, candidate);
  }

  private async countIssuedRecords(client: SequenceWriteClient, companyId: number, moduleCode: string, branchUnitIds: number[], candidate?: string) {
    const source = TransactionNumberRecordSources[moduleCode];
    if (!source) return 0;

    const delegate = (client as unknown as Record<string, { count: (args: { where: Record<string, unknown> }) => Promise<number> }>)[source.delegate];
    const where = {
      companyId,
      ...(candidate !== undefined ? { [source.numberField]: candidate } : {}),
      ...(source.branchScoped ? { branchUnitId: { in: branchUnitIds } } : {}),
    };

    return delegate.count({ where });
  }

  private async findBranches(companyId: number) {
    return this.core.findManyCompanyUnits({
      where: {
        companyId,
        isActive: true,
        type: {
          in: TransactionNumberBranchUnitTypes,
        },
      },
      orderBy: [{ type: 'asc' }, { name: 'asc' }],
    });
  }

  private async findTransactionSubmodules() {
    const modules = await this.core.findManyModules({
      where: {
        OR: RegistryModuleTypeWhere,
        isActive: true,
      },
      select: {
        code: true,
        id: true,
        name: true,
      },
      orderBy: {
        name: 'asc',
      },
    });

    return modules;
  }

  private async findSequences(companyId: number) {
    return this.prisma.transactionNumberSequence.findMany({
      where: {
        AND: [{ branchUnitId: { in: (await this.core.units(companyId)).map((unit) => unit.id) } }],
      },
      orderBy: [{ moduleId: 'asc' }, { branchUnitId: 'asc' }],
    });
  }

  private async resolveBranchUnitIds(companyId: number, branchUnitIds: number[]) {
    const uniqueBranchUnitIds = [...new Set(branchUnitIds)];

    if (uniqueBranchUnitIds.length !== 1) {
      throw new BadRequestException('Select one branch.');
    }

    const branches = await this.core.findManyCompanyUnits({
      where: {
        id: {
          in: uniqueBranchUnitIds,
        },
        companyId,
        isActive: true,
        type: {
          in: TransactionNumberBranchUnitTypes,
        },
      },
      select: {
        id: true,
      },
    });

    if (branches.length !== uniqueBranchUnitIds.length) {
      throw new BadRequestException('Select an active branch.');
    }

    return uniqueBranchUnitIds;
  }

  private getActiveCompanyId(user: AuthUser) {
    if (!user.companyId) {
      throw new BadRequestException('Select an active company first.');
    }

    return user.companyId;
  }

  private async ensureCompanyAccess(user: AuthUser, companyId: number) {
    if (user.role === AppRole.SUPER_ADMIN) {
      return;
    }

    const membership = await this.core.findUniqueMembership({
      where: {
        userId_companyId: {
          userId: user.id,
          companyId,
        },
      },
      select: {
        status: true,
      },
    });

    if (!membership || membership.status === MembershipStatus.REMOVED || membership.status === MembershipStatus.INVITED) {
      throw new NotFoundException('Company not found.');
    }
  }

  private async ensureCompanyAdminAccess(user: AuthUser, companyId: number) {
    if (user.role === AppRole.SUPER_ADMIN) {
      return;
    }

    const membership = await this.core.findUniqueMembership({
      where: {
        userId_companyId: {
          userId: user.id,
          companyId,
        },
      },
      select: {
        role: true,
        status: true,
      },
    });

    if (!membership || membership.status !== MembershipStatus.ACTIVE || membership.role !== MembershipRole.ADMIN) {
      throw new ForbiddenException('Admin access is required to manage transaction module numbering.');
    }
  }
}
