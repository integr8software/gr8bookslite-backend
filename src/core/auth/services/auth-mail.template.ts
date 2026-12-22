import { MailBannerContentId } from './auth-mail-banner';
import { MailIconContentIds } from './auth-mail-icons';
import { MailLogoContentId } from './auth-mail-logo';

export type MailContent = {
  subject: string;
  text: string;
  html: string;
};

const ProductName = 'Gr8Books Neo';
const PublisherName = 'Integr8 Software Solutions, Inc.';
const SupportEmail = 'support@gr8booklite.com';
const DoNotShareNotice = 'Do not share this code with anyone, including people who claim to represent Gr8Books Neo.';
const FontFamily = 'Arial, Helvetica, sans-serif';
const HeadingFontFamily = "Georgia, 'Times New Roman', serif";
const Colors = {
  page: '#f8fafc',
  card: '#ffffff',
  banner: '#b3d7ff',
  border: '#e2e8f0',
  heading: '#212738',
  body: '#374151',
  muted: '#64748b',
  action: '#0b2f78',
  brand: '#1463f3',
  hero: '#071f55',
  heroText: '#b3d7ff',
  heroBorder: '#2a4a8f',
  heroAction: '#8cc1ff',
  support: '#e8f2ff',
};
const OnboardingSteps: [title: string, description: string][] = [
  ['Complete your profile', 'Check your name and contact details.'],
  ['Invite your team', 'Add the people you work with and set their access.'],
  ['Record your first transaction', 'Open your dashboard and start with the modules in your plan.'],
];

const WorkspaceFeatures: [label: string, iconContentId: string][] = [
  ['Plan and billing', MailIconContentIds.billing],
  ['Branches and satellites', MailIconContentIds.branches],
  ['Users', MailIconContentIds.users],
];

export function buildVerificationCodeMail({ code, expiresInMinutes }: { code: string; expiresInMinutes: number }): MailContent {
  const lifetime = formatMinutes(expiresInMinutes);

  return {
    subject: 'Verify your account',
    text: `Your verification code is ${code}. This code is valid for ${lifetime}. ${DoNotShareNotice}`,
    html: renderLayout({
      title: 'Verify your account',
      body: [
        renderParagraph('Enter this verification code to finish setting up your account.'),
        renderCode('Verification code', code, lifetime),
        renderNotice(DoNotShareNotice),
      ],
    }),
  };
}

export function buildPasswordResetCodeMail({ code, expiresInMinutes }: { code: string; expiresInMinutes: number }): MailContent {
  const lifetime = formatMinutes(expiresInMinutes);
  const ignoreNotice = 'If you did not request a password reset, you can ignore this email.';

  return {
    subject: 'Reset your password',
    text: `Your password reset code is ${code}. This code is valid for ${lifetime}. ${DoNotShareNotice} ${ignoreNotice}`,
    html: renderLayout({
      title: 'Reset your password',
      body: [
        renderParagraph('Enter this code to reset your password.'),
        renderCode('Password reset code', code, lifetime),
        renderNotice(`${DoNotShareNotice} ${ignoreNotice}`),
      ],
    }),
  };
}

export function buildOnboardingCongratulationsMail({
  recipientName,
  companyName,
  frontendUrl,
}: {
  recipientName: string;
  companyName: string;
  frontendUrl: string;
}): MailContent {
  const dashboardUrl = new URL('/books/dashboard', frontendUrl).toString();
  const title = `Good to have you here, ${recipientName}.`;
  const steps = OnboardingSteps.map(([stepTitle, description], index) => `${index + 1}. ${stepTitle}: ${description}`).join('\n');

  return {
    subject: `Welcome, ${recipientName}. Your account is ready`,
    text: `${title}\n\nYour account for ${companyName} is ready. Here are your first three steps:\n\n${steps}\n\nGo to your dashboard: ${dashboardUrl}\n\nNeed a hand? Email ${SupportEmail}.`,
    html: renderDocument(
      title,
      `${renderWelcomeHero({ title, companyName, dashboardUrl })}
            <tr>
              <td style="padding:36px 36px 12px;">
                <h2 style="margin:0 0 8px;font-size:20px;line-height:28px;color:${Colors.heading};">Your first three steps</h2>
                ${renderSteps(OnboardingSteps)}
              </td>
            </tr>
            <tr><td style="padding:12px 36px 36px;">${renderSupportBox()}</td></tr>
            <tr>
              <td style="padding:24px 36px 28px;border-top:1px solid ${Colors.border};font-size:13px;line-height:22px;color:${Colors.muted};">
                ${ProductName} &middot; ${PublisherName}<br>
                ${renderFooterLink('FAQ', '/faq', frontendUrl)} &nbsp; ${renderFooterLink('Privacy', '/privacy-policy', frontendUrl)} &nbsp; ${renderFooterLink('Contact us', '/contact-us', frontendUrl)}
              </td>
            </tr>`,
    ),
  };
}

