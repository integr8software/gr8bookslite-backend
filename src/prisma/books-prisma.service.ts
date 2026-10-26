import { Injectable, OnModuleDestroy } from '@nestjs/common';
import type { PrismaClient } from '../../generated/prisma/books';
import { domainPrismaClientOptions } from './postgres-url';

@Injectable()
export class BooksPrismaService implements OnModuleDestroy {
  private instance?: PrismaClient;
  private closed = false;
  private disconnecting?: Promise<void>;

  get client(): PrismaClient {
    if (this.closed) {
      throw new Error('BooksPrismaService has been shut down.');
    }
    if (!this.instance) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { PrismaClient: Client } = require('#gr8neo/prisma/books') as typeof import('../../generated/prisma/books');
      this.instance = new Client(domainPrismaClientOptions('books'));
    }
    return this.instance;
  }

  get persistence(): PrismaClient {
    return this.client;
  }

  async onModuleDestroy(): Promise<void> {
    this.closed = true;
    if (this.instance) {
      this.disconnecting ??= this.instance.$disconnect();
      await this.disconnecting;
    }
  }
}
