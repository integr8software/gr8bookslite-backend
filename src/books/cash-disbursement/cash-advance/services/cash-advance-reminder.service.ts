import { randomUUID } from 'node:crypto';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue, Worker } from 'bullmq';
import type { RedisOptions } from 'bullmq';
import { CashAdvanceStatus } from '#gr8neo/prisma/books';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { RealtimeService } from '../../../../core/realtime/realtime.service';
import { RealtimeRooms } from '../../../../core/realtime/realtime.constants';
import { CashAdvanceSettingsService, type CashAdvanceSettings } from '../settings/cash-advance-settings.service';

const QueueName = 'cash-advance-reminders';
const SchedulerId = 'ca-liquidation-reminders';
const CashAdvanceModuleCode = 'CA';
const DayMs = 86_400_000;

type ReminderSettings = Pick<CashAdvanceSettings, 'reminderEnabled' | 'reminderDaysBefore' | 'overdueAlertsEnabled'>;
type ReminderState = { liquidationDueAt: Date; liquidationReminderSentAt: Date | null; overdueAlertSentAt: Date | null };

/** Which notifications one released Cash Advance is due for at `now`. Each kind is sent once per due date. */
export function pickCashAdvanceNotifications(advance: ReminderState, settings: ReminderSettings, now: Date) {
  const due = advance.liquidationDueAt.getTime();
  const time = now.getTime();
  return {
    reminder: settings.reminderEnabled && !advance.liquidationReminderSentAt && time < due && time >= due - settings.reminderDaysBefore * DayMs,
    overdue: settings.overdueAlertsEnabled && !advance.overdueAlertSentAt && time >= due,
  };
}

function formatDueAt(value: Date) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Manila',
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(value);
}

/**
 * Daily (8:00 AM Manila) liquidation reminders to the Cash Advance creator and overdue alerts to the
 * active Cash Advance approval-rule approvers, as in-app notifications. Enabled by CASH_ADVANCE_REMINDER_QUEUE_ENABLED.
 */
