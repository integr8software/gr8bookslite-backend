import { Injectable, OnModuleDestroy } from '@nestjs/common';
import type { PrismaClient } from '../../generated/prisma/payroll';
import { domainPrismaClientOptions } from './postgres-url';

@Injectable()
export class PayrollPrismaService implements OnModuleDestroy {
  private instance?: PrismaClient;
  private closed = false;
  private disconnecting?: Promise<void>;

  get client(): PrismaClient {
    if (this.closed) {
      throw new Error('PayrollPrismaService has been shut down.');
    }
    if (!this.instance) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { PrismaClient: Client } = require('#gr8neo/prisma/payroll') as typeof import('../../generated/prisma/payroll');
      this.instance = new Client(domainPrismaClientOptions('payroll'));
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
