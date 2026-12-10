import { strict as assert } from 'node:assert';
import { PrismaClient, Prisma } from '#gr8neo/prisma/books';
import { Test } from '@nestjs/testing';
import { BooksContextModule } from '../../src/core/access/books-context.module';
import { PrismaModule } from '../../src/prisma/prisma.module';
import { BooksPrismaService } from '../../src/prisma/books-prisma.service';
import { domainPrismaClientOptions } from '../../src/prisma/postgres-url';
import { ItemsService } from '../../src/books/item-management/items/items.service';
import { ItemBasicInfoType } from '../../src/books/item-management/items/dto/item-basic-info.dto';
import { AppRole } from '../../src/common/enums/app-role.enum';
import type { AuthUser } from '../../src/common/interfaces/auth-user.interface';
import { assertLocalDatabase } from '../../prisma/scripts/assertLocalDatabase';

// Run with: node scripts/shared/run-with-env.cjs .env ts-node scripts/books/verify-item-suppliers.ts
// All writes are rolled back, including failures.
async function verify() {
  assertLocalDatabase();
  const options = domainPrismaClientOptions('books');
  const prisma = new PrismaClient(options);
  const rollback = new Error('verification rollback');
  try {
    await prisma.$transaction(
      async (tx) => {
        const category = await tx.itemCategory.findFirst({ where: { status: 'ACTIVE', deletedAt: null } });
        assert(category, 'An active category is needed in the local database.');
        const unit = await tx.unitOfMeasurement.findFirst({ where: { companyId: category.companyId, status: 'ACTIVE', deletedAt: null } });
        assert(unit, 'An active UOM is needed in the category company.');
        const vendor = await tx.party.create({
          data: {
            companyId: category.companyId,
            partyCodeNo: `VERIFY-VENDOR-${Date.now()}`,
            classification: 'NON_INDIVIDUAL',
            partyTypes: ['VENDOR'],
            partyName: 'Verification vendor',
          },
        });
        assert(vendor, 'An active vendor is needed in the category company.');
        // A test-only nested transaction adapter keeps every service write inside
        // this rollback fixture. Core lookups still use their real domain owner.
        const fixture = await Test.createTestingModule({ imports: [PrismaModule, BooksContextModule], providers: [ItemsService] })
          .overrideProvider(BooksPrismaService)
          .useValue({ persistence: { ...tx, $transaction: (operation: (client: Prisma.TransactionClient) => Promise<unknown>) => operation(tx) } })
          .compile();
        try {
          const service = fixture.get(ItemsService);
          const user = { id: 1, companyId: category.companyId, role: AppRole.SUPER_ADMIN } as AuthUser;
          const supplier = { supplierId: vendor.id.toString(), supplierCode: 'VERIFY-SKU', leadTime: '2 weeks', cost: 12.34, isDefault: true };
          const item = await service.create(user, {
            code: `VERIFY-${Date.now()}`,
            name: 'Supplier persistence verification',
            itemType: ItemBasicInfoType.GOODS,
            categoryId: category.id.toString(),
            unitOfMeasurementId: unit.id.toString(),
            suppliers: [supplier],
          });
          let reloaded = await service.findOne(user, item.id);
          assert.equal(reloaded.suppliers[0].supplierCode, 'VERIFY-SKU');
          assert.equal(reloaded.suppliers[0].cost, 12.34);
          assert.equal(reloaded.suppliers[0].leadTime, '2 weeks');
          assert.equal(reloaded.suppliers[0].isDefault, true);
          await service.update(user, item.id, { suppliers: [{ ...supplier, cost: 0, supplierCode: 'UPDATED' }] });
          reloaded = await service.findOne(user, item.id);
          assert.equal(reloaded.suppliers.length, 1);
          assert.equal(reloaded.suppliers[0].cost, 0);
          assert.equal(reloaded.suppliers[0].supplierCode, 'UPDATED');
          await assert.rejects(service.update(user, item.id, { suppliers: [supplier, { ...supplier, isDefault: false }] }));
          assert.equal((await service.findOne(user, item.id)).suppliers[0].supplierCode, 'UPDATED');
          await service.update(user, item.id, { suppliers: [] });
          assert.equal((await service.findOne(user, item.id)).suppliers.length, 0);
          console.log('PASS: supplier create, reload, update, duplicate rejection, and removal; rolling back verification data.');
        } finally {
          await fixture.close();
        }
        throw rollback;
      },
      { timeout: 30000 },
    );
  } catch (error) {
    if (error !== rollback) throw error;
  } finally {
    await prisma.$disconnect();
  }
}

void verify().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
