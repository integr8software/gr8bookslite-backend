import { Injectable, OnModuleDestroy } from '@nestjs/common';
import type { PrismaClient } from '../../generated/prisma/books';
import { domainPrismaClientOptions } from './postgres-url';
import { activePersistenceOptions } from './persistence-target';

/** One lazy domain client; active persistence retains the legacy database until approved cutover. */
@Injectable()
export class BooksPrismaService implements OnModuleDestroy {
  private instance?: PrismaClient;
  private target?: 'legacy' | 'domain';
  private closed = false;
  private disconnecting?: Promise<void>;

  /** One generated client per provider; supports native queries and $transaction. */
  get persistence(): PrismaClient {
    const { target, options } = activePersistenceOptions('books');
    return this.getClient(target, options);
  }

  get client(): PrismaClient {
    return this.getClient('domain', domainPrismaClientOptions('books'));
  }

  private getClient(target: 'legacy' | 'domain', options: ReturnType<typeof domainPrismaClientOptions>): PrismaClient {
    if (this.closed) {
      throw new Error('BooksPrismaService has been shut down.');
    }
    if (this.target && this.target !== target) {
      throw new Error('A Prisma provider cannot switch database targets after initialization.');
    }
    if (!this.instance) {
      // A root package import works from both src/ and dist/src/ without relying on cwd.
      // Loading and constructing the client is deferred until configuration is valid.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { PrismaClient: Client } = require('#gr8neo/prisma/books') as typeof import('../../generated/prisma/books');
      this.instance = new Client(options);
      this.target = target;
    }
    return this.instance;
  }

  async onModuleDestroy(): Promise<void> {
    this.closed = true;
    if (this.instance) {
      this.disconnecting ??= this.instance.$disconnect();
      await this.disconnecting;
    }
  }
}
