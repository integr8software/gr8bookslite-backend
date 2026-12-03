import type { RealtimeGateway } from './realtime.gateway';
import { RealtimeService } from './realtime.service';

describe('RealtimeService', () => {
  it('emits the event to the room with an empty payload by default', () => {
    const emit = jest.fn();
    const to = jest.fn(() => ({ emit }));
    new RealtimeService({ server: { to } } as unknown as RealtimeGateway).emit('user:u-1', 'announcements.changed');
    expect(to).toHaveBeenCalledWith('user:u-1');
    expect(emit).toHaveBeenCalledWith('announcements.changed', {});
  });

  it('is a no-op before the socket server is initialized', () => {
    const service = new RealtimeService({ server: undefined } as unknown as RealtimeGateway);
    expect(() => service.emit('user:u-1', 'data.changed', { id: 'x' })).not.toThrow();
  });

  it('signals the company room only when a submission lands in FOR_APPROVAL', () => {
    const emit = jest.fn();
    const to = jest.fn(() => ({ emit }));
    const service = new RealtimeService({ server: { to } } as unknown as RealtimeGateway);
    service.signalApprovalSubmitted(7, 'CV', 'DRAFT');
    service.signalApprovalSubmitted(7, 'CV', 'POSTED');
    expect(to).not.toHaveBeenCalled();
    service.signalApprovalSubmitted(7, 'CV', 'FOR_APPROVAL');
    expect(to).toHaveBeenCalledWith('company:7');
    expect(emit).toHaveBeenCalledWith('approvals.changed', { moduleScope: 'CV' });
  });
});
