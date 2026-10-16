import { type ExecutionContext } from '@nestjs/common';
import { firstValueFrom, Observable, of } from 'rxjs';
import { FinancialRequestContextInterceptor, financialRequestKey } from './financial-request-context';

function http(key?: string) {
  return {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => ({ headers: key ? { 'idempotency-key': key } : {} }) }),
  } as unknown as ExecutionContext;
}

describe('financial request key capture', () => {
  const interceptor = new FinancialRequestContextInterceptor();

  it('isolates concurrent asynchronous request subscriptions and clears context outside requests', async () => {
    const next = {
      handle: () =>
        new Observable((subscriber) => {
          const key = financialRequestKey();
          const timer = setTimeout(() => {
            subscriber.next([key, financialRequestKey()]);
            subscriber.complete();
          }, 5);
          return () => clearTimeout(timer);
        }),
    };
    const result = await Promise.all(['first', 'second'].map((key) => firstValueFrom(interceptor.intercept(http(key), next))));
    expect(result).toEqual([
      ['first', 'first'],
      ['second', 'second'],
    ]);
    expect(financialRequestKey()).toBeUndefined();
  });

  it('accepts existing requests without a header without enforcing domain CREATE policy', async () => {
    const next = { handle: () => of(financialRequestKey()) };
    await expect(firstValueFrom(interceptor.intercept(http(), next))).resolves.toBeUndefined();
  });

  it('passes non-HTTP calls through', () => {
    const result = of('rpc');
    const next = { handle: jest.fn(() => result) };
    expect(interceptor.intercept({ getType: () => 'rpc' } as ExecutionContext, next)).toBe(result);
    expect(next.handle).toHaveBeenCalledTimes(1);
  });
});
