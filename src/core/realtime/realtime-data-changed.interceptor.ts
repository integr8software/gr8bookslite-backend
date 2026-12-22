import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Request } from 'express';
import { Observable, tap } from 'rxjs';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { RealtimeRooms } from './realtime.constants';
import { RealtimeService } from './realtime.service';

const DataChangingMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** Session and socket routes change no company data that a list shows. */
const IgnoredPathPattern = /\/(auth|realtime)(\/|$)/;

/**
 * Emits `data.changed` to the company room after any successful write, so open module lists refetch.
 * The handler has returned by then, so its transaction has committed. Failed requests emit nothing.
 */
@Injectable()
export class RealtimeDataChangedInterceptor implements NestInterceptor {
  constructor(private readonly realtime: RealtimeService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();

    const request = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const path = getRoutePath(request);

    if (!DataChangingMethods.has(request.method) || IgnoredPathPattern.test(path)) return next.handle();

    return next.handle().pipe(
      tap(() => {
        const user = request.user;
        if (!user?.companyId) return;
        this.realtime.emit(RealtimeRooms.company(user.companyId), 'data.changed', {
          resource: path,
          actorUserId: user.id,
        });
      }),
    );
  }
}

function getRoutePath(request: Request) {
  const routePath = (request.route as { path?: unknown } | undefined)?.path;
  return `${request.baseUrl ?? ''}${typeof routePath === 'string' ? routePath : request.path}`;
}
