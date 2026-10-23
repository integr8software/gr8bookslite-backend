import { Module } from '@nestjs/common';
import { CacheModule } from '@nestjs/cache-manager';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from './prisma/prisma.module';
import { BooksModule } from './books/books.module';
import { CoreModule } from './core/core.module';
import { CrmModule } from './crm/crm.module';
import { PayrollModule } from './payroll/payroll.module';
import { HealthModule } from './shared/health/health.module';
import { validateEnvironment } from './config/environment';
import { StorageModule } from './storage/storage.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnvironment,
    }),
    CacheModule.register({
      isGlobal: true,
      ttl: 60_000,
    }),
    ThrottlerModule.forRoot([
      {
        name: 'default',
        ttl: 60_000,
        limit: 300,
      },
    ]),
    PrismaModule,
    StorageModule,
    CoreModule,
    BooksModule,
    PayrollModule,
    CrmModule,
    HealthModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
