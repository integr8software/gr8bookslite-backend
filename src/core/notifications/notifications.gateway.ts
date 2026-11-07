import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { MembershipStatus, UserStatus } from '#gr8neo/prisma/core';
import type { Server, Socket } from 'socket.io';
import type { JwtPayload } from '../../common/interfaces/jwt-payload.interface';
import { CorePrismaService } from '../../prisma/core-prisma.service';
import { getJwtSecret } from '../auth/utils/jwt-config.util';
import { NOTIFICATION_SOCKET_EVENTS, NOTIFICATION_SOCKET_NAMESPACE, type AuthenticatedSocketContext } from './types/notification.types';
import { buildUserRoom, extractHandshakeToken, resolveUserSocketRooms } from './utils/notification-rooms.util';

@WebSocketGateway({
  namespace: NOTIFICATION_SOCKET_NAMESPACE,
  cors: {
    origin: true,
    credentials: true,
  },
})
export class NotificationsGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(NotificationsGateway.name);

  @WebSocketServer()
  server?: Server;

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly prisma: CorePrismaService,
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    try {
      const token = extractHandshakeToken(client.handshake);
      if (!token) {
        client.disconnect(true);
        return;
      }

      const context = await this.authenticateAndJoinRooms(client, token);
      if (!context) {
        client.disconnect(true);
      }
    } catch (error) {
      this.logger.debug(`Rejected WebSocket connection (${client.id}): ${error instanceof Error ? error.message : 'invalid token'}`);
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket): void {
    const data = client.data as { notificationAuth?: AuthenticatedSocketContext } | undefined;
    if (data?.notificationAuth) {
      delete data.notificationAuth;
    }
  }

  @SubscribeMessage(NOTIFICATION_SOCKET_EVENTS.CONTEXT_SWITCH)
  async handleContextSwitch(@ConnectedSocket() client: Socket, @MessageBody() body: { token?: string; companyId?: number | null } | undefined) {
    try {
      const token = body?.token?.trim() || extractHandshakeToken(client.handshake);
      if (!token) {
        return { authenticated: false };
      }

      const previousContext = (client.data as { notificationAuth?: AuthenticatedSocketContext } | undefined)?.notificationAuth;
      if (previousContext?.rooms?.length) {
        for (const room of previousContext.rooms) {
          await client.leave(room);
        }
      }

      const updatedContext = await this.authenticateAndJoinRooms(client, token, body?.companyId);
      if (!updatedContext) {
        client.disconnect(true);
        return { authenticated: false };
      }

      client.emit(NOTIFICATION_SOCKET_EVENTS.CONTEXT_SWITCHED, {
        activeCompanyId: updatedContext.activeCompanyId,
        rooms: updatedContext.rooms,
      });

      return {
        authenticated: true,
        activeCompanyId: updatedContext.activeCompanyId,
      };
    } catch {
      client.disconnect(true);
      return { authenticated: false };
    }
  }

  emitToRooms(rooms: readonly string[], event: string, payload: unknown): void {
    if (!this.server || rooms.length === 0) {
      return;
    }

    const uniqueRooms = [...new Set(rooms.filter(Boolean))];
    if (uniqueRooms.length === 0) {
      return;
    }

    this.server.to(uniqueRooms).emit(event, payload);
  }

  emitToUser(userId: number, event: string, payload: unknown): void {
    if (!Number.isInteger(userId) || userId <= 0) {
      return;
    }

    this.emitToRooms([buildUserRoom(userId)], event, payload);
  }

  private async authenticateAndJoinRooms(client: Socket, token: string, overrideCompanyId?: number | null): Promise<AuthenticatedSocketContext | null> {
    const payload = await this.jwtService.verifyAsync<JwtPayload>(token, {
      secret: getJwtSecret(this.configService),
    });

    if (!payload?.sub || !Number.isInteger(payload.sub)) {
      return null;
    }

    const user = await this.prisma.persistence.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        status: true,
        memberships: {
          where: { status: MembershipStatus.ACTIVE },
          select: {
            companyId: true,
            role: true,
          },
        },
      },
    });

    if (!user || user.status !== UserStatus.ACTIVE) {
      return null;
    }

    const rooms = resolveUserSocketRooms(user.id, user.memberships);
    await client.join(rooms);

    const activeCompanyId = overrideCompanyId !== undefined ? overrideCompanyId : (payload.companyId ?? null);

    const context: AuthenticatedSocketContext = {
      userId: user.id,
      activeCompanyId,
      memberships: user.memberships,
      rooms,
    };

    (client.data as { notificationAuth?: AuthenticatedSocketContext }).notificationAuth = context;
    return context;
  }
}
