import type { ConfigService } from '@nestjs/config';
import type { JwtService } from '@nestjs/jwt';
import type { Socket } from 'socket.io';
import type { AccessControlService } from '../../common/access/access-control.service';
import { RealtimeGateway } from './realtime.gateway';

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
    expect(socket.disconnect).toHaveBeenCalledWith(true);
    expect(verifyAsync).not.toHaveBeenCalled();
  });

  it('disconnects when the ticket lacks the realtime audience', async () => {
    verifyAsync.mockResolvedValue({ sub: 3, aud: 'other' });
    const socket = createSocket('t');
    await connect(socket);
    expect(socket.disconnect).toHaveBeenCalledWith(true);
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
