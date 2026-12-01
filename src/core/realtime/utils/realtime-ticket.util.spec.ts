import { JwtService } from '@nestjs/jwt';
import { deriveRealtimeTicketSecret } from './realtime-ticket.util';

describe('deriveRealtimeTicketSecret', () => {
  it('is stable and differs from the base secret', () => {
    expect(deriveRealtimeTicketSecret('s')).toBe(deriveRealtimeTicketSecret('s'));
    expect(deriveRealtimeTicketSecret('s')).not.toBe('s');
  });

  it('produces tickets the REST base secret rejects', async () => {
    const jwt = new JwtService();
    const ticket = await jwt.signAsync({ sub: 1 }, { secret: deriveRealtimeTicketSecret('s'), audience: 'realtime', expiresIn: 60 });

    await expect(jwt.verifyAsync(ticket, { secret: 's' })).rejects.toThrow();
    await expect(jwt.verifyAsync(ticket, { secret: deriveRealtimeTicketSecret('s'), audience: 'realtime' })).resolves.toMatchObject({ sub: 1 });
  });
});
