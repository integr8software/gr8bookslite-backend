import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { rememberVerifiedCompanyContext } from '../../common/access/verified-company-context';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { RealtimeController } from './realtime.controller';

describe('RealtimeController', () => {
  it('keeps the login session id in the realtime ticket', async () => {
    const jwtService = new JwtService();
    const controller = new RealtimeController(jwtService, new ConfigService({ JWT_SECRET: 'test-secret' }));
    const user = { id: 7, companyId: null, systemRole: 'STANDARD' } as AuthUser;
    rememberVerifiedCompanyContext(user, { user: { id: 7, systemRole: 'STANDARD' }, membership: null, sessionId: 'current-session' });

    const { ticket } = await controller.issueTicket(user);

    expect(jwtService.decode(ticket)).toMatchObject({ sub: 7, sid: 'current-session' });
  });
});
