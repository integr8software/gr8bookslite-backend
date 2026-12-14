import { ConfigService } from '@nestjs/config';
import { AuthMailService } from './auth-mail.service';

const mockSend = jest.fn();

jest.mock('resend', () => ({
  Resend: jest.fn(() => ({ emails: { send: mockSend } })),
}));

describe('AuthMailService', () => {
  beforeEach(() => mockSend.mockReset());

  it('attaches the banner inline so it shows without a public frontend URL', async () => {
    mockSend.mockResolvedValue({ data: { id: 'mail-id' }, error: null });
    const service = new AuthMailService(
      new ConfigService({ RESEND_API_KEY: 'test-key', FRONTEND_URL: 'http://localhost:3001', EMAIL_VERIFICATION_EXPIRES_IN_SECONDS: '600' }),
    );

    await service.sendPasswordResetCode('ana@example.com', '7315');

    const [payload] = mockSend.mock.calls[0] as [{ html: string; attachments: { content: string; contentId: string; contentType: string }[] }];
    const [banner] = payload.attachments;

    expect(payload.attachments).toHaveLength(1);
    expect(banner.contentType).toBe('image/png');
    expect(Buffer.from(banner.content, 'base64').subarray(1, 4).toString()).toBe('PNG');
    expect(payload.html).toContain(`src="cid:${banner.contentId}"`);
    expect(payload.html).toContain('10 minutes');
  });

  it('attaches only the logo to the onboarding email and links to the first allowed origin when FRONTEND_URL is not set', async () => {
    mockSend.mockResolvedValue({ data: { id: 'mail-id' }, error: null });
    const service = new AuthMailService(
      new ConfigService({ RESEND_API_KEY: 'test-key', FRONTEND_URL: '', CORS_ALLOWED_ORIGINS: 'https://app.example.com,https://other.example.com' }),
    );

    await service.sendOnboardingCongratulations('maria@example.com', 'Maria', 'Acme');

    const [payload] = mockSend.mock.calls[0] as [{ html: string; attachments: { contentId: string }[] }];

    expect(payload.attachments.map(({ contentId }) => contentId)).toEqual(['gr8booksneo-logo']);
    expect(payload.html).toContain('href="https://app.example.com/books/dashboard"');
  });

  it('attaches only the icons to the company created email', async () => {
    mockSend.mockResolvedValue({ data: { id: 'mail-id' }, error: null });
    const service = new AuthMailService(new ConfigService({ RESEND_API_KEY: 'test-key', FRONTEND_URL: 'https://app.example.com' }));

    await service.sendCompanyCreated('ana@example.com', 'Ana', 'Acme');

    const [payload] = mockSend.mock.calls[0] as [{ html: string; attachments: { contentId: string }[] }];

    expect(payload.attachments.map(({ contentId }) => contentId)).toEqual(['gr8booksneo-icon-billing', 'gr8booksneo-icon-branches', 'gr8booksneo-icon-users']);
    expect(payload.html).toContain('href="https://app.example.com/workspace/dashboard"');
  });
});
