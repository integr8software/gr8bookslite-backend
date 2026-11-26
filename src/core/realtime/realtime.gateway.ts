import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { OnGatewayConnection, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { parseCorsAllowedOrigins } from '../../app.setup';
import { AccessControlService } from '../../common/access/access-control.service';
import { JwtPayload } from '../../common/interfaces/jwt-payload.interface';
import { getJwtSecret } from '../auth/utils/jwt-config.util';
import { RealtimeRooms } from './realtime.constants';
import { deriveRealtimeTicketSecret, RealtimeAudience } from './utils/realtime-ticket.util';

@WebSocketGateway({
  namespace: '/realtime',
  cors: {
    // Evaluated per handshake: .env is only loaded into process.env after this decorator runs.
    origin: (origin: string | undefined, callback: (error: Error | null, allow?: boolean) => void) => {
      callback(null, !origin || parseCorsAllowedOrigins(new ConfigService()).includes(origin));
    },
    credentials: true,
  },
})
export class RealtimeGateway implements OnGatewayConnection {
  private readonly logger = new Logger(RealtimeGateway.name);

  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly jwtService: JwtService,
    private readonly accessControlService: AccessControlService,
    private readonly configService: ConfigService,
  ) {}

  async handleConnection(socket: Socket) {
    const ticket: unknown = socket.handshake.auth?.ticket;

    if (typeof ticket !== 'string' || !ticket) {
      this.reject(socket);
      return;
    }

    try {
      const payload = await this.jwtService.verifyAsync<JwtPayload & { aud?: string }>(ticket, {
        secret: deriveRealtimeTicketSecret(getJwtSecret(this.configService)),
        audience: RealtimeAudience,
      });

      if (payload.aud !== RealtimeAudience) {
        this.reject(socket);
        return;
      }

      const user = await this.accessControlService.resolveAuthUser(payload);
      const rooms: string[] = [RealtimeRooms.user(user.id)];

      if (user.companyId !== null) {
        rooms.push(RealtimeRooms.company(user.companyId));
        if (user.membershipRole === 'ADMIN') {
          rooms.push(RealtimeRooms.companyAdmins(user.companyId));
        }
      }

      rooms.push(RealtimeRooms.platform);
      await socket.join(rooms);
    } catch (error) {
      this.logger.warn(`Realtime connection rejected: ${error instanceof Error ? error.message : 'unknown error'}`);
      this.reject(socket);
    }
  }

  private reject(socket: Socket) {
    socket.emit('unauthorized');
    socket.disconnect(true);
  }
}
