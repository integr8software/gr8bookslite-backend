import { Injectable } from '@nestjs/common';
import { RealtimeRooms, type RealtimeEvent } from './realtime.constants';
import { RealtimeGateway } from './realtime.gateway';

export { RealtimeRooms } from './realtime.constants';
export type { RealtimeEvent } from './realtime.constants';

@Injectable()
export class RealtimeService {
  constructor(private readonly gateway: RealtimeGateway) {}

  emit(room: string | string[], event: RealtimeEvent, payload?: Record<string, unknown>): void {
    this.gateway.server?.to(room).emit(event, payload ?? {});
  }

  // Call only after the submit transaction commits, so approvers' pending list refreshes without a rolled-back signal.
  signalApprovalSubmitted(companyId: number, moduleScope: string, status: string): void {
    if (status === 'FOR_APPROVAL') this.emit(RealtimeRooms.company(companyId), 'approvals.changed', { moduleScope });
  }
}
