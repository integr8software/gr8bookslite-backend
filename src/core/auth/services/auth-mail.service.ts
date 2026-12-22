import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Job, Queue, Worker, type JobsOptions, type RedisOptions } from 'bullmq';
import { Resend, type CreateEmailOptions } from 'resend';
import { getConfiguredFrontendOrigin } from '../../../config/environment';
import { MailBannerAttachment } from './auth-mail-banner';
import { MailIconAttachments } from './auth-mail-icons';
import { MailLogoAttachment } from './auth-mail-logo';
import {
  buildAddOnPurchasedMail,
  buildCompanyCreatedMail,
  buildOnboardingCongratulationsMail,
  buildPasswordResetCodeMail,
  buildVerificationCodeMail,
  buildWorkspaceCompanyInvitationMail,
  buildWorkspaceInvitationDeclinedMail,
  buildWorkspaceUserActivatedMail,
  buildWorkspaceUserInvitationMail,
  type MailContent,
} from './auth-mail.template';

type MailJobName =
  | 'verification-code'
  | 'password-reset-code'
  | 'onboarding-congratulations'
  | 'company-created'
  | 'workspace-user-invitation'
  | 'workspace-user-activated'
  | 'workspace-user-added'
  | 'workspace-company-invitation'
  | 'workspace-invitation-declined'
  | 'addon-purchased';

export type AddOnPurchasedMailInput = Parameters<typeof buildAddOnPurchasedMail>[0];

type MailJobData =
  | ({ type: 'addon-purchased'; email: string } & AddOnPurchasedMailInput)
  | {
      type: 'verification-code';
      email: string;
      code: string;
    }
  | {
      type: 'password-reset-code';
      email: string;
      code: string;
    }
  | {
      type: 'onboarding-congratulations';
      email: string;
      recipientName: string;
      companyName: string;
    }
  | {
      type: 'company-created';
      email: string;
      recipientName: string;
      companyName: string;
    }
  | {
      type: 'workspace-user-invitation';
      email: string;
      recipientName: string;
      invitedByName: string;
      companyNames: string[];
      activationUrl: string;
    }
  | {
      type: 'workspace-user-activated';
      email: string;
      recipientName: string;
      activatedUserName: string;
      activatedUserEmail: string;
      companyNames: string[];
    }
  | {
      type: 'workspace-user-added';
      email: string;
      recipientName: string;
      addedByName: string;
      companyNames: string[];
      signInUrl: string;
    }
  | {
      type: 'workspace-company-invitation';
      email: string;
      recipientName: string;
      invitedByName: string;
      companyNames: string[];
      reviewUrl: string;
    }
  | {
      type: 'workspace-invitation-declined';
      email: string;
      recipientName: string;
      declinedUserName: string;
      declinedUserEmail: string;
      companyName: string;
      usersUrl: string;
    };

type MailProvider = 'resend' | 'log';

type MailPayload = MailContent & {
  to: string;
};

@Injectable()
export class AuthMailService implements OnModuleInit, OnModuleDestroy {
  private static readonly queueName = 'mail';

