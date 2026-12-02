import { Injectable } from '@nestjs/common';
import type { RealtimeEvent } from './realtime.constants';
import { RealtimeGateway } from './realtime.gateway';

export { RealtimeRooms } from './realtime.constants';
export type { RealtimeEvent } from './realtime.constants';

@Injectable()
export class RealtimeService {
  constructor(private readonly gateway: RealtimeGateway) {}

  emit(room: string | string[], event: RealtimeEvent, payload?: Record<string, unknown>): void {
    this.gateway.server?.to(room).emit(event, payload ?? {});
  }
}
