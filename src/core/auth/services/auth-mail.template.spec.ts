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
} from './auth-mail.template';
import { MailBannerContentId } from './auth-mail-banner';
import { MailIconContentIds } from './auth-mail-icons';
import { MailLogoContentId } from './auth-mail-logo';

const frontendUrl = 'https://app.example.com';
const injectedName = '<a href="https://evil.example">Click</a>';
const escapedName = '&lt;a href=&quot;https://evil.example&quot;&gt;Click&lt;/a&gt;';

describe('auth mail templates', () => {
  it.each([
    ['verification code', buildVerificationCodeMail({ code: '4829', expiresInMinutes: 5 }), 'Verify your account', '4829'],
    ['password reset code', buildPasswordResetCodeMail({ code: '7315', expiresInMinutes: 5 }), 'Reset your password', '7315'],
  ])('renders the %s email in the branded layout', (_name, mail, subject, content) => {
    expect(mail.subject).toBe(subject);
    expect(mail.text).toContain(content);
    expect(mail.html).toContain(content);
    expect(mail.html).toContain(`src="cid:${MailBannerContentId}"`);
  });

  it('renders the onboarding email with its own welcome layout and working links', () => {
    const mail = buildOnboardingCongratulationsMail({ recipientName: 'Maria', companyName: 'Acme', frontendUrl });

    expect(mail.subject).toBe('Welcome, Maria. Your account is ready');
    expect(mail.html).toContain('Good to have you here, Maria.');
    expect(mail.html).toContain('Acme');
    expect(mail.html).toContain(`src="cid:${MailLogoContentId}"`);
    expect(mail.html).not.toContain(MailBannerContentId);

    for (const path of ['/books/dashboard', '/faq', '/privacy-policy', '/contact-us']) {
      expect(mail.html).toContain(`href="https://app.example.com${path}"`);
    }

    for (const content of ['Acme', 'Complete your profile', 'Invite your team', 'https://app.example.com/books/dashboard', 'support@gr8booklite.com']) {
      expect(mail.text).toContain(content);
    }
  });

  it('renders the company created email with the company card and workspace link', () => {
    const mail = buildCompanyCreatedMail({ recipientName: 'Ana Cruz', companyName: 'Acme Trading Corp.', frontendUrl });

    expect(mail.subject).toBe('Acme Trading Corp. is ready in Gr8Books Neo');
    expect(mail.html).toContain('Hi Ana Cruz,');
    expect(mail.html).toContain('Acme Trading Corp.');
    expect(mail.html).toContain('>AT</td>');
    expect(mail.html).toContain('href="https://app.example.com/workspace/dashboard"');
    expect(mail.html).not.toContain(MailBannerContentId);

    for (const contentId of Object.values(MailIconContentIds)) {
      expect(mail.html).toContain(`src="cid:${contentId}"`);
    }

    for (const content of ['Ana Cruz', 'Acme Trading Corp.', 'Plan and billing', 'https://app.example.com/workspace/dashboard']) {
      expect(mail.text).toContain(content);
    }
  });

  it.each([
    ['Acme', 'A'],
    ['  ñandú   foods inc.', 'ÑF'],
    ['"A&B" (Trading)', 'AT'],
    ['---', 'C'],
  ])('shows the initials of %p as %p', (companyName, initials) => {
    expect(buildCompanyCreatedMail({ recipientName: 'Ana', companyName, frontendUrl }).html).toContain(`>${initials}</td>`);
  });

  it.each([
    [1, '1 minute'],
    [5, '5 minutes'],
  ])('states the code lifetime of %i in HTML and plain text', (expiresInMinutes, label) => {
    for (const mail of [buildVerificationCodeMail({ code: '4829', expiresInMinutes }), buildPasswordResetCodeMail({ code: '7315', expiresInMinutes })]) {
      expect(mail.html).toContain(`${label}</strong>`);
      expect(mail.text).toContain(`valid for ${label}.`);
      expect(mail.text).toContain('Do not share this code');
    }
  });

  it('escapes user-entered values in HTML and keeps them raw in plain text', () => {
    const mails = [
      buildOnboardingCongratulationsMail({ recipientName: injectedName, companyName: injectedName, frontendUrl }),
      buildCompanyCreatedMail({ recipientName: injectedName, companyName: injectedName, frontendUrl }),
      buildWorkspaceUserInvitationMail({
        recipientName: injectedName,
        invitedByName: injectedName,
        companyNames: [injectedName],
        activationUrl: 'https://app.example.com/activate-account',
      }),
      buildWorkspaceUserActivatedMail({
        recipientName: injectedName,
        activatedUserName: injectedName,
        activatedUserEmail: injectedName,
        companyNames: [injectedName],
      }),
    ];

    for (const mail of mails) {
      expect(mail.html).not.toContain(injectedName);
      expect(mail.html).toContain(escapedName);
      expect(mail.text).toContain(injectedName);
    }
  });

  it('renders the invitation email with one card row per company', () => {
    const mail = buildWorkspaceUserInvitationMail({
      recipientName: 'Ana Cruz',
      invitedByName: 'Ben Reyes',
      companyNames: ['Acme Trading Corp.', 'Beta Foods Inc.', 'Acme Trading Corp.'],
      activationUrl: 'https://app.example.com/activate-account',
    });

    expect(mail.subject).toBe('Ben Reyes invited you to Gr8Books Neo');
    expect(mail.html).toContain('Hi Ana Cruz,');
    expect(mail.html).toContain('Ben Reyes invited you to join 2 companies</h1>');
    expect(mail.html.match(/>AT<\/td>/g)).toHaveLength(1);
    expect(mail.html).toContain('>BF</td>');
    expect(mail.html).not.toContain(MailBannerContentId);
    expect(mail.text).toContain('Ben Reyes invited you to join 2 companies: Acme Trading Corp., Beta Foods Inc.');
  });

  it.each([
    [['Acme'], 'Ben invited you to join Acme'],
    [[], 'Ben invited you to join their workspace'],
  ])('words the invitation heading for companies %j', (companyNames, title) => {
    const mail = buildWorkspaceUserInvitationMail({
      recipientName: 'Ana',
      invitedByName: 'Ben',
      companyNames,
      activationUrl: 'https://app.example.com/activate-account',
    });

    expect(mail.html).toContain(`${title}</h1>`);
    expect(mail.text).toContain(title);
  });

  it('renders the company invitation email with where to accept, escaping names', () => {
    const mail = buildWorkspaceCompanyInvitationMail({
      recipientName: 'Maria',
      invitedByName: injectedName,
      companyNames: ['Acme', 'Globex'],
      reviewUrl: `${frontendUrl}/account/profile`,
    });

    expect(mail.html).toContain(escapedName);
    expect(mail.html).not.toContain(injectedName);
    expect(mail.html).toContain(`href="${frontendUrl}/account/profile"`);

    for (const content of ['Acme', 'Globex', 'Notifications', 'accept', `${frontendUrl}/account/profile`]) {
      expect(mail.text).toContain(content);
    }
  });

  it('renders the declined invitation email, escaping names', () => {
    const mail = buildWorkspaceInvitationDeclinedMail({
      recipientName: 'Ana',
      declinedUserName: injectedName,
      declinedUserEmail: 'shared@example.com',
      companyName: 'Acme',
      usersUrl: `${frontendUrl}/workspace/users-management`,
    });

    expect(mail.html).toContain(escapedName);
    expect(mail.html).not.toContain(injectedName);
    expect(mail.html).toContain(`href="${frontendUrl}/workspace/users-management"`);

    for (const content of ['declined', 'Acme', 'shared@example.com', `${frontendUrl}/workspace/users-management`]) {
      expect(mail.text).toContain(content);
    }
  });

  it('renders the activated email with the user and their company access', () => {
    const mail = buildWorkspaceUserActivatedMail({
      recipientName: 'Ben Reyes',
      activatedUserName: 'Ana Cruz',
      activatedUserEmail: 'ana@example.com',
      companyNames: ['Acme Trading Corp.', 'Beta Foods Inc.'],
    });

    expect(mail.subject).toBe('Ana Cruz activated their Gr8Books Neo account');
    expect(mail.html).toContain('Hi Ben Reyes,');
    expect(mail.html).toContain('Ana Cruz activated their account</h1>');
    expect(mail.html).toContain('They can now access the companies below.');
    expect(mail.html).not.toContain(MailBannerContentId);

    for (const content of ['>AC</td>', '>AT</td>', '>BF</td>', 'ana@example.com', 'Acme Trading Corp.', 'Beta Foods Inc.']) {
      expect(mail.html).toContain(content);
    }

    for (const content of ['Ana Cruz', 'ana@example.com', 'Acme Trading Corp., Beta Foods Inc.']) {
      expect(mail.text).toContain(content);
    }
  });

  it.each([
    [['Acme'], 'They can now access the company below.', true],
    [[], 'They can now access your workspace.', false],
  ])('words the activated email for companies %j', (companyNames, intro, showsCompanyAccess) => {
    const mail = buildWorkspaceUserActivatedMail({ recipientName: 'Ben', activatedUserName: 'Ana', activatedUserEmail: 'ana@example.com', companyNames });

    expect(mail.html).toContain(intro);
    expect(mail.html.includes('Company access')).toBe(showsCompanyAccess);
  });

  it('keeps the activation link intact in the button and the plain text', () => {
    const activationUrl = 'https://app.example.com/activate-account?email=ana%40example.com&token=abc';
    const mail = buildWorkspaceUserInvitationMail({ recipientName: 'Ana', invitedByName: 'Ben', companyNames: [], activationUrl });

    expect(mail.html).toContain('href="https://app.example.com/activate-account?email=ana%40example.com&amp;token=abc"');
    expect(mail.text).toContain(activationUrl);
  });

  it('renders the add-on purchased email with the amount, invoice, and a billing link', () => {
    const mail = buildAddOnPurchasedMail({
      recipientName: injectedName,
      companyName: 'League Of Jisun',
      description: 'Additional user (prorated Dec 22 – Jan 5)',
      addedByName: 'Ana',
      amountInCents: 9276,
      currency: 'PHP',
      invoiceNo: 'GBN-INV-1',
      billingUrl: `${frontendUrl}/workspace/billing-and-subscription`,
    });

    expect(mail.subject).toBe('Add-on purchased for League Of Jisun');
    expect(mail.text).toContain('₱92.76');
    expect(mail.text).toContain('GBN-INV-1');
    expect(mail.text).toContain('Additional user (prorated Dec 22 – Jan 5)');
    expect(mail.text).toContain('Ana');
    expect(mail.html).toContain(`${frontendUrl}/workspace/billing-and-subscription`);
    expect(mail.html).toContain(escapedName);
    expect(mail.html).not.toContain(injectedName);
  });
});
