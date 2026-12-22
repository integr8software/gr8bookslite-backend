import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of, throwError } from 'rxjs';
import { RealtimeDataChangedInterceptor } from './realtime-data-changed.interceptor';
import type { RealtimeService } from './realtime.service';

describe('RealtimeDataChangedInterceptor', () => {
  const makeContext = (request: Record<string, unknown>) =>
    ({
      getType: () => 'http',
      switchToHttp: () => ({ getRequest: () => request }),
    }) as unknown as ExecutionContext;
  const handler = (result = of({ ok: true })): CallHandler => ({ handle: () => result });
  const setup = () => {
    const emit = jest.fn();
    return { emit, interceptor: new RealtimeDataChangedInterceptor({ emit } as unknown as RealtimeService) };
  };
  const request = (overrides: Record<string, unknown> = {}) => ({
    method: 'POST',
    baseUrl: '/api/v1/cash-vouchers',
    route: { path: '/:id/status' },
    path: '/abc/status',
    user: { id: 5, companyId: 7 },
    ...overrides,
  });

  it('emits data.changed to the company room after a successful write', async () => {
    const { emit, interceptor } = setup();

    await lastValueFrom(interceptor.intercept(makeContext(request()), handler()));

    expect(emit).toHaveBeenCalledWith('company:7', 'data.changed', { resource: '/api/v1/cash-vouchers/:id/status', actorUserId: 5 });
  });

  it.each([
    ['a read', request({ method: 'GET' })],
    ['an auth route', request({ baseUrl: '/api/v1/auth', route: { path: '/refresh' } })],
    ['the realtime ticket route', request({ baseUrl: '/api/v1/realtime', route: { path: '/ticket' } })],
    ['a request without a company', request({ user: { id: 5, companyId: null } })],
  ])('does not emit for %s', async (_label, req) => {
    const { emit, interceptor } = setup();

    await lastValueFrom(interceptor.intercept(makeContext(req), handler()));

    expect(emit).not.toHaveBeenCalled();
  });

  it('does not emit when the write fails', async () => {
    const { emit, interceptor } = setup();

    await expect(lastValueFrom(interceptor.intercept(makeContext(request()), handler(throwError(() => new Error('boom')))))).rejects.toThrow('boom');
    expect(emit).not.toHaveBeenCalled();
  });
});