export function buildCompanyCreatedMail({
  recipientName,
  companyName,
  frontendUrl,
}: {
  recipientName: string;
  companyName: string;
  frontendUrl: string;
}): MailContent {
  const workspaceUrl = new URL('/workspace/dashboard', frontendUrl).toString();
  const title = 'Your company is ready';
  const features = WorkspaceFeatures.map(([label]) => `- ${label}`).join('\n');

  return {
    subject: `${companyName} is ready in ${ProductName}`,
    text: `Hi ${recipientName},\n\n${companyName} has been created. You can now set it up and manage it in Workspace: ${workspaceUrl}\n\nWhat you can manage in Workspace:\n${features}`,
    html: renderWorkspaceMessage({
      title,
      recipientName,
      intro: 'You can now set it up and manage it in Workspace.',
      content: `${renderCompanyCard({ companyNames: [companyName], status: 'Company created', actionLabel: 'Open Workspace', actionUrl: workspaceUrl })}
                <h2 style="margin:32px 0 4px;font-size:17px;line-height:26px;color:${Colors.heading};">What you can manage in Workspace</h2>
                ${renderFeatures(WorkspaceFeatures)}`,
    }),
  };
}

export function buildWorkspaceUserInvitationMail({
  recipientName,
  invitedByName,
  companyNames,
  activationUrl,
}: {
  recipientName: string;
  invitedByName: string;
  companyNames: string[];
  activationUrl: string;
}): MailContent {
  const uniqueCompanyNames = [...new Set(companyNames)];
  const title = `${invitedByName} invited you to join ${getInvitationTarget(uniqueCompanyNames)}`;
  const companyList = uniqueCompanyNames.length > 1 ? `: ${uniqueCompanyNames.join(', ')}` : '';
  const safetyNotice = `This link is only for you, so don't forward this email. If you don't know ${invitedByName}, you can ignore it.`;

  return {
    subject: `${invitedByName} invited you to ${ProductName}`,
    text: `Hi ${recipientName},\n\n${title}${companyList}\n\nCreate your password to activate your Workspace access: ${activationUrl}\n\n${safetyNotice}`,
    html: renderWorkspaceMessage({
      title,
      recipientName,
      intro: 'Create your password to activate your Workspace access.',
      content: `${renderCompanyCard({ companyNames: uniqueCompanyNames, actionLabel: 'Create password', actionUrl: activationUrl })}
                ${renderCopyableLink(activationUrl)}
                <p style="margin:0 0 8px;font-size:15px;line-height:23px;color:${Colors.muted};">${escapeHtml(safetyNotice)}</p>`,
    }),
  };
}

/** For an account that already exists: nothing to set up, only an invitation to accept or decline. */
export function buildWorkspaceCompanyInvitationMail({
  recipientName,
  invitedByName,
  companyNames,
  reviewUrl,
}: {
  recipientName: string;
  invitedByName: string;
  companyNames: string[];
  reviewUrl: string;
}): MailContent {
  const title = `${invitedByName} invited you to join ${getInvitationTarget(companyNames)}`;
  const companyList = companyNames.length > 1 ? `: ${companyNames.join(', ')}` : '';
  const intro = 'Sign in with your existing account, then open Notifications to accept or decline. You get access only after you accept.';

  return {
    subject: `${invitedByName} invited you to join a company in ${ProductName}`,
    text: `Hi ${recipientName},\n\n${title}${companyList}\n\n${intro}\n\n${reviewUrl}`,
    html: renderWorkspaceMessage({
      title,
      recipientName,
      intro,
      content: renderCompanyCard({ companyNames, actionLabel: 'Review invitation', actionUrl: reviewUrl }),
    }),
  };
}