  private readonly logger = new Logger(AuthMailService.name);
  private readonly mailProvider: MailProvider;
  private readonly resendClient?: Resend;
  private readonly fromEmail: string;
  private readonly frontendUrl: string;
  private readonly codeExpiresInMinutes: number;
  private readonly queueEnabled: boolean;
  private readonly jobOptions: JobsOptions = {
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 5000,
    },
    removeOnComplete: {
      age: 60 * 60 * 24,
      count: 1000,
    },
    removeOnFail: {
      age: 60 * 60 * 24 * 7,
    },
  };
  private mailQueue?: Queue<MailJobData>;
  private mailWorker?: Worker<MailJobData>;

  constructor(private readonly configService: ConfigService) {
    this.queueEnabled = this.configService.get<string>('MAIL_QUEUE_ENABLED', 'false') === 'true';
    this.fromEmail = this.configService.get<string>('MAIL_FROM', 'no-reply@example.com');
    // validateEnvironment requires a frontend origin outside local, so the localhost fallback only applies to local development.
    this.frontendUrl =
      getConfiguredFrontendOrigin({
        FRONTEND_URL: this.configService.get<string>('FRONTEND_URL'),
        CORS_ALLOWED_ORIGINS: this.configService.get<string>('CORS_ALLOWED_ORIGINS'),
      }) ?? 'http://localhost:3001';
    // Same setting and default as AuthService.buildVerificationExpiry, which covers both verification and password reset codes.
    const codeExpiresInSeconds = Number(this.configService.get<string | number>('EMAIL_VERIFICATION_EXPIRES_IN_SECONDS', 300));
    this.codeExpiresInMinutes = Math.max(1, Math.floor(codeExpiresInSeconds / 60));
    const resendApiKey = this.configService.get<string>('RESEND_API_KEY')?.trim();

    if (resendApiKey) {
      this.resendClient = new Resend(resendApiKey);
      this.mailProvider = 'resend';
      return;
    }

    // Local fallback so development remains usable without a Resend API key.
    this.mailProvider = 'log';
  }

  onModuleInit() {
    this.logger.log(`Mail provider configured: ${this.mailProvider}.`);

    if (!this.queueEnabled) {
      this.logger.log('Mail queue disabled; emails will be sent inline.');
      return;
    }

    const connection = this.getRedisConnectionOptions();
    this.mailQueue = new Queue<MailJobData>(AuthMailService.queueName, {
      connection,
      defaultJobOptions: this.jobOptions,
    });
    this.mailWorker = new Worker<MailJobData>(AuthMailService.queueName, (job) => this.processMailJob(job), {
      connection,
      concurrency: this.getMailWorkerConcurrency(),
    });

    this.mailWorker.on('completed', (job) => {
      this.logger.debug(`Mail job ${job.id} completed: ${job.name}.`);
    });
    this.mailWorker.on('failed', (job, error) => {
      this.logger.error(`Mail job ${job?.id ?? 'unknown'} failed: ${error.message}`, error.stack);
    });

    this.logger.log('Mail queue enabled with BullMQ.');
  }

  async onModuleDestroy() {
    await this.mailWorker?.close();
    await this.mailQueue?.close();
  }

  async sendVerificationCode(email: string, code: string): Promise<void> {
    if (this.mailQueue) {
      await this.enqueueMail('verification-code', {
        type: 'verification-code',
        email,
        code,
      });
      return;
    }

    await this.sendVerificationCodeNow(email, code);
  }

  async sendPasswordResetCode(email: string, code: string): Promise<void> {
    if (this.mailQueue) {
      await this.enqueueMail('password-reset-code', {
        type: 'password-reset-code',
        email,
        code,
      });
      return;
    }

    await this.sendPasswordResetCodeNow(email, code);
  }

  async sendOnboardingCongratulations(email: string, recipientName: string, companyName: string): Promise<void> {
    if (this.mailQueue) {
      await this.enqueueMail('onboarding-congratulations', {
        type: 'onboarding-congratulations',
        email,
        recipientName,
        companyName,
      });
      return;
    }

    await this.sendOnboardingCongratulationsNow(email, recipientName, companyName);
  }

  async sendCompanyCreated(email: string, recipientName: string, companyName: string): Promise<void> {
    if (this.mailQueue) {
      await this.enqueueMail('company-created', {
        type: 'company-created',
        email,
        recipientName,
        companyName,
      });
      return;
    }

    await this.sendCompanyCreatedNow(email, recipientName, companyName);
  }

  async sendWorkspaceUserInvitation(email: string, recipientName: string, invitedByName: string, companyNames: string[], activationUrl: string): Promise<void> {
    if (this.mailQueue) {
      await this.enqueueMail('workspace-user-invitation', {
        type: 'workspace-user-invitation',
        email,
        recipientName,
        invitedByName,
        companyNames,
        activationUrl,
      });
      return;
    }

    await this.sendWorkspaceUserInvitationNow(email, recipientName, invitedByName, companyNames, activationUrl);
  }

  async sendAddOnPurchased(email: string, input: AddOnPurchasedMailInput): Promise<void> {
    if (this.mailQueue) {
      await this.enqueueMail('addon-purchased', { type: 'addon-purchased', email, ...input });
      return;
    }

    await this.sendAddOnPurchasedNow(email, input);
  }

  async sendWorkspaceUserActivated(
    email: string,
    recipientName: string,
    activatedUserName: string,
    activatedUserEmail: string,
    companyNames: string[],
  ): Promise<void> {
    if (this.mailQueue) {
      await this.enqueueMail('workspace-user-activated', {
        type: 'workspace-user-activated',
        email,
        recipientName,
        activatedUserName,
        activatedUserEmail,
        companyNames,
      });
      return;
    }

    await this.sendWorkspaceUserActivatedNow(email, recipientName, activatedUserName, activatedUserEmail, companyNames);
  }

  async sendWorkspaceUserAddedToCompany(email: string, recipientName: string, addedByName: string, companyNames: string[], signInUrl: string): Promise<void> {
    if (this.mailQueue) {
      await this.enqueueMail('workspace-user-added', {
        type: 'workspace-user-added',
        email,
        recipientName,
        addedByName,
        companyNames,
        signInUrl,
      });
      return;
    }

    await this.sendWorkspaceUserAddedToCompanyNow(email, recipientName, addedByName, companyNames, signInUrl);
  }

  async sendWorkspaceCompanyInvitation(email: string, recipientName: string, invitedByName: string, companyNames: string[], reviewUrl: string): Promise<void> {
    if (this.mailQueue) {
      await this.enqueueMail('workspace-company-invitation', {
        type: 'workspace-company-invitation',
        email,
        recipientName,
        invitedByName,
        companyNames,
        reviewUrl,
      });
      return;
    }

    await this.sendWorkspaceCompanyInvitationNow(email, recipientName, invitedByName, companyNames, reviewUrl);
  }

  async sendWorkspaceInvitationDeclined(
    email: string,
    recipientName: string,
    declinedUserName: string,
    declinedUserEmail: string,
    companyName: string,
    usersUrl: string,
  ): Promise<void> {
    if (this.mailQueue) {
      await this.enqueueMail('workspace-invitation-declined', {
        type: 'workspace-invitation-declined',
        email,
        recipientName,
        declinedUserName,
        declinedUserEmail,
        companyName,
        usersUrl,
      });
      return;
    }

    await this.sendWorkspaceInvitationDeclinedNow(email, recipientName, declinedUserName, declinedUserEmail, companyName, usersUrl);
  }

  private async enqueueMail(name: MailJobName, data: MailJobData) {
    await this.mailQueue?.add(name, data);
    this.logger.debug(`Mail job queued for ${data.email}: ${name}.`);
  }

  private async processMailJob(job: Job<MailJobData>) {
    switch (job.data.type) {
      case 'addon-purchased':
        await this.sendAddOnPurchasedNow(job.data.email, job.data);
        return;
      case 'verification-code':
        await this.sendVerificationCodeNow(job.data.email, job.data.code);
        return;
      case 'password-reset-code':
        await this.sendPasswordResetCodeNow(job.data.email, job.data.code);
        return;
      case 'onboarding-congratulations':
        await this.sendOnboardingCongratulationsNow(job.data.email, job.data.recipientName, job.data.companyName);
        return;
      case 'company-created':
        await this.sendCompanyCreatedNow(job.data.email, job.data.recipientName, job.data.companyName);
        return;
      case 'workspace-user-invitation':
        await this.sendWorkspaceUserInvitationNow(
          job.data.email,
          job.data.recipientName,
          job.data.invitedByName,
          job.data.companyNames,
          job.data.activationUrl,
        );
        return;
      case 'workspace-user-activated':
        await this.sendWorkspaceUserActivatedNow(
          job.data.email,
          job.data.recipientName,
          job.data.activatedUserName,
          job.data.activatedUserEmail,
          job.data.companyNames,
        );
        return;
      case 'workspace-user-added':
        await this.sendWorkspaceUserAddedToCompanyNow(job.data.email, job.data.recipientName, job.data.addedByName, job.data.companyNames, job.data.signInUrl);
        return;
      case 'workspace-invitation-declined':
        await this.sendWorkspaceInvitationDeclinedNow(
          job.data.email,
          job.data.recipientName,
          job.data.declinedUserName,
          job.data.declinedUserEmail,
          job.data.companyName,
          job.data.usersUrl,
        );
        return;
      case 'workspace-company-invitation':
        await this.sendWorkspaceCompanyInvitationNow(job.data.email, job.data.recipientName, job.data.invitedByName, job.data.companyNames, job.data.reviewUrl);
        return;
    }
  }

  private async sendVerificationCodeNow(email: string, code: string): Promise<void> {
    await this.sendMail({
      to: email,
      ...buildVerificationCodeMail({ code, expiresInMinutes: this.codeExpiresInMinutes }),
    });

    this.logger.debug(`Verification email sent for ${email}.`);
  }

  private async sendPasswordResetCodeNow(email: string, code: string): Promise<void> {
    await this.sendMail({
      to: email,
      ...buildPasswordResetCodeMail({ code, expiresInMinutes: this.codeExpiresInMinutes }),
    });

    this.logger.debug(`Password reset email sent for ${email}.`);
  }

  private async sendOnboardingCongratulationsNow(email: string, recipientName: string, companyName: string): Promise<void> {
    await this.sendMail({
      to: email,
      ...buildOnboardingCongratulationsMail({ recipientName, companyName, frontendUrl: this.frontendUrl }),
    });

    this.logger.debug(`Onboarding congratulations email sent for ${email}.`);
  }

  private async sendCompanyCreatedNow(email: string, recipientName: string, companyName: string): Promise<void> {
    await this.sendMail({
      to: email,
      ...buildCompanyCreatedMail({ recipientName, companyName, frontendUrl: this.frontendUrl }),
    });

    this.logger.debug(`Company created email sent for ${email}.`);
  }

  private async sendWorkspaceUserInvitationNow(
    email: string,
    recipientName: string,
    invitedByName: string,
    companyNames: string[],
    activationUrl: string,
  ): Promise<void> {
    await this.sendMail({
      to: email,
      ...buildWorkspaceUserInvitationMail({ recipientName, invitedByName, companyNames, activationUrl }),
    });

    this.logger.debug(`Workspace user invitation email sent for ${email}.`);
  }

  private async sendWorkspaceUserAddedToCompanyNow(
    email: string,
    recipientName: string,
    addedByName: string,
    companyNames: string[],
    signInUrl: string,
  ): Promise<void> {
    const companyList = companyNames.length ? companyNames.join(', ') : 'the selected workspace companies';

    await this.sendMail({
      to: email,
      subject: "You've been added to a Gr8Books Neo company",
      text: `Hi ${recipientName}, ${addedByName} added you to ${companyList}. Sign in with your existing account here: ${signInUrl}`,
      html: `
        <p>Hi <strong>${recipientName}</strong>,</p>
        <p><strong>${addedByName}</strong> added you to <strong>${companyList}</strong>.</p>
        <p>Sign in with your existing account and switch to the company to start working.</p>
        <p><a href="${signInUrl}">Sign in</a></p>
      `,
    });

    this.logger.debug(`Workspace user added email sent for ${email}.`);
  }

  private async sendWorkspaceCompanyInvitationNow(
    email: string,
    recipientName: string,
    invitedByName: string,
    companyNames: string[],
    reviewUrl: string,
  ): Promise<void> {
    await this.sendMail({
      to: email,
      ...buildWorkspaceCompanyInvitationMail({ recipientName, invitedByName, companyNames, reviewUrl }),
    });

    this.logger.debug(`Workspace company invitation email sent for ${email}.`);
  }

  private async sendWorkspaceInvitationDeclinedNow(
    email: string,
    recipientName: string,
    declinedUserName: string,
    declinedUserEmail: string,
    companyName: string,
    usersUrl: string,
  ): Promise<void> {
    await this.sendMail({
      to: email,
      ...buildWorkspaceInvitationDeclinedMail({ recipientName, declinedUserName, declinedUserEmail, companyName, usersUrl }),
    });

    this.logger.debug(`Workspace invitation declined email sent for ${email}.`);
  }

  private async sendAddOnPurchasedNow(email: string, input: AddOnPurchasedMailInput): Promise<void> {
    await this.sendMail({ to: email, ...buildAddOnPurchasedMail(input) });

    this.logger.debug(`Add-on purchased email sent for ${email}.`);
  }

  private async sendWorkspaceUserActivatedNow(
    email: string,
    recipientName: string,
    activatedUserName: string,
    activatedUserEmail: string,
    companyNames: string[],
  ): Promise<void> {
    await this.sendMail({
      to: email,
      ...buildWorkspaceUserActivatedMail({ recipientName, activatedUserName, activatedUserEmail, companyNames }),
    });

    this.logger.debug(`Workspace user activated email sent for ${email}.`);
  }

  private async sendMail(payload: MailPayload) {
    if (this.mailProvider === 'resend') {
      if (!this.resendClient) {
        throw new Error('Resend mail client is not configured.');
      }

      const response = await this.resendClient.emails.send({
        from: this.fromEmail,
        ...payload,
        // Attach only the images this email shows; an unused one would appear as a file attachment.
        attachments: [MailBannerAttachment, MailLogoAttachment, ...MailIconAttachments].filter(({ contentId }) =>
          payload.html.includes(`src="cid:${contentId}"`),
        ),
      } satisfies CreateEmailOptions);

      if (response?.error) {
        throw new Error(response.error.message);
      }

      return;
    }

    this.logger.warn(`Mail delivery skipped because RESEND_API_KEY is not configured. Message type: ${payload.subject}; recipient: ${payload.to}.`);
  }

  private getRedisConnectionOptions(): RedisOptions {
    const redisUrl = this.configService.get<string>('REDIS_URL');

    if (redisUrl) {
      const parsedUrl = new URL(redisUrl);

      return {
        host: parsedUrl.hostname,
        port: Number(parsedUrl.port || 6379),
        username: parsedUrl.username ? decodeURIComponent(parsedUrl.username) : undefined,
        password: parsedUrl.password ? decodeURIComponent(parsedUrl.password) : undefined,
        db: parsedUrl.pathname ? Number(parsedUrl.pathname.replace('/', '') || 0) : undefined,
        tls: parsedUrl.protocol === 'rediss:' ? {} : undefined,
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

  private getMailWorkerConcurrency() {
    const concurrency = Number(this.configService.get<string | number>('MAIL_QUEUE_CONCURRENCY', 2));

    return Number.isFinite(concurrency) && concurrency > 0 ? concurrency : 2;
  }
}
