import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, HttpStatus, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AccessScopeLevel,
  BillingPaymentPurpose,
  CompanyStatus,
  CompanyUnitType,
  MembershipRole,
  MembershipStatus,
  Prisma,
  SubscriptionStatus,
  SystemRole,
  UserStatus,
} from '#gr8neo/prisma/core';
import { PartyClassification, PartyType } from '#gr8neo/prisma/books';

import { WorkspaceUserNotificationScope } from '../../../common/constants/user-notification.constants';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { normalizeEmail } from '../../../common/utils/email.util';
import { resolveOwnerRecipients } from '../../../common/utils/owner-recipients.util';
import { cleanOptional } from '../../../common/utils/string-normalization.util';
import { CorePrismaService } from '../../../prisma/core-prisma.service';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { AuthService } from '../../auth/auth.service';
import { AuthMailService } from '../../auth/services/auth-mail.service';
import { BillingService } from '../../billing/billing.service';
import { RealtimeRooms, RealtimeService } from '../../realtime/realtime.service';
import { BooksCompanyProvisioningService } from '../../../books/company-provisioning/books-company-provisioning.service';
import { WorkspaceAuditLogsService } from '../audit-logs/workspace-audit-logs.service';
import { AddExistingWorkspaceUserDto } from './dto/add-existing-workspace-user.dto';
import { CreateWorkspaceUserDto } from './dto/create-workspace-user.dto';
import { UpdateWorkspaceUserDto } from './dto/update-workspace-user.dto';
import { mapWorkspaceUserMemberships } from './mappers/workspace-user.mapper';
import { WorkspaceUserMembershipInclude } from './prisma/workspace-user.include';

const InvitationUnavailableMessage = 'This invitation is no longer available.';

type InvitationRecord = {
  invitedByUserId: number | null;
  company: { name: string; createdByUser?: { id: number; name: string; email: string } | null };
  user: { name: string; email: string };
};

@Injectable()
export class WorkspaceUsersService {
  private readonly logger = new Logger(WorkspaceUsersService.name);

  private get prisma() {
    return this.prismaProvider?.persistence ?? (this.prismaProvider as unknown as CorePrismaService['persistence']);
  }

  private get booksPrisma() {
    return this.booksPrismaProvider?.persistence ?? (this.booksPrismaProvider as unknown as BooksPrismaService['persistence']);
  }

  constructor(
    private readonly prismaProvider: CorePrismaService,
    private readonly configService: ConfigService,
    private readonly authService: AuthService,
    private readonly authMailService: AuthMailService,
    private readonly auditLogsService: WorkspaceAuditLogsService,
    private readonly booksCompanyProvisioningService: BooksCompanyProvisioningService,
    private readonly billingService: BillingService,
    private readonly realtime: RealtimeService,
    @Optional() private readonly booksPrismaProvider?: BooksPrismaService,
  ) {}

  async findAll(user: AuthUser) {
    const manageableCompanyIds = await this.getManageableCompanyIds(user);

    if (manageableCompanyIds.length === 0) {
      return [];
    }

    const memberships = await this.prisma.membership.findMany({
      where: {
        companyId: { in: manageableCompanyIds },
        role: MembershipRole.USER,
        status: { not: MembershipStatus.REMOVED },
        user: {
          systemRole: SystemRole.STANDARD,
        },
      },
      include: WorkspaceUserMembershipInclude,
      orderBy: [{ user: { name: 'asc' } }, { companyId: 'asc' }],
    });

    const sharedUserIds = await this.findSharedUserIds(
      memberships.map(({ userId }) => userId),
      manageableCompanyIds,
    );

    return mapWorkspaceUserMemberships(memberships, sharedUserIds);
  }

