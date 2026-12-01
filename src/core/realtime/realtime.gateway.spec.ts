import type { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Socket } from 'socket.io';
import type { AccessControlService } from '../../common/access/access-control.service';
import { RealtimeGateway } from './realtime.gateway';
import { deriveRealtimeTicketSecret } from './utils/realtime-ticket.util';

function createSocket(ticket?: string) {
  return {
    handshake: { auth: { ticket } },
    join: jest.fn(),
    emit: jest.fn(),
    disconnect: jest.fn(),
  };
}

describe('RealtimeGateway', () => {
  const verifyAsync = jest.fn();
  const resolveAuthUser = jest.fn();
  let gateway: RealtimeGateway;

  const connect = (socket: ReturnType<typeof createSocket>) => gateway.handleConnection(socket as unknown as Socket);

  beforeEach(() => {
    jest.resetAllMocks();
    gateway = new RealtimeGateway(
      { verifyAsync } as unknown as JwtService,
      { resolveAuthUser } as unknown as AccessControlService,
      { get: () => 's' } as unknown as ConfigService,
    );
    jest.spyOn(gateway['logger'], 'warn').mockImplementation();
  });

  it('disconnects when no ticket is sent', async () => {
    const socket = createSocket();
    await connect(socket);
    expect(socket.emit).toHaveBeenCalledWith('unauthorized');
    expect(socket.disconnect).toHaveBeenCalledWith(true);
    expect(verifyAsync).not.toHaveBeenCalled();
  });

  it('disconnects when the ticket lacks the realtime audience', async () => {
    verifyAsync.mockResolvedValue({ sub: 3, aud: 'other' });
    const socket = createSocket('t');
    await connect(socket);
    expect(socket.emit).toHaveBeenCalledWith('unauthorized');
    expect(socket.disconnect).toHaveBeenCalledWith(true);
    expect(resolveAuthUser).not.toHaveBeenCalled();
  });

  it('verifies the ticket with the derived secret and realtime audience', async () => {
    verifyAsync.mockResolvedValue({ sub: 3, aud: 'realtime' });
    resolveAuthUser.mockResolvedValue({ id: 3, companyId: null, membershipRole: null });
    await connect(createSocket('the-ticket'));
    expect(verifyAsync).toHaveBeenCalledWith('the-ticket', { secret: deriveRealtimeTicketSecret('s'), audience: 'realtime' });
  });

  it('disconnects when ticket verification rejects (expired or forged)', async () => {
    verifyAsync.mockRejectedValue(new Error('jwt expired'));
    const socket = createSocket('t');
    await connect(socket);
    expect(socket.emit).toHaveBeenCalledWith('unauthorized');
    expect(socket.disconnect).toHaveBeenCalledWith(true);
    expect(resolveAuthUser).not.toHaveBeenCalled();
  });

  it('rejects a normal access token signed with the base secret (real JwtService)', async () => {
    const jwt = new JwtService();
    const realGateway = new RealtimeGateway(jwt, { resolveAuthUser } as unknown as AccessControlService, { get: () => 's' } as unknown as ConfigService);
    jest.spyOn(realGateway['logger'], 'warn').mockImplementation();
    const accessToken = await jwt.signAsync({ sub: 3, companyId: 7 }, { secret: 's', audience: 'realtime' });
    const socket = createSocket(accessToken);
    await realGateway.handleConnection(socket as unknown as Socket);
    expect(socket.disconnect).toHaveBeenCalledWith(true);
    expect(socket.join).not.toHaveBeenCalled();
    expect(resolveAuthUser).not.toHaveBeenCalled();
  });

  it('disconnects when the user can no longer be resolved', async () => {
    verifyAsync.mockResolvedValue({ sub: 3, aud: 'realtime' });
    resolveAuthUser.mockRejectedValue(new Error('gone'));
    const socket = createSocket('t');
    await connect(socket);
    expect(socket.emit).toHaveBeenCalledWith('unauthorized');
    expect(socket.disconnect).toHaveBeenCalledWith(true);
    expect(socket.join).not.toHaveBeenCalled();
  });

  it('joins admin rooms for a company admin', async () => {
    verifyAsync.mockResolvedValue({ sub: 3, aud: 'realtime' });
    resolveAuthUser.mockResolvedValue({ id: 3, companyId: 7, membershipRole: 'ADMIN' });
    const socket = createSocket('t');
    await connect(socket);
    expect(socket.join).toHaveBeenCalledWith(['user:3', 'company:7', 'company:7:admins', 'platform']);
    expect(socket.disconnect).not.toHaveBeenCalled();
  });

  it('skips the admins room for a regular user', async () => {
    verifyAsync.mockResolvedValue({ sub: 3, aud: 'realtime' });
    resolveAuthUser.mockResolvedValue({ id: 3, companyId: 7, membershipRole: 'USER' });
    const socket = createSocket('t');
    await connect(socket);
    expect(socket.join).toHaveBeenCalledWith(['user:3', 'company:7', 'platform']);
  });

  it('joins only user and platform rooms without a company', async () => {
    verifyAsync.mockResolvedValue({ sub: 3, aud: 'realtime' });
    resolveAuthUser.mockResolvedValue({ id: 3, companyId: null, membershipRole: null });
    const socket = createSocket('t');
    await connect(socket);
    expect(socket.join).toHaveBeenCalledWith(['user:3', 'platform']);
  });
});
