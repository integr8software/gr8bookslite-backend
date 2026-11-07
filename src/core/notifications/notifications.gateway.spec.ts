import { MembershipRole, UserStatus } from '#gr8neo/prisma/core';
import type { ConfigService } from '@nestjs/config';
import type { JwtService } from '@nestjs/jwt';
import type { Socket } from 'socket.io';
import type { CorePrismaService } from '../../prisma/core-prisma.service';
import { NotificationsGateway } from './notifications.gateway';

describe('NotificationsGateway', () => {
  it('authenticates socket handshake token and joins user, global, company, and role rooms', async () => {
    const jwtService = {
      verifyAsync: jest.fn().mockResolvedValue({
        sub: 42,
        companyId: 7,
      }),
    } as unknown as JwtService;

    const configService = {
      get: jest.fn().mockReturnValue('test-secret-key-with-sufficient-length'),
    } as unknown as ConfigService;

    const prisma = {
      persistence: {
        user: {
          findUnique: jest.fn().mockResolvedValue({
            id: 42,
            status: UserStatus.ACTIVE,
            memberships: [
              { companyId: 7, role: MembershipRole.ADMIN },
              { companyId: 9, role: MembershipRole.USER },
            ],
          }),
        },
      },
    } as unknown as CorePrismaService;

    const gateway = new NotificationsGateway(jwtService, configService, prisma);
    const join = jest.fn().mockResolvedValue(undefined);
    const disconnect = jest.fn();
    const client = {
      id: 'sock-1',
      handshake: {
        auth: { token: 'valid-jwt-token' },
        headers: {},
      },
      data: {},
      join,
      disconnect,
    } as unknown as Socket;

    await gateway.handleConnection(client);

    expect(disconnect).not.toHaveBeenCalled();
    expect(join).toHaveBeenCalledWith([
      'user:42',
      'global:all',
      'company:7:all',
      'company:7:role:ADMIN',
      'company:7:user:42',
      'company:9:all',
      'company:9:role:USER',
      'company:9:user:42',
    ]);
  });
});
