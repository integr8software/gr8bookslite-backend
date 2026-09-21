import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { MembershipRole, MembershipStatus, Prisma, TransactionNumberInputMode } from '@prisma/client';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { PrismaService } from '../../../prisma/prisma.service';
import { RegistryModuleTypeWhere, TransactionNumberBranchUnitTypes } from './constants/transaction-number-sequence.constants';
import { UpdateTransactionNumberSequenceDto } from './dto/update-transaction-number-sequence.dto';
import { mapModuleTransactionNumberSetup } from './mappers/transaction-number-sequence.mapper';
import { groupSequencesByModuleId, mapTransactionNumberInputMode, mapTransactionNumberStatus } from './utils/transaction-number-sequence-group.util';
export {
  findTransactionNumberForCompanyBranch,
  formatTransactionNumber,
  generateTransactionNumberForCompanyBranch,
} from './transaction-number-sequence.helper';

@Injectable()
export class TransactionNumberSequencesService {
  constructor(private readonly prisma: PrismaService) {}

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
          module,
          sequences: sequencesByModuleId.get(module.id) ?? [],
        }),
      ),
    };
  }

  async update(user: AuthUser, moduleId: number, dto: UpdateTransactionNumberSequenceDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAdminAccess(user, companyId);
    const [branches, module] = await Promise.all([
      this.findBranches(companyId),
      this.prisma.module.findFirst({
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

    const branchUnitIds = dto.scope === 'all' ? branches.map((branch) => branch.id) : await this.resolveBranchUnitIds(companyId, dto.branchUnitIds);

    if (branchUnitIds.length === 0) {
      throw new BadRequestException('Select at least one branch.');
    }

    await this.ensureStartingNumberAvailable(companyId, module.code, branchUnitIds, dto);

    const existingSequences = await this.prisma.transactionNumberSequence.findMany({
      where: {
        moduleId,
        branchUnitId: {
          in: branchUnitIds,
        },
      },
      select: {
        currentNumber: true,
      },
    });
    const currentNumber = Math.max(dto.currentNumber, dto.startingNumber, ...existingSequences.map((sequence) => sequence.currentNumber));
    const data = {
      currentNumber,
      inputMode: mapTransactionNumberInputMode(dto.inputMode),
      padding: dto.padding,
      prefix: dto.prefix.trim(),
      startingNumber: dto.startingNumber,
      status: mapTransactionNumberStatus(dto.status),
      suffix: dto.suffix?.trim() ?? '',
    } satisfies Omit<Prisma.TransactionNumberSequenceUncheckedCreateInput, 'branchUnitId' | 'moduleId'>;

    if (data.inputMode === TransactionNumberInputMode.AUTO && !data.prefix) {
      throw new BadRequestException('Complete the numbering setup.');
    }

    await this.prisma.$transaction([
      this.prisma.transactionNumberSequence.deleteMany({
        where: {
          moduleId,
          branchUnit: {
            companyId,
          },
          branchUnitId: {
            notIn: branchUnitIds,
          },
        },
      }),
      ...branchUnitIds.map((branchUnitId) =>
        this.prisma.transactionNumberSequence.upsert({
          where: {
            moduleId_branchUnitId: {
              branchUnitId,
              moduleId,
            },
          },
          create: {
            ...data,
            branchUnitId,
            moduleId,
          },
          update: data,
        }),
      ),
    ]);

    const updatedSequences = await this.prisma.transactionNumberSequence.findMany({
      where: {
        moduleId,
        branchUnit: {
          companyId,
        },
      },
      orderBy: {
        branchUnitId: 'asc',
      },
    });

    return {
      message: 'Transaction number setup updated.',
      sequence: mapModuleTransactionNumberSetup({
        activeBranchIds: branches.map((branch) => branch.id),
        module,
        sequences: updatedSequences,
      }),
    };
  }

  async validateStartingNumber(user: AuthUser, moduleId: number, dto: UpdateTransactionNumberSequenceDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAdminAccess(user, companyId);
    const module = await this.prisma.module.findFirst({
      where: { OR: RegistryModuleTypeWhere, id: moduleId, isActive: true },
      select: { code: true },
    });
    if (!module) throw new NotFoundException('Transaction module not found.');

    const branchUnitIds =
      dto.scope === 'all' ? (await this.findBranches(companyId)).map((branch) => branch.id) : await this.resolveBranchUnitIds(companyId, dto.branchUnitIds);
    const candidate = `${dto.prefix.trim()}${String(dto.startingNumber).padStart(dto.padding, '0')}${dto.suffix?.trim() ?? ''}`;
    let recordCount = 0;
    if (dto.inputMode === 'Auto' && module.code === 'PO') {
      recordCount = await this.prisma.purchaseOrder.count({ where: { companyId, branchUnitId: { in: branchUnitIds }, transNo: candidate } });
    } else if (dto.inputMode === 'Auto' && module.code === 'PR') {
      recordCount = await this.prisma.purchaseRequest.count({ where: { companyId, branchUnitId: { in: branchUnitIds }, transNo: candidate } });
    } else if (dto.inputMode === 'Auto' && module.code === 'APV') {
      recordCount = await this.prisma.accountsPayableVoucher.count({ where: { companyId, branchUnitId: { in: branchUnitIds }, transactionNo: candidate } });
    } else if (dto.inputMode === 'Auto' && module.code === 'DV') {
      recordCount = await this.prisma.disbursementVoucher.count({ where: { companyId, voucherNo: candidate } });
    }

    return { available: recordCount === 0, candidate, message: recordCount > 0 ? `Starting transaction number ${candidate} already exists.` : undefined };
  }

  private async ensureStartingNumberAvailable(companyId: number, moduleCode: string, branchUnitIds: number[], dto: UpdateTransactionNumberSequenceDto) {
    if (dto.inputMode !== 'Auto' || !['APV', 'DV', 'PO', 'PR'].includes(moduleCode)) {
      return;
    }

    const candidate = `${dto.prefix.trim()}${String(dto.startingNumber).padStart(dto.padding, '0')}${dto.suffix?.trim() ?? ''}`;
    let recordCount = 0;
    if (moduleCode === 'PO') {
      recordCount = await this.prisma.purchaseOrder.count({ where: { companyId, branchUnitId: { in: branchUnitIds }, transNo: candidate } });
    } else if (moduleCode === 'PR') {
      recordCount = await this.prisma.purchaseRequest.count({ where: { companyId, branchUnitId: { in: branchUnitIds }, transNo: candidate } });
    } else if (moduleCode === 'APV') {
      recordCount = await this.prisma.accountsPayableVoucher.count({ where: { companyId, branchUnitId: { in: branchUnitIds }, transactionNo: candidate } });
    } else {
      recordCount = await this.prisma.disbursementVoucher.count({ where: { companyId, voucherNo: candidate } });
    }

    if (recordCount > 0) {
      throw new ConflictException(`Starting transaction number ${candidate} already exists.`);
    }
  }

  async reset(user: AuthUser, moduleId: number, startingNumber: number) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAdminAccess(user, companyId);

    const module = await this.prisma.module.findFirst({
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

    if (!['APV', 'DV', 'PO', 'PR'].includes(module.code)) {
      throw new BadRequestException('Sequence reset is not yet supported for this transaction module.');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const sequences = await tx.transactionNumberSequence.findMany({
        where: {
          moduleId,
          branchUnit: {
            companyId,
          },
        },
        select: {
          branchUnitId: true,
          padding: true,
          prefix: true,
          startingNumber: true,
          suffix: true,
        },
        orderBy: {
          branchUnitId: 'asc',
        },
      });

      if (sequences.length === 0) {
        throw new NotFoundException('No transaction number sequence exists for this company.');
      }

      const resetNumber = Math.max(startingNumber, 0);
      for (const sequence of sequences) {
        const candidate = `${sequence.prefix}${String(resetNumber).padStart(sequence.padding, '0')}${sequence.suffix}`;
        let recordCount = 0;
        if (module.code === 'PO') {
          recordCount = await tx.purchaseOrder.count({ where: { companyId, branchUnitId: sequence.branchUnitId, transNo: candidate } });
        } else if (module.code === 'PR') {
          recordCount = await tx.purchaseRequest.count({ where: { companyId, branchUnitId: sequence.branchUnitId, transNo: candidate } });
        } else if (module.code === 'APV') {
          recordCount = await tx.accountsPayableVoucher.count({ where: { companyId, branchUnitId: sequence.branchUnitId, transactionNo: candidate } });
        } else {
          recordCount = await tx.disbursementVoucher.count({ where: { companyId, voucherNo: candidate } });
        }

        if (recordCount > 0) {
          throw new ConflictException(`Cannot reset numbering because starting transaction number ${candidate} already exists.`);
        }
      }

      await tx.transactionNumberSequence.updateMany({
        where: {
          moduleId,
          branchUnit: {
            companyId,
          },
        },
        data: {
          currentNumber: resetNumber,
          startingNumber: resetNumber,
        },
      });

      return tx.transactionNumberSequence.findMany({
        where: {
          moduleId,
          branchUnit: {
            companyId,
          },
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
        module,
        sequences: result,
      }),
    };
  }

  private async findBranches(companyId: number) {
    return this.prisma.companyUnit.findMany({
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
    const modules = await this.prisma.module.findMany({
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
        branchUnit: {
          companyId,
        },
      },
      orderBy: [{ moduleId: 'asc' }, { branchUnitId: 'asc' }],
    });
  }

  private async resolveBranchUnitIds(companyId: number, branchUnitIds: number[]) {
    const uniqueBranchUnitIds = [...new Set(branchUnitIds)];

    if (uniqueBranchUnitIds.length !== 1) {
      throw new BadRequestException('Select one branch.');
    }

    const branches = await this.prisma.companyUnit.findMany({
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

    const membership = await this.prisma.membership.findUnique({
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

    if (!membership || membership.status === MembershipStatus.REMOVED) {
      throw new NotFoundException('Company not found.');
    }
  }

  private async ensureCompanyAdminAccess(user: AuthUser, companyId: number) {
    if (user.role === AppRole.SUPER_ADMIN) {
      return;
    }

    const membership = await this.prisma.membership.findUnique({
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