  async findAvailableEmployeeParties(user: AuthUser, companyId: number, branchUnitId: number) {
    await this.ensureCanManageCompanies(user, [companyId]);
    const partyClient = (this.booksPrismaProvider ? this.booksPrisma : this.prisma) as any;
    const [parties, numberingSource] = await Promise.all([
      partyClient.party.findMany({
        where: { companyId, deletedAt: null, userId: null, classification: PartyClassification.INDIVIDUAL },
        select: { id: true, partyCodeNo: true, partyName: true, firstName: true, middleName: true, lastName: true, suffixName: true, partyTypes: true },
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }, { id: 'asc' }],
      }),
      this.booksCompanyProvisioningService.resolveWorkspaceUserPartyNumberingSource(partyClient, companyId, branchUnitId),
    ]);
    return {
      inputMode: numberingSource.inputMode,
      parties: parties.map((party: any) => ({
        id: party.id.toString(),
        companyId,
        code: party.partyCodeNo,
        name: [party.firstName, party.middleName, party.lastName, party.suffixName].filter(Boolean).join(' ') || party.partyName || party.partyCodeNo,
        isEmployee: party.partyTypes.includes(PartyType.EMPLOYEE),
      })),
    };
  }

  async create(user: AuthUser, dto: CreateWorkspaceUserDto) {
    const { assignments, manageableCompanyIds } = await this.validateAssignments(user, dto);
    const actor = await this.getActor(user.id);
    const normalizedEmail = normalizeEmail(dto.email) as string;
    const existingUser = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true },
    });

    if (existingUser) {
      throw new ConflictException('This email already has a Gr8Books account. Choose Add existing account instead.');
    }

    // Each company this user joins may charge a prorated add-on seat; the payment is consumed with the create.
    const addOnPaymentAttemptIds: number[] = [];
    const freeAddOnCompanyIds: number[] = [];

    for (const assignment of assignments) {
      const paymentAttemptId = await this.billingService.requireAddOnPayment(user, {
        companyId: assignment.companyId,
        purpose: BillingPaymentPurpose.ADDITIONAL_USER,
        paymentAttemptId: dto.addOnPayments?.find((payment) => payment.companyId === assignment.companyId)?.paymentAttemptId,
      });

      if (paymentAttemptId) {
        addOnPaymentAttemptIds.push(paymentAttemptId);
      } else {
        freeAddOnCompanyIds.push(assignment.companyId);
      }
    }

    const createdUser = await this.prisma.$transaction(async (tx) => {
      for (const paymentAttemptId of addOnPaymentAttemptIds) {
        await this.billingService.claimAddOnPaymentAttempt(tx, paymentAttemptId);
      }

      const workspaceUser = await tx.user.create({
        data: {
          email: normalizedEmail,
          passwordHash: null,
          name: dto.name.trim(),
          contactNumber: cleanOptional(dto.contactNumber),
          systemRole: SystemRole.STANDARD,
          status: UserStatus.PENDING_VERIFICATION,
        },
      });

      await this.replaceAssignments(tx, {
        actorUserId: user.id,
        manageableCompanyIds,
        targetUserId: workspaceUser.id,
        assignments,
      });
      await this.recordFreeAddOns(tx, user.id, freeAddOnCompanyIds, workspaceUser.name);

      await this.syncEmployeeParties(tx, workspaceUser.id, dto, assignments, workspaceUser.status === UserStatus.PENDING_VERIFICATION);

      await tx.$executeRaw`
        UPDATE "users"
        SET "updated_at" = NULL
        WHERE "id" = ${workspaceUser.id}
      `;

      return workspaceUser;
    });

    await this.billingService.notifyAddOnPurchased(user.id, addOnPaymentAttemptIds);
    const memberships = await this.findUserMemberships(createdUser.id, manageableCompanyIds);
    await this.recordUserAssignmentLogs({
      action: 'CREATE',
      actorUserId: user.id,
      assignments,
      description: `Workspace user ${createdUser.email} was invited.`,
      targetUserId: createdUser.id,
    });

    if (createdUser.status === UserStatus.PENDING_VERIFICATION) {
      await this.sendUserInvitationEmail(actor, createdUser, assignments);
    }

    return mapWorkspaceUserMemberships(memberships)[0];
  }

  private async recordFreeAddOns(tx: Prisma.TransactionClient, ownerUserId: number, companyIds: number[], itemName: string) {
    for (const companyId of companyIds) {
      await this.billingService.recordFreeAddOn(tx, { companyId, ownerUserId, purpose: BillingPaymentPurpose.ADDITIONAL_USER, itemName });
    }
  }

  async addExisting(user: AuthUser, dto: AddExistingWorkspaceUserDto) {
    const { assignments, manageableCompanyIds } = await this.validateAssignments(user, dto);
    const actor = await this.getActor(user.id);
    const target = await this.prisma.user.findUnique({
      where: { email: normalizeEmail(dto.email) as string },
      select: { id: true, email: true, name: true, contactNumber: true, status: true, systemRole: true },
    });

    if (!target) {
      throw new NotFoundException('No Gr8Books account uses this email. Choose New user account instead.');
    }

    if (target.id === user.id) {
      throw new BadRequestException('You already have access to this workspace.');
    }

    if (target.systemRole !== SystemRole.STANDARD) {
      throw new BadRequestException("This account can't be added to a workspace.");
    }

    if (target.status === UserStatus.SUSPENDED) {
      throw new BadRequestException("This account is suspended and can't be added.");
    }

    // Login sends an account with no memberships to onboarding; adding one here would skip its unfinished setup.
    if ((await this.prisma.membership.count({ where: { userId: target.id } })) === 0) {
      throw new BadRequestException("This person hasn't finished setting up their Gr8Books account yet. Ask them to finish, or add them after.");
    }

    const existingAccess = await this.prisma.membership.findFirst({
      where: { userId: target.id, companyId: { in: manageableCompanyIds }, status: { not: MembershipStatus.REMOVED } },
      select: { companyId: true },
    });

    if (existingAccess) {
      throw new ConflictException('This person already has access in this workspace. Edit them instead.');
    }

    const addOnPaymentAttemptIds: number[] = [];
    const freeAddOnCompanyIds: number[] = [];

    for (const assignment of assignments) {
      const paymentAttemptId = await this.billingService.requireAddOnPayment(user, {
        companyId: assignment.companyId,
        purpose: BillingPaymentPurpose.ADDITIONAL_USER,
        paymentAttemptId: dto.addOnPayments?.find((payment) => payment.companyId === assignment.companyId)?.paymentAttemptId,
      });

      if (paymentAttemptId) {
        addOnPaymentAttemptIds.push(paymentAttemptId);
      } else {
        freeAddOnCompanyIds.push(assignment.companyId);
      }
    }

    const isPending = target.status === UserStatus.PENDING_VERIFICATION;
    // A never-activated account accepts by activating, so only an active account gets an invitation to answer.
    const isInvitation = Boolean(dto.requireAcceptance) && !isPending;
    const memberAssignments = assignments.map((assignment) => ({ ...assignment, isInvitation }));

    await this.prisma.$transaction(async (tx) => {
      for (const paymentAttemptId of addOnPaymentAttemptIds) {
        await this.billingService.claimAddOnPaymentAttempt(tx, paymentAttemptId);
      }

      await this.replaceAssignments(tx, {
        actorUserId: user.id,
        manageableCompanyIds,
        targetUserId: target.id,
        assignments: memberAssignments,
      });
      await this.recordFreeAddOns(tx, user.id, freeAddOnCompanyIds, target.name);

      await this.syncEmployeeParties(
        tx,
        target.id,
        { ...dto, email: target.email, name: target.name, contactNumber: target.contactNumber ?? undefined },
        memberAssignments,
        isPending,
      );
    });

    await this.billingService.notifyAddOnPurchased(user.id, addOnPaymentAttemptIds);
    const memberships = await this.findUserMemberships(target.id, manageableCompanyIds);
    await this.recordUserAssignmentLogs({
      action: 'CREATE',
      actorUserId: user.id,
      assignments,
      description: `Existing account ${target.email} was ${isInvitation ? 'invited' : 'added'}.`,
      targetUserId: target.id,
    });

    if (isPending) {
      await this.sendUserInvitationEmail(actor, target, assignments);
    } else if (isInvitation) {
      await this.sendCompanyInvitation(actor, target, assignments);
    } else {
      await this.sendUserAddedEmail(actor, target, assignments);
    }

    return mapWorkspaceUserMemberships(memberships, await this.findSharedUserIds([target.id], manageableCompanyIds))[0];
  }

  async update(user: AuthUser, userId: number, dto: UpdateWorkspaceUserDto) {
    const { assignments, manageableCompanyIds } = await this.validateAssignments(user, dto, userId);
    const normalizedEmail = normalizeEmail(dto.email) as string;
    const existingUser = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, contactNumber: true, status: true },
    });

    // Only users with access in this admin's workspace can be edited here.
    const accessInWorkspace = existingUser
      ? await this.prisma.membership.findFirst({
          where: { userId, companyId: { in: manageableCompanyIds }, status: { not: MembershipStatus.REMOVED } },
          select: { companyId: true },
        })
      : null;

    if (!existingUser || !accessInWorkspace) {
      throw new NotFoundException('Workspace user not found.');
    }

    // A shared account also belongs to another workspace, so its profile and email are not this admin's to change.
    const sharedUserIds = await this.findSharedUserIds([userId], manageableCompanyIds);
    const isSharedAccount = sharedUserIds.has(userId);

    const emailChanged = normalizedEmail !== existingUser.email;

    if (emailChanged && isSharedAccount) {
      throw new BadRequestException("This account also belongs to another workspace, so its email can't be changed here.");
    }

    if (emailChanged && existingUser.status !== UserStatus.PENDING_VERIFICATION) {
      throw new BadRequestException('Email can only be changed before the user activates the account.');
    }

    if (emailChanged) {
      const userWithNewEmail = await this.prisma.user.findUnique({
        where: { email: normalizedEmail },
        select: { id: true },
      });

      if (userWithNewEmail) {
        throw new ConflictException('Email is already in use.');
      }
    }

    // Joining another company adds a seat, so it is blocked while the User add-on is inactive.
    const currentMemberships = await this.prisma.membership.findMany({
      where: { userId, status: { not: MembershipStatus.REMOVED } },
      select: { companyId: true, status: true },
    });
    const currentCompanyIds = currentMemberships.map(({ companyId }) => companyId);

    if (assignments.some(({ companyId }) => !currentCompanyIds.includes(companyId)) && !(await this.billingService.getUsageAddOnAvailability()).user) {
      throw new ForbiddenException({
        statusCode: HttpStatus.FORBIDDEN,
        code: 'ADDON_UNAVAILABLE',
        message: 'Additional users are not available for purchase right now.',
      });
    }

    // Editing must not accept on the person's behalf: open invitations stay open, and until they join a company
    // in this workspace, any company added here is an invitation too.
    const workspaceMemberships = currentMemberships.filter(({ companyId }) => manageableCompanyIds.includes(companyId));
    const hasOnlyInvitations = workspaceMemberships.length > 0 && workspaceMemberships.every(({ status }) => status === MembershipStatus.INVITED);
    const memberAssignments = assignments.map((assignment) => {
      const current = workspaceMemberships.find(({ companyId }) => companyId === assignment.companyId);
      return { ...assignment, isInvitation: current ? current.status === MembershipStatus.INVITED : hasOnlyInvitations };
    });
    const newInvitations = memberAssignments.filter(({ companyId, isInvitation }) => isInvitation && !currentCompanyIds.includes(companyId));

    const updatedUser = await this.prisma.$transaction(async (tx) => {
      const workspaceUser = await tx.user.update({
        where: { id: userId },
        data: {
          email: emailChanged ? normalizedEmail : undefined,
          name: isSharedAccount ? undefined : dto.name.trim(),
          contactNumber: isSharedAccount ? undefined : cleanOptional(dto.contactNumber),
        },
      });

      if (emailChanged) {
        await tx.userAuthIdentity.updateMany({
          where: { userId: workspaceUser.id },
          data: { email: normalizedEmail },
        });
      }

      await this.replaceAssignments(tx, {
        actorUserId: user.id,
        manageableCompanyIds,
        targetUserId: workspaceUser.id,
        assignments: memberAssignments,
      });

      const partyDto = isSharedAccount ? { ...dto, name: existingUser.name, contactNumber: existingUser.contactNumber ?? undefined } : dto;
      await this.syncEmployeeParties(tx, workspaceUser.id, partyDto, memberAssignments, workspaceUser.status === UserStatus.PENDING_VERIFICATION);

      return workspaceUser;
    });

    const memberships = await this.findUserMemberships(updatedUser.id, manageableCompanyIds);
    await this.recordUserAssignmentLogs({
      action: 'UPDATE',
      actorUserId: user.id,
      assignments,
      description: `Workspace user ${updatedUser.email} was updated.`,
      targetUserId: updatedUser.id,
    });

    if (emailChanged && updatedUser.status === UserStatus.PENDING_VERIFICATION) {
      const actor = await this.getActor(user.id);
      await this.sendUserInvitationEmail(actor, updatedUser, assignments);
    }

    if (newInvitations.length > 0) {
      await this.sendCompanyInvitation(await this.getActor(user.id), updatedUser, newInvitations);
    }

    return mapWorkspaceUserMemberships(memberships, sharedUserIds)[0];
  }

  async resendInvitation(user: AuthUser, userId: number) {
    const manageableCompanyIds = await this.getManageableCompanyIds(user);

    if (manageableCompanyIds.length === 0) {
      throw new ForbiddenException('Admin access is required to resend invites.');
    }

    const targetUser = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        status: true,
        memberships: {
          where: {
            companyId: { in: manageableCompanyIds },
            status: { not: MembershipStatus.REMOVED },
          },
          select: {
            companyId: true,
            status: true,
            company: {
              select: {
                name: true,
              },
            },
          },
        },
      },
    });

    if (!targetUser || targetUser.memberships.length === 0) {
      throw new NotFoundException('Workspace user not found.');
    }

    const isPending = targetUser.status === UserStatus.PENDING_VERIFICATION;
    const invitations = targetUser.memberships.filter(({ status }) => status === MembershipStatus.INVITED);

    if (!isPending && invitations.length === 0) {
      throw new BadRequestException('Invitation can only be resent to pending users.');
    }

    const actor = await this.getActor(user.id);

    if (isPending) {
      await this.sendUserInvitationEmail(
        actor,
        targetUser,
        targetUser.memberships.map((membership) => membership.company.name),
      );
    } else {
      await this.sendCompanyInvitation(actor, targetUser, invitations);
    }

    await this.recordUserAssignmentLogs({
      action: 'CREATE',
      actorUserId: user.id,
      assignments: (isPending ? manageableCompanyIds : invitations.map(({ companyId }) => companyId)).map((companyId) => ({
        accessScope: AccessScopeLevel.COMPANY,
        companyId,
        unitIds: [],
      })),
      description: `Invitation was resent to ${targetUser.email}.`,
      targetUserId: targetUser.id,
    });

    return {
      message: `Invitation sent to ${targetUser.email}.`,
    };
  }

  async cancelInvitation(user: AuthUser, userId: number) {
    const manageableCompanyIds = await this.getManageableCompanyIds(user);

    if (manageableCompanyIds.length === 0) {
      throw new ForbiddenException('Admin access is required to cancel invites.');
    }

    const targetUser = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        status: true,
        memberships: {
          where: {
            status: { not: MembershipStatus.REMOVED },
          },
          select: {
            companyId: true,
            status: true,
          },
        },
      },
    });

    if (!targetUser || targetUser.memberships.length === 0) {
      throw new NotFoundException('Workspace user not found.');
    }

    const manageableCompanyIdSet = new Set(manageableCompanyIds);

    if (targetUser.status !== UserStatus.PENDING_VERIFICATION) {
      // The account is in use elsewhere, so only this workspace's unanswered invitations are withdrawn.
      const invitedCompanyIds = targetUser.memberships
        .filter(({ companyId, status }) => status === MembershipStatus.INVITED && manageableCompanyIdSet.has(companyId))
        .map(({ companyId }) => companyId);

      if (invitedCompanyIds.length === 0) {
        throw new BadRequestException('Only pending invitations can be cancelled.');
      }

      const description = `Invitation for ${targetUser.email} was cancelled.`;
      await this.withdrawInvitations(targetUser.id, invitedCompanyIds);
      await this.recordInvitationLog('DELETE', user.id, targetUser.id, invitedCompanyIds, description);

      return { id: targetUser.id, message: description };
    }

    const hasBlockedMembership = targetUser.memberships.some((membership) => !manageableCompanyIdSet.has(membership.companyId));

    if (hasBlockedMembership) {
      throw new ForbiddenException('Admin access is required for every company assigned to this pending user.');
    }

    await this.recordUserAssignmentLogs({
      action: 'DELETE',
      actorUserId: user.id,
      assignments: targetUser.memberships.map((membership) => ({
        accessScope: AccessScopeLevel.COMPANY,
        companyId: membership.companyId,
        unitIds: [],
      })),
      description: `Invitation for ${targetUser.email} was cancelled.`,
    });

    const cleanupResult = await this.booksCompanyProvisioningService.deletePendingWorkspaceUserParties(targetUser.id);
    if (!cleanupResult.success) throw cleanupResult.error;

    await this.prisma.user.delete({
      where: { id: targetUser.id },
    });

    return {
      id: targetUser.id,
      message: `Invitation for ${targetUser.email} was cancelled.`,
    };
  }

  /** Invitations belong to the person, so these ignore the active company and only ever touch the caller's own rows. */
  async findMyInvitations(user: AuthUser) {
    const invitations = await this.prisma.membership.findMany({
      where: { userId: user.id, status: MembershipStatus.INVITED },
      select: {
        companyId: true,
        invitedAt: true,
        createdAt: true,
        company: { select: { name: true } },
        invitedBy: { select: { name: true } },
      },
      orderBy: { invitedAt: 'desc' },
    });

    return invitations.map(({ company, companyId, createdAt, invitedAt, invitedBy }) => ({
      companyId,
      companyName: company.name,
      invitedByName: invitedBy?.name ?? null,
      invitedAt: invitedAt ?? createdAt,
    }));
  }

  async acceptInvitation(user: AuthUser, companyId: number) {
    const invitation = await this.getInvitation(user.id, companyId);
    const { company } = invitation;

    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.membership.updateMany({
        where: { userId: user.id, companyId, status: MembershipStatus.INVITED },
        data: { status: MembershipStatus.ACTIVE, joinedAt: new Date() },
      });
      if (count === 0) throw new NotFoundException(InvitationUnavailableMessage);

      const partyResult = await this.booksCompanyProvisioningService.activateWorkspaceUserParties(user.id, [companyId]);
      if (!partyResult.success) throw partyResult.error;
    });

    await this.recordInvitationLog('UPDATE', user.id, user.id, [companyId], 'Company invitation was accepted.');
    this.signalInvitationChange(user.id);
    await this.notifyInvitationAccepted(companyId, invitation);

    return { message: `You joined ${company.name}.` };
  }

  async declineInvitation(user: AuthUser, companyId: number) {
    const invitation = await this.getInvitation(user.id, companyId);

    await this.withdrawInvitations(user.id, [companyId]);
    await this.recordInvitationLog('DELETE', user.id, user.id, [companyId], 'Company invitation was declined.');
    await this.notifyInvitationDeclined(companyId, invitation);

    return { message: `You declined the invitation to ${invitation.company.name}.` };
  }

  private async getInvitation(userId: number, companyId: number) {
    const invitation = await this.prisma.membership.findFirst({
      where: { userId, companyId, status: MembershipStatus.INVITED },
      select: {
        invitedByUserId: true,
        company: { select: { name: true, createdByUser: { select: { id: true, name: true, email: true } } } },
        user: { select: { name: true, email: true } },
      },
    });

    if (!invitation) throw new NotFoundException(InvitationUnavailableMessage);

    return invitation;
  }

  /** The owner and the inviter, each only while still an active admin, hear about an answer; with neither, every active admin does. */
  private async findInvitationAnswerRecipients(companyId: number, { company, invitedByUserId, user }: InvitationRecord) {
    const admins = (
      await this.prisma.membership.findMany({
        where: { companyId, role: MembershipRole.ADMIN, status: MembershipStatus.ACTIVE },
        select: { user: { select: { id: true, name: true, email: true } } },
      })
    ).map((membership) => membership.user);

    return resolveOwnerRecipients({
      owner: admins.find(({ id }) => id === company.createdByUser?.id),
      actor: admins.find(({ id }) => id === invitedByUserId),
      fallback: admins,
      excludeEmail: user.email,
    });
  }

  /** The acceptance is already saved, so a delivery failure is only logged. */
  private async notifyInvitationAccepted(companyId: number, invitation: InvitationRecord) {
    try {
      const recipients = await this.findInvitationAnswerRecipients(companyId, invitation);

      for (const recipient of recipients) {
        void this.authMailService
          .sendWorkspaceUserActivated(recipient.email, recipient.name, invitation.user.name, invitation.user.email, [invitation.company.name])
          .catch((error: unknown) => this.logger.warn(`Unable to queue accepted invitation email for user ${recipient.id}: ${getErrorMessage(error)}`));
      }
    } catch (error) {
      this.logger.warn(`Unable to notify admins of an accepted invitation to company ${companyId}: ${getErrorMessage(error)}`);
    }
  }

  /** The decline is already saved, so a delivery failure is only logged. */
  private async notifyInvitationDeclined(companyId: number, invitation: InvitationRecord) {
    const { company, user } = invitation;

    try {
      const recipients = await this.findInvitationAnswerRecipients(companyId, invitation);
      const usersUrl = new URL('/workspace/users-management', this.resolveFrontendUrl()).toString();

      for (const recipient of recipients) {
        void this.authMailService
          .sendWorkspaceInvitationDeclined(recipient.email, recipient.name, user.name, user.email, company.name, usersUrl)
          .catch((error: unknown) => this.logger.warn(`Unable to queue declined invitation email for user ${recipient.id}: ${getErrorMessage(error)}`));
      }

      await this.booksPrisma.userNotification.createMany({
        data: recipients.map(({ id }) => ({
          id: randomUUID(),
          companyId,
          userId: id,
          title: 'Invitation declined',
          body: `${user.name} declined the invitation to join ${company.name}.`.slice(0, 500),
          moduleScope: WorkspaceUserNotificationScope,
          referenceId: user.email.slice(0, 100),
        })),
      });
      recipients.forEach(({ id }) => this.signalInvitationChange(id));
    } catch (error) {
      this.logger.warn(`Unable to notify admins of a declined invitation to company ${companyId}: ${getErrorMessage(error)}`);
    }
  }

  private async withdrawInvitations(userId: number, companyIds: number[]) {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.membership.deleteMany({
        where: { userId, companyId: { in: companyIds }, status: MembershipStatus.INVITED },
      });
      // Rolls back when any of them was accepted meanwhile, so a joined person keeps their employee party.
      if (count !== companyIds.length) throw new NotFoundException(InvitationUnavailableMessage);

      const partyResult = await this.booksCompanyProvisioningService.deletePendingWorkspaceUserParties(userId, companyIds);
      if (!partyResult.success) throw partyResult.error;
    });
    this.signalInvitationChange(userId);
  }

  private recordInvitationLog(action: string, actorUserId: number, targetUserId: number, companyIds: number[], description: string) {
    return this.recordUserAssignmentLogs({
      action,
      actorUserId,
      assignments: companyIds.map((companyId) => ({ accessScope: AccessScopeLevel.COMPANY, companyId, unitIds: [] })),
      description,
      targetUserId,
    });
  }

  private signalInvitationChange(userId: number) {
    this.realtime.emit(RealtimeRooms.user(userId), 'notifications.changed', { source: 'invitation' });
  }

  private async syncEmployeeParties(
    tx: Prisma.TransactionClient,
    userId: number,
    dto: Pick<CreateWorkspaceUserDto, 'name' | 'email' | 'contactNumber' | 'partyAssignments'>,
    assignments: { companyId: number; unitIds: number[]; isInvitation?: boolean }[],
    pendingVerification = false,
  ) {
    const result = await this.booksCompanyProvisioningService.syncWorkspaceUserParties(tx, {
      userId,
      name: dto.name,
      email: dto.email,
      contactNumber: dto.contactNumber,
      pendingVerification,
      assignments,
      partySelections: dto.partyAssignments,
    });
    if (!result.success) throw result.error;
  }

  private async validateAssignments(user: AuthUser, dto: Pick<CreateWorkspaceUserDto, 'companyAssignments'>, existingUserId?: number) {
    const assignments = dto.companyAssignments.map((assignment) => {
      const unitMap = new Map<number, number | null>();
      if (assignment.unitAssignments) {
        for (const ua of assignment.unitAssignments) {
          unitMap.set(ua.unitId, ua.companyRoleId ?? null);
        }
      }
      const rawUnitIds = assignment.unitIds ?? assignment.unitAssignments?.map((u) => u.unitId) ?? [];
      const unitIds = [...new Set(rawUnitIds)];
      return {
        companyId: assignment.companyId,
        unitIds,
        unitAssignments: unitIds.map((unitId) => ({
          unitId,
          companyRoleId: unitMap.get(unitId) ?? assignment.companyRoleId ?? null,
        })),
        role: assignment.role,
        companyRoleId: assignment.companyRoleId,
      };
    });

    const companyIds = [...new Set(assignments.map(({ companyId }) => companyId))];

    if (companyIds.length !== assignments.length) {
      throw new BadRequestException('Company assignments must be unique.');
    }

    await this.ensureCanManageCompanies(user, companyIds);

    const companies = await this.prisma.company.findMany({
      where: {
        id: { in: companyIds },
      },
      select: {
        id: true,
        name: true,
        isActive: true,
        status: true,
        subscriptions: {
          take: 1,
          orderBy: { createdAt: 'desc' },
          select: { status: true },
        },
      },
    });

    for (const company of companies) {
      if (!company.isActive || company.status !== CompanyStatus.ACTIVE) {
        throw new BadRequestException(`Cannot assign users to company ${company.name} because it is inactive.`);
      }

      const latestSub = company.subscriptions?.[0];
      if (latestSub && latestSub.status !== SubscriptionStatus.ACTIVE && latestSub.status !== SubscriptionStatus.TRIALING) {
        throw new BadRequestException(
          `Cannot assign users to company ${company.name} because its subscription is ${latestSub.status.toLowerCase().replace('_', ' ')}.`,
        );
      }
    }

    const units = await this.prisma.companyUnit.findMany({
      where: {
        id: { in: assignments.flatMap(({ unitIds }) => unitIds) },
        isActive: true,
      },
      select: { id: true, companyId: true, type: true },
    });

    const unitById = new Map(units.map((unit) => [unit.id, unit]));

    for (const assignment of assignments) {
      if (assignment.unitIds.length === 0) {
        throw new BadRequestException('Select at least one head office, branch, or satellite.');
      }

      for (const unitId of assignment.unitIds) {
        const unit = unitById.get(unitId);

        if (!unit || unit.companyId !== assignment.companyId) {
          throw new BadRequestException('Selected branch or satellite does not belong to the selected company.');
        }
      }
    }

    await this.ensureAssignableCompanyRoles(assignments, existingUserId);

    return {
      assignments: assignments.map((assignment) => ({
        ...assignment,
        role: assignment.role ?? MembershipRole.USER,
        companyRoleId: assignment.companyRoleId ?? null,
        accessScope: getAccessScope(assignment.unitIds.map((unitId) => unitById.get(unitId)?.type)),
      })),
      manageableCompanyIds: await this.getManageableCompanyIds(user),
    };
  }

  /** Roles must belong to the company and be active; an inactive role is only kept by a user who already holds it. */
  private async ensureAssignableCompanyRoles(
    assignments: { companyId: number; companyRoleId?: number | null; unitAssignments: { companyRoleId: number | null }[] }[],
    existingUserId?: number,
  ) {
    const roleIdsOf = (a: (typeof assignments)[number]) =>
      [a.companyRoleId, ...a.unitAssignments.map(({ companyRoleId }) => companyRoleId)].filter((id): id is number => id != null);
    const roleIds = [...new Set(assignments.flatMap(roleIdsOf))];
    if (roleIds.length === 0) return;

    const heldBy = existingUserId === undefined ? false : { where: { userId: existingUserId }, select: { userId: true }, take: 1 };
    const roles = await this.prisma.companyRole.findMany({
      where: { id: { in: roleIds } },
      select: { id: true, companyId: true, name: true, isActive: true, memberships: heldBy, unitAccess: heldBy },
    });
    const roleById = new Map(roles.map((role) => [role.id, role]));

    for (const assignment of assignments) {
      for (const roleId of roleIdsOf(assignment)) {
        const role = roleById.get(roleId);
        if (!role || role.companyId !== assignment.companyId) {
          throw new BadRequestException('Selected role is not available for this company.');
        }
        const isHeld = Boolean(role.memberships?.length || role.unitAccess?.length);
        if (!role.isActive && !isHeld) {
          throw new BadRequestException(`Role "${role.name}" is inactive and can no longer be assigned.`);
        }
      }
    }
  }

  private async replaceAssignments(
    tx: Prisma.TransactionClient,
    input: {
      actorUserId: number;
      manageableCompanyIds: number[];
      targetUserId: number;
      assignments: {
        companyId: number;
        unitIds: number[];
        unitAssignments: { unitId: number; companyRoleId: number | null }[];
        accessScope: AccessScopeLevel;
        role?: MembershipRole;
        companyRoleId?: number | null;
        isInvitation?: boolean;
      }[];
    },
  ) {
    const assignedCompanyIds = input.assignments.map(({ companyId }) => companyId);

    await tx.membership.deleteMany({
      where: {
        userId: input.targetUserId,
        companyId: {
          in: input.manageableCompanyIds.filter((companyId) => !assignedCompanyIds.includes(companyId)),
        },
      },
    });

    for (const assignment of input.assignments) {
      const role = assignment.role ?? MembershipRole.USER;
      const status = assignment.isInvitation ? MembershipStatus.INVITED : MembershipStatus.ACTIVE;
      const primaryCompanyRoleId = assignment.unitAssignments[0]?.companyRoleId ?? assignment.companyRoleId ?? null;

      await tx.membership.upsert({
        where: {
          userId_companyId: {
            userId: input.targetUserId,
            companyId: assignment.companyId,
          },
        },
        update: {
          role,
          companyRoleId: primaryCompanyRoleId,
          status,
          accessScope: assignment.accessScope,
          invitedByUserId: input.actorUserId,
          invitedAt: new Date(),
        },
        create: {
          userId: input.targetUserId,
          companyId: assignment.companyId,
          role,
          companyRoleId: primaryCompanyRoleId,
          status,
          accessScope: assignment.accessScope,
          invitedByUserId: input.actorUserId,
          invitedAt: new Date(),
        },
      });

      await tx.membershipUnitAccess.deleteMany({
        where: {
          userId: input.targetUserId,
          companyId: assignment.companyId,
        },
      });

      await tx.membershipUnitAccess.createMany({
        data: assignment.unitAssignments.map(({ unitId, companyRoleId }) => ({
          userId: input.targetUserId,
          companyId: assignment.companyId,
          unitId,
          companyRoleId: companyRoleId ?? null,
        })),
        skipDuplicates: true,
      });
    }
  }

  private async findUserMemberships(userId: number, companyIds: number[]) {
    return this.prisma.membership.findMany({
      where: {
        userId,
        companyId: { in: companyIds },
        status: { not: MembershipStatus.REMOVED },
      },
      include: WorkspaceUserMembershipInclude,
      orderBy: { companyId: 'asc' },
    });
  }

  private async recordUserAssignmentLogs(input: {
    action: string;
    actorUserId: number;
    assignments: {
      companyId: number;
      unitIds: number[];
      accessScope: AccessScopeLevel;
    }[];
    description: string;
    targetUserId?: number;
  }) {
    const unitIds = input.assignments.flatMap((assignment) => assignment.unitIds);
    const units =
      unitIds.length > 0
        ? await this.prisma.companyUnit.findMany({
            where: { id: { in: unitIds } },
            select: { id: true, name: true },
          })
        : [];
    const unitNameById = new Map(units.map((unit) => [unit.id, unit.name]));

    for (const assignment of input.assignments) {
      const branchNames = assignment.unitIds.map((unitId) => unitNameById.get(unitId)).filter(Boolean);

      await this.auditLogsService.record({
        actorUserId: input.actorUserId,
        action: input.action,
        companyId: assignment.companyId,
        entityType: 'WorkspaceUser',
        entityId: input.targetUserId,
        metadata: {
          branchId: assignment.unitIds.length === 1 ? String(assignment.unitIds[0]) : 'workspace',
          branchName: branchNames.length === 1 ? branchNames[0] : branchNames.length > 1 ? 'Multiple branches' : 'Workspace',
          description: input.description,
          module: 'User Management',
        },
      });
    }
  }

  private async findSharedUserIds(userIds: number[], manageableCompanyIds: number[]) {
    if (userIds.length === 0) {
      return new Set<number>();
    }

    const outsideMemberships = await this.prisma.membership.findMany({
      where: {
        userId: { in: [...new Set(userIds)] },
        companyId: { notIn: manageableCompanyIds },
        status: { not: MembershipStatus.REMOVED },
      },
      select: { userId: true },
    });

    return new Set(outsideMemberships.map(({ userId }) => userId));
  }

  private async getManageableCompanyIds(user: AuthUser) {
    if (user.role === AppRole.SUPER_ADMIN) {
      const companies = await this.prisma.company.findMany({
        select: { id: true },
      });

      return companies.map((company) => company.id);
    }

    const memberships = await this.prisma.membership.findMany({
      where: {
        userId: user.id,
        role: MembershipRole.ADMIN,
        status: MembershipStatus.ACTIVE,
      },
      select: { companyId: true },
    });

    return memberships.map((membership) => membership.companyId);
  }

  private async ensureCanManageCompanies(user: AuthUser, companyIds: number[]) {
    if (user.role === AppRole.SUPER_ADMIN) {
      return;
    }

    const manageableCompanyIds = await this.getManageableCompanyIds(user);
    const manageableCompanyIdSet = new Set(manageableCompanyIds);
    const hasBlockedCompany = companyIds.some((companyId) => !manageableCompanyIdSet.has(companyId));

    if (hasBlockedCompany) {
      throw new ForbiddenException('Admin access is required for every selected company.');
    }
  }

  private async getActor(userId: number) {
    const actor = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, name: true },
    });

    if (!actor) {
      throw new ForbiddenException('Sign in again before managing users.');
    }

    return actor;
  }

  private async sendUserInvitationEmail(
    actor: { email: string; name: string },
    user: { id: number; email: string; name: string },
    assignmentsOrCompanyNames: { companyId: number }[] | string[],
  ) {
    const companyNames =
      typeof assignmentsOrCompanyNames[0] === 'string'
        ? (assignmentsOrCompanyNames as string[])
        : await this.getCompanyNamesForAssignments(assignmentsOrCompanyNames as { companyId: number }[]);
    const inviteToken = await this.authService.createWorkspaceInviteToken(user.id, user.email);
    const activationUrl = this.buildActivationUrl(user.email, inviteToken.rawToken);

    void this.authMailService.sendWorkspaceUserInvitation(user.email, user.name, actor.name, companyNames, activationUrl).catch((error: unknown) => {
      this.logger.warn(`Unable to queue workspace invitation email for user ${user.id}: ${error instanceof Error ? error.message : 'Unknown error'}`);
    });
  }

  private async sendUserAddedEmail(
    actor: { email: string; name: string },
    user: { id: number; email: string; name: string },
    assignments: { companyId: number }[],
  ) {
    const companyNames = await this.getCompanyNamesForAssignments(assignments);
    const signInUrl = new URL('/login', this.resolveFrontendUrl()).toString();

    void this.authMailService.sendWorkspaceUserAddedToCompany(user.email, user.name, actor.name, companyNames, signInUrl).catch((error: unknown) => {
      this.logger.warn(`Unable to queue workspace added email for user ${user.id}: ${error instanceof Error ? error.message : 'Unknown error'}`);
    });
  }

  private async sendCompanyInvitation(
    actor: { email: string; name: string },
    user: { id: number; email: string; name: string },
    assignments: { companyId: number }[],
  ) {
    this.signalInvitationChange(user.id);
    const companyNames = await this.getCompanyNamesForAssignments(assignments);
    // An account page opens for every signed-in user, even one with no active company, and carries the notification bell.
    const reviewUrl = new URL('/account/profile', this.resolveFrontendUrl()).toString();

    void this.authMailService.sendWorkspaceCompanyInvitation(user.email, user.name, actor.name, companyNames, reviewUrl).catch((error: unknown) => {
      this.logger.warn(`Unable to queue company invitation email for user ${user.id}: ${error instanceof Error ? error.message : 'Unknown error'}`);
    });
  }

  private async getCompanyNamesForAssignments(assignments: { companyId: number }[]) {
    const companies = await this.prisma.company.findMany({
      where: { id: { in: assignments.map(({ companyId }) => companyId) } },
      select: { name: true },
      orderBy: { name: 'asc' },
    });

    return companies.map((company) => company.name);
  }

  private buildActivationUrl(email: string, token: string) {
    const frontendUrl = this.resolveFrontendUrl();
    const url = new URL('/activate-account', frontendUrl);
    url.searchParams.set('email', email);
    url.searchParams.set('token', token);

    return url.toString();
  }

  private resolveFrontendUrl() {
    const appEnvironment = this.configService.get<string>('APP_ENV', 'local');
    const configuredUrl = this.configService.get<string>('FRONTEND_URL')?.trim();
    const corsOrigin = this.getFirstCorsAllowedOrigin();

    if (configuredUrl) {
      return configuredUrl.replace(/\/+$/, '');
    }

    if (corsOrigin) {
      return corsOrigin.replace(/\/+$/, '');
    }

    if (appEnvironment === 'local') {
      return 'http://localhost:3001';
    }

    throw new Error('A frontend origin is required before sending workspace user invitations. Set FRONTEND_URL or CORS_ALLOWED_ORIGINS.');
  }

  private getFirstCorsAllowedOrigin() {
    return this.configService
      .get<string>('CORS_ALLOWED_ORIGINS', '')
      .split(',')
      .map((origin) => origin.trim())
      .find((origin) => origin && origin !== '*');
  }
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Unknown error';
}

function getAccessScope(types: Array<CompanyUnitType | undefined>): AccessScopeLevel {
  if (types.every((type) => type === CompanyUnitType.SATELLITE)) {
    return AccessScopeLevel.SATELLITE;
  }

  return AccessScopeLevel.BRANCH;
}
