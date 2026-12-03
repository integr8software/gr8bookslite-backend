import { createHmac } from 'node:crypto';

export const RealtimeAudience = 'realtime';

// Derived so a leaked ticket can never be replayed as a REST access token (which uses the base secret).
export function deriveRealtimeTicketSecret(baseSecret: string): string {
  return createHmac('sha256', baseSecret).update('realtime-ticket').digest('hex');
}
