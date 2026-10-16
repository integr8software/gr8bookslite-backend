import { Global, Module } from '@nestjs/common';
import { CorePrismaService } from './core-prisma.service';
import { BooksPrismaService } from './books-prisma.service';

@Global()
@Module({
  providers: [CorePrismaService, BooksPrismaService],
  exports: [CorePrismaService, BooksPrismaService],
})
export class PrismaModule {}