export function buildWorkspaceInvitationDeclinedMail({
  recipientName,
  declinedUserName,
  declinedUserEmail,
  companyName,
  usersUrl,
}: {
  recipientName: string;
  declinedUserName: string;
  declinedUserEmail: string;
  companyName: string;
  usersUrl: string;
}): MailContent {
  const title = `${declinedUserName} declined the invitation to join ${companyName}`;
  const intro = `${declinedUserName} (${declinedUserEmail}) won't have access to the company. You can invite them again from Users Management.`;

  return {
    subject: title,
    text: `Hi ${recipientName},\n\n${title}.\n\n${intro}\n\n${usersUrl}`,
    html: renderWorkspaceMessage({
      title,
      recipientName,
      intro,
      content: renderCompanyCard({ companyNames: [companyName], actionLabel: 'Manage users', actionUrl: usersUrl }),
    }),
  };
}

export function buildWorkspaceUserActivatedMail({
  recipientName,
  activatedUserName,
  activatedUserEmail,
  companyNames,
}: {
  recipientName: string;
  activatedUserName: string;
  activatedUserEmail: string;
  companyNames: string[];
}): MailContent {
  const title = `${activatedUserName} activated their account`;
  const companyList = companyNames.length > 0 ? `\n\nCompany access: ${companyNames.join(', ')}` : '';

  return {
    subject: `${activatedUserName} activated their ${ProductName} account`,
    text: `Hi ${recipientName},\n\n${activatedUserName} (${activatedUserEmail}) activated their ${ProductName} account. You don't need to do anything.${companyList}`,
    html: renderWorkspaceMessage({
      title,
      recipientName,
      intro: `They can now access ${getAccessTarget(companyNames)}. You don't need to do anything.`,
      content: renderActivatedUserCard({ name: activatedUserName, email: activatedUserEmail, companyNames }),
    }),
  };
}

export function buildAddOnPurchasedMail({
  recipientName,
  companyName,
  description,
  addedByName,
  amountInCents,
  currency,
  invoiceNo,
  billingUrl,
}: {
  recipientName: string;
  companyName: string;
  description: string;
  addedByName: string;
  amountInCents: number;
  currency: string;
  invoiceNo: string;
  billingUrl: string;
}): MailContent {
  const title = `Add-on purchased for ${companyName}`;
  const amount = new Intl.NumberFormat('en-PH', { style: 'currency', currency }).format(amountInCents / 100);
  const intro = `${addedByName} paid ${amount} for ${description}. Invoice ${invoiceNo} is in Billing & Subscription.`;

  return {
    subject: title,
    text: `Hi ${recipientName},\n\n${intro}\n\n${billingUrl}`,
    html: renderWorkspaceMessage({
      title,
      recipientName,
      intro,
      content: renderCompanyCard({ companyNames: [companyName], status: `Paid ${amount}`, actionLabel: 'View billing', actionUrl: billingUrl }),
    }),
  };
}

function getAccessTarget(companyNames: string[]): string {
  if (companyNames.length === 0) {
    return 'your workspace';
  }

  return companyNames.length === 1 ? 'the company below' : 'the companies below';
}

function getInvitationTarget(companyNames: string[]): string {
  if (companyNames.length === 0) {
    return 'their workspace';
  }

  return companyNames.length === 1 ? companyNames[0] : `${companyNames.length} companies`;
}

