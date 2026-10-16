import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';

const requests = new AsyncLocalStorage<{ idempotencyKey: unknown }>();
export function financialRequestKey(): unknown {
  return requests.getStore()?.idempotencyKey;
}

/** Capture transport metadata only. Enforcement is restricted to financial CREATE in domain mode. */
@Injectable()
export class FinancialRequestContextInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const request = context.switchToHttp().getRequest<{ headers: Record<string, string | string[] | undefined> }>();
    return new Observable((subscriber) =>
      requests.run({ idempotencyKey: request.headers['idempotency-key'] }, () => {
        const subscription = next.handle().subscribe(subscriber);
        return () => subscription.unsubscribe();
      }),
    );
  }
}
