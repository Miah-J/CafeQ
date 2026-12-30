import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

const MINUTE = 60_000;
/** Open pages ask for news every few seconds, so reading gets more room. */
const READS = 600;
const WRITES = 60;

const isRead = (context: ExecutionContext) =>
  context.switchToHttp().getRequest<{ method: string }>().method === 'GET';

/** Limits what one address can do on a public demo, all routes together. */
@Injectable()
export class DemoLimitGuard extends ThrottlerGuard {
  async onModuleInit(): Promise<void> {
    await super.onModuleInit();
    this.throttlers = [
      {
        name: 'demo',
        ttl: MINUTE,
        limit: (context) => (isRead(context) ? READS : WRITES),
      },
    ];
  }

  protected generateKey(context: ExecutionContext, address: string): string {
    return `demo:${isRead(context) ? 'read' : 'write'}:${address}`;
  }
}