function formatMinutes(minutes: number): string {
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Tables and inline styles are intentional: Outlook and Gmail do not reliably support modern layout or external CSS.
function renderDocument(title: string, rows: string): string {
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(title)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:${Colors.page};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${Colors.page}">
      <tr>
        <td align="center" style="padding:32px 16px;">
          <!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${Colors.card}" style="max-width:600px;border-radius:12px;font-family:${FontFamily};">
            ${rows}
          </table>
          <!--[if mso]></td></tr></table><![endif]-->
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function renderLayout({ title, body }: { title: string; body: string[] }): string {
  return renderDocument(
    title,
    `<tr><td bgcolor="${Colors.banner}" style="border-radius:12px 12px 0 0;"><img src="cid:${MailBannerContentId}" width="600" alt="" style="display:block;width:100%;max-width:600px;height:auto;border:0;border-radius:12px 12px 0 0;"></td></tr>
            <tr>
              <td align="center" style="padding:28px 32px 16px;text-align:center;word-break:break-word;">
                <p style="margin:0 0 8px;font-size:14px;line-height:20px;font-weight:bold;color:${Colors.brand};">${ProductName}</p>
                <h1 style="margin:0 0 12px;font-size:24px;line-height:32px;color:${Colors.heading};">${escapeHtml(title)}</h1>
                ${body.join('\n                ')}
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:8px 32px 28px;text-align:center;font-size:12px;line-height:18px;color:${Colors.muted};">
                This is an automated message from ${ProductName}.
              </td>
            </tr>`,
  );
}

function renderWelcomeHero({ title, companyName, dashboardUrl }: { title: string; companyName: string; dashboardUrl: string }): string {
  return `<tr>
              <td bgcolor="${Colors.hero}" style="padding:32px 36px 40px;border-radius:12px 12px 0 0;word-break:break-word;">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 40px;"><tr>
                  <td bgcolor="${Colors.support}" style="padding:6px;border-radius:8px;"><img src="cid:${MailLogoContentId}" width="32" alt="" style="display:block;width:32px;height:auto;border:0;"></td>
                  <td style="padding-left:12px;font-family:${FontFamily};font-size:17px;line-height:24px;font-weight:bold;color:#ffffff;">${ProductName}</td>
                </tr></table>
                <h1 style="margin:0 0 16px;font-family:${HeadingFontFamily};font-size:38px;line-height:46px;font-weight:normal;color:#ffffff;">${escapeHtml(title)}</h1>
                <p style="margin:0 0 28px;font-size:17px;line-height:27px;color:${Colors.heroText};">Your account for <strong style="color:#ffffff;">${escapeHtml(companyName)}</strong> is ready. Three short steps and you're set up.</p>
                <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${Colors.heroAction}" style="border-radius:8px;"><a href="${escapeHtml(dashboardUrl)}" style="display:inline-block;padding:12px 24px;font-family:${FontFamily};font-size:16px;line-height:24px;font-weight:bold;color:${Colors.hero};text-decoration:none;">Go to my dashboard</a></td></tr></table>
              </td>
            </tr>`;
}

function renderWorkspaceMessage({ title, recipientName, intro, content }: { title: string; recipientName: string; intro: string; content: string }): string {
  return renderDocument(
    title,
    `<tr><td style="padding:24px 36px;border-bottom:1px solid ${Colors.border};font-size:17px;line-height:24px;font-weight:bold;color:${Colors.hero};">${ProductName}</td></tr>
            <tr>
              <td style="padding:36px 36px 28px;word-break:break-word;">
                <p style="margin:0 0 8px;font-size:16px;line-height:24px;color:${Colors.muted};">Hi ${escapeHtml(recipientName)},</p>
                <h1 style="margin:0 0 24px;font-family:${HeadingFontFamily};font-size:36px;line-height:44px;font-weight:normal;color:${Colors.hero};">${escapeHtml(title)}</h1>
                <p style="margin:0 0 24px;font-size:17px;line-height:27px;color:${Colors.body};">${escapeHtml(intro)}</p>
                ${content}
              </td>
            </tr>
            <tr><td style="padding:24px 36px 28px;border-top:1px solid ${Colors.border};font-size:13px;line-height:20px;color:${Colors.muted};">This is an automated message from ${ProductName}.</td></tr>`,
  );
}

function renderCompanyCard({
  companyNames,
  status,
  actionLabel,
  actionUrl,
}: {
  companyNames: string[];
  status?: string;
  actionLabel: string;
  actionUrl: string;
}): string {
  const statusLine = status ? `<br>&#10003; ${escapeHtml(status)}` : '';
  const rows = companyNames
    .map((companyName, index) => {
      const spacing = index > 0 ? `padding-top:16px;border-top:1px solid ${Colors.heroBorder};` : '';

      return `<tr>
                    <td width="48" style="width:48px;padding-bottom:16px;${spacing}"><table role="presentation" width="48" cellpadding="0" cellspacing="0" border="0" style="width:48px;min-width:48px;"><tr><td height="48" align="center" bgcolor="${Colors.heroAction}" style="border-radius:10px;font-family:${FontFamily};font-size:18px;font-weight:bold;color:${Colors.hero};">${escapeHtml(getInitials(companyName))}</td></tr></table></td>
                    <td style="padding-left:16px;padding-bottom:16px;${spacing}font-family:${FontFamily};font-size:14px;line-height:22px;color:${Colors.heroText};word-break:break-word;"><strong style="font-size:19px;line-height:26px;color:#ffffff;">${escapeHtml(companyName)}</strong>${statusLine}</td>
                  </tr>`;
    })
    .join('');
  const companies = rows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 6px;">${rows}</table>` : '';

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${Colors.hero}" style="border-radius:12px;"><tr><td style="padding:24px;">
                  ${companies}
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="${Colors.heroAction}" style="border-radius:8px;"><a href="${escapeHtml(actionUrl)}" style="display:block;padding:12px 24px;font-family:${FontFamily};font-size:16px;line-height:24px;font-weight:bold;color:${Colors.hero};text-decoration:none;">${escapeHtml(actionLabel)}</a></td></tr></table>
                </td></tr></table>`;
}

function renderActivatedUserCard({ name, email, companyNames }: { name: string; email: string; companyNames: string[] }): string {
  const safeEmail = escapeHtml(email);
  const companyRows = companyNames
    .map((companyName, index) => {
      const border = index > 0 ? `border-top:1px solid ${Colors.border};` : '';

      return `<tr>
                      <td width="36" style="width:36px;padding:12px 0;${border}"><table role="presentation" width="36" cellpadding="0" cellspacing="0" border="0" style="width:36px;min-width:36px;"><tr><td height="36" align="center" bgcolor="${Colors.support}" style="border-radius:8px;font-family:${FontFamily};font-size:13px;font-weight:bold;color:${Colors.action};">${escapeHtml(getInitials(companyName))}</td></tr></table></td>
                      <td style="padding:12px 0 12px 14px;${border}font-family:${FontFamily};font-size:16px;line-height:22px;color:${Colors.heading};word-break:break-word;">${escapeHtml(companyName)}</td>
                    </tr>`;
    })
    .join('');
  const companyAccess = companyRows
    ? `<tr><td style="padding:20px 24px 10px;">
                    <p style="margin:0 0 4px;font-family:${FontFamily};font-size:14px;line-height:20px;color:${Colors.muted};">Company access</p>
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${companyRows}</table>
                  </td></tr>`
    : '';

  // The email address is an explicit link so mail apps do not turn it into their own blue link, which is unreadable on navy.
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 8px;border:1px solid ${Colors.border};border-radius:12px;border-collapse:separate;">
                  <tr><td bgcolor="${Colors.hero}" style="padding:24px;border-radius:${companyRows ? '11px 11px 0 0' : '11px'};">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
                      <td width="48" style="width:48px;"><table role="presentation" width="48" cellpadding="0" cellspacing="0" border="0" style="width:48px;min-width:48px;"><tr><td height="48" align="center" bgcolor="${Colors.heroAction}" style="border-radius:24px;font-family:${FontFamily};font-size:17px;font-weight:bold;color:${Colors.hero};">${escapeHtml(getInitials(name))}</td></tr></table></td>
                      <td style="padding-left:16px;font-family:${FontFamily};font-size:14px;line-height:22px;color:${Colors.heroText};word-break:break-word;"><strong style="font-size:18px;line-height:26px;color:#ffffff;">${escapeHtml(name)}</strong><br><a href="mailto:${safeEmail}" style="color:${Colors.heroText};text-decoration:none;">${safeEmail}</a><br>&#10003; Account activated</td>
                    </tr></table>
                  </td></tr>
                  ${companyAccess}
                </table>`;
}

/** First letters of the first two words, ignoring punctuation. Falls back to "C" for company. */
function getInitials(name: string): string {
  const initials = name
    .split(/\s+/)
    .map((word) => word.match(/[\p{L}\p{N}]/u)?.[0])
    .filter((letter) => letter !== undefined)
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return initials || 'C';
}

function renderFeatures(features: [label: string, iconContentId: string][]): string {
  const rows = features
    .map(([label, iconContentId], index) => {
      const border = index > 0 ? `border-top:1px solid ${Colors.border};` : '';

      return `<tr><td width="38" style="padding:14px 0;${border}"><img src="cid:${iconContentId}" width="22" height="22" alt="" style="display:block;width:22px;height:22px;border:0;"></td><td style="padding:14px 0;${border}font-family:${FontFamily};font-size:16px;line-height:22px;color:${Colors.heading};">${escapeHtml(label)}</td></tr>`;
    })
    .join('');

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table>`;
}

function renderSteps(steps: [title: string, description: string][]): string {
  const rows = steps
    .map(([title, description], index) => {
      const border = index > 0 ? `border-top:1px solid ${Colors.border};` : '';

      return `<tr><td width="40" style="padding:18px 0;${border}font-family:${HeadingFontFamily};font-size:28px;line-height:32px;color:${Colors.brand};vertical-align:top;">${index + 1}</td><td style="padding:18px 0;${border}font-family:${FontFamily};font-size:15px;line-height:22px;color:${Colors.muted};"><strong style="font-size:16px;color:${Colors.heading};">${escapeHtml(title)}</strong><br>${escapeHtml(description)}</td></tr>`;
    })
    .join('');

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table>`;
}

function renderSupportBox(): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${Colors.support}" style="border-radius:12px;"><tr>
                <td width="44" style="padding:22px 0 22px 20px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="44" style="width:44px;min-width:44px;"><tr><td width="44" height="44" align="center" bgcolor="${Colors.action}" style="border-radius:22px;font-family:${FontFamily};font-size:20px;font-weight:bold;color:#ffffff;">?</td></tr></table></td>
                <td style="padding:22px 16px 22px 14px;word-break:break-word;font-family:${FontFamily};font-size:14px;line-height:22px;color:${Colors.action};"><strong style="font-size:16px;color:${Colors.hero};">Need a hand?</strong><br>Email our support team at <a href="mailto:${SupportEmail}" style="color:${Colors.action};">${SupportEmail}</a></td>
              </tr></table>`;
}

function renderFooterLink(label: string, path: string, frontendUrl: string): string {
  return `<a href="${escapeHtml(new URL(path, frontendUrl).toString())}" style="color:${Colors.muted};text-decoration:underline;">${escapeHtml(label)}</a>`;
}

/** Expects HTML: pass user-entered values through renderStrong or escapeHtml first. */
function renderParagraph(html: string): string {
  return `<p style="margin:0 0 16px;font-size:16px;line-height:24px;color:${Colors.body};">${html}</p>`;
}

function renderStrong(value: string): string {
  return `<strong style="color:${Colors.heading};">${escapeHtml(value)}</strong>`;
}

function renderCode(label: string, code: string, lifetime: string): string {
  return `<h2 style="margin:24px 0 8px;font-size:18px;line-height:26px;color:${Colors.heading};">${escapeHtml(label)}</h2>
                <p style="margin:0 0 8px;padding-left:12px;font-size:36px;line-height:44px;font-weight:bold;letter-spacing:12px;color:${Colors.action};">${escapeHtml(code)}</p>
                <p style="margin:0 0 28px;font-size:14px;line-height:20px;color:${Colors.body};">This code is valid for ${renderStrong(lifetime)}.</p>`;
}

function renderNotice(value: string): string {
  return `<p style="margin:0 auto 16px;max-width:420px;font-size:13px;line-height:20px;color:${Colors.muted};">${escapeHtml(value)}</p>`;
}

function renderCopyableLink(url: string): string {
  const safeUrl = escapeHtml(url);

  return `<p style="margin:28px 0 8px;font-size:15px;line-height:23px;color:${Colors.body};">Button not working? Copy this link into your browser:</p>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px;"><tr><td bgcolor="${Colors.support}" style="padding:14px 16px;border-radius:8px;font-family:Consolas, 'Courier New', monospace;font-size:13px;line-height:20px;word-break:break-all;"><a href="${safeUrl}" style="color:${Colors.action};text-decoration:none;word-break:break-all;">${safeUrl}</a></td></tr></table>`;
}