@Injectable()
export class CashAdvanceReminderService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CashAdvanceReminderService.name);
  private queue?: Queue;
  private worker?: Worker;

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly moduleSettings: CashAdvanceSettingsService,
    private readonly realtime: RealtimeService,
    private readonly configService: ConfigService,
  ) {}

  private get prisma() {
    return this.prismaProvider.persistence;
  }

  async onModuleInit() {
    if (this.configService.get<string>('CASH_ADVANCE_REMINDER_QUEUE_ENABLED', 'false') !== 'true') {
      this.logger.log('Cash Advance reminder queue disabled; liquidation reminders and overdue alerts are not sent.');
      return;
    }
    const connection = this.getRedisConnectionOptions();
    this.queue = new Queue(QueueName, { connection });
    this.worker = new Worker(QueueName, () => this.run(), { connection, concurrency: 1 });
    this.worker.on('failed', (job, error) => this.logger.error(`Cash Advance reminder job ${job?.id ?? 'unknown'} failed: ${error.message}`, error.stack));
    await this.queue.upsertJobScheduler(
      SchedulerId,
      { pattern: '0 8 * * *', tz: 'Asia/Manila' },
      { name: 'run', opts: { removeOnComplete: 30, removeOnFail: 30 } },
    );
  }

  async onModuleDestroy() {
    await this.worker?.close();
    await this.queue?.close();
  }

  /** One pass over released, open Cash Advances. Returns how many notifications were written. */
  async run(now = new Date()) {
    const advances = await this.prisma.cashAdvance.findMany({
      where: { deletedAt: null, status: CashAdvanceStatus.POSTED, releasedAt: { not: null }, liquidationDueAt: { not: null } },
      select: {
        id: true,
        companyId: true,
        branchUnitId: true,
        transactionNo: true,
        partyNameSnapshot: true,
        createdByUserId: true,
        liquidationDueAt: true,
        liquidationReminderSentAt: true,
        overdueAlertSentAt: true,
      },
    });
    const settingsByScope = new Map<string, Promise<CashAdvanceSettings>>();
    const approversByCompany = new Map<number, Promise<number[]>>();
    const notifiedUsers = new Set<number>();
    let sent = 0;
    for (const advance of advances) {
      const dueAt = advance.liquidationDueAt!;
      const scope = `${advance.companyId}:${advance.branchUnitId ?? ''}`;
      if (!settingsByScope.has(scope)) settingsByScope.set(scope, this.moduleSettings.getCashAdvanceSettings(advance.companyId, advance.branchUnitId));
      const settings = await settingsByScope.get(scope)!;
      const pick = pickCashAdvanceNotifications({ ...advance, liquidationDueAt: dueAt }, settings, now);
      const label = `Cash Advance ${advance.transactionNo}${advance.partyNameSnapshot ? ` for ${advance.partyNameSnapshot}` : ''}`;
      if (pick.reminder) {
        const recipients = advance.createdByUserId ? [advance.createdByUserId] : [];
        sent += await this.notify(
          advance.id,
          'liquidationReminderSentAt',
          advance.companyId,
          recipients,
          now,
          {
            title: 'Cash Advance Liquidation Due',
            body: `${label} is due for liquidation on ${formatDueAt(dueAt)}.`,
            referenceId: advance.id.toString(),
          },
          notifiedUsers,
        );
      }
      if (pick.overdue) {
        if (!approversByCompany.has(advance.companyId)) approversByCompany.set(advance.companyId, this.approverUserIds(advance.companyId));
        sent += await this.notify(
          advance.id,
          'overdueAlertSentAt',
          advance.companyId,
          await approversByCompany.get(advance.companyId)!,
          now,
          {
            title: 'Cash Advance Overdue',
            body: `${label} was due for liquidation on ${formatDueAt(dueAt)} and is not yet settled.`,
            referenceId: advance.id.toString(),
          },
          notifiedUsers,
        );
      }
    }
    // Signal after every write has committed.
    for (const userId of notifiedUsers) this.realtime.emit(RealtimeRooms.user(userId), 'notifications.changed', { source: 'cash-advance' });
    return sent;
  }

  /** Claims the sent-at column first, so a second worker or rerun never sends the same notification twice. */
  private async notify(
    id: bigint,
    column: 'liquidationReminderSentAt' | 'overdueAlertSentAt',
    companyId: number,
    userIds: number[],
    now: Date,
    message: { title: string; body: string; referenceId: string },
    notifiedUsers: Set<number>,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.cashAdvance.updateMany({ where: { id, [column]: null }, data: { [column]: now } });
      if (!claimed.count || !userIds.length) return 0;
      await tx.userNotification.createMany({
        data: userIds.map((userId) => ({
          id: randomUUID(),
          companyId,
          userId,
          title: message.title,
          body: message.body.slice(0, 500),
          moduleScope: CashAdvanceModuleCode,
          referenceId: message.referenceId,
        })),
      });
      userIds.forEach((userId) => notifiedUsers.add(userId));
      return userIds.length;
    });
  }

  private async approverUserIds(companyId: number) {
    const rules = await this.prisma.approvalRule.findMany({
      where: { companyId, moduleScope: CashAdvanceModuleCode, status: 'Active' },
      select: { approverSetup: { select: { approvers: { select: { userId: true } } } } },
    });
    return [...new Set(rules.flatMap((rule) => rule.approverSetup.approvers.map((approver) => approver.userId)))];
  }

  // shortcut: copy of AiAssistantService/AuthMailService Redis options; extract a shared helper if a fourth queue appears.
  private getRedisConnectionOptions(): RedisOptions {
    const redisUrl = this.configService.get<string>('REDIS_URL');
    if (redisUrl) {
      const url = new URL(redisUrl);
      return {
        host: url.hostname,
        port: Number(url.port || 6379),
        username: url.username ? decodeURIComponent(url.username) : undefined,
        password: url.password ? decodeURIComponent(url.password) : undefined,
        db: url.pathname ? Number(url.pathname.replace('/', '') || 0) : undefined,
        tls: url.protocol === 'rediss:' ? {} : undefined,
        maxRetriesPerRequest: null,
      };
    }
    return {
      host: this.configService.get<string>('REDIS_HOST', '127.0.0.1'),
      port: Number(this.configService.get<string | number>('REDIS_PORT', 6379)),
      username: this.configService.get<string>('REDIS_USERNAME') || undefined,
      password: this.configService.get<string>('REDIS_PASSWORD') || undefined,
      db: Number(this.configService.get<string | number>('REDIS_DB', 0)),
      maxRetriesPerRequest: null,
    };
  }
}
