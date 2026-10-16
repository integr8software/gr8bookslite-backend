import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe, VersioningType } from '@nestjs/common';
import { AppModule } from './../src/app.module';
import { CorePrismaService } from './../src/prisma/core-prisma.service';
import { BooksPrismaService } from './../src/prisma/books-prisma.service';

describe('App bootstrap (e2e)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(CorePrismaService)
      .useValue({
        onModuleDestroy: jest.fn(),
      })
      .overrideProvider(BooksPrismaService)
      .useValue({
        onModuleDestroy: jest.fn(),
      })
      .compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({
      type: VersioningType.URI,
    });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  it('boots with the main HTTP configuration', () => {
    expect(app).toBeDefined();
    expect(app.getHttpServer()).toBeDefined();
  });

  afterEach(async () => {
    await app.close();
  });
});
