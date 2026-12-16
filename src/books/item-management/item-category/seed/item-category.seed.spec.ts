import { resolveItemCategoryAccountingAccounts } from '../utils/item-category-accounting.util';
import { seedItemCategoryTree } from './item-category.seed';

jest.mock('../utils/item-category-accounting.util', () => ({ resolveItemCategoryAccountingAccounts: jest.fn().mockResolvedValue({}) }));

/** A fake transaction holding categories in memory: upserts match parent + name, as the real seeder does. */
function createTx() {
  const categories: Array<{ id: bigint; parentId: bigint | null; name: string; code: string }> = [];
  const tx = {
    itemCategory: {
      findFirst: jest.fn(async ({ where }: { where: { parentId?: bigint | null; name?: { equals: string }; code?: { equals: string } } }) => {
        if (where.code) return categories.find((category) => category.code === where.code!.equals) ?? null;
        return categories.find((category) => category.parentId === where.parentId && category.name.toLowerCase() === where.name!.equals.toLowerCase()) ?? null;
      }),
      findMany: jest.fn(async () => categories.map(({ code }) => ({ code }))),
      create: jest.fn(async ({ data }: { data: { parentId: bigint | null; name: string; code: string } }) => {
        const category = { id: BigInt(categories.length + 1), parentId: data.parentId, name: data.name, code: data.code };
        categories.push(category);
        return { id: category.id };
      }),
      update: jest.fn(),
    },
  };
  return { tx, categories };
}

// Decision 2026-12-15: Accounting Setup saves exactly the approved tree; removed sub-categories never come back.
describe('seedItemCategoryTree', () => {
  const approved = {
    name: 'Gadgets',
    seedPath: [0],
    children: [{ name: 'Audio & Video', seedPath: [0, 0], children: [{ name: 'Televisions', seedPath: [0, 0, 0] }] }, { name: 'Drones' }],
  };

  it('saves only the approved nodes, keeps the renamed default seed codes and codes new ones after the defaults', async () => {
    const { tx, categories } = createTx();

    const created = await seedItemCategoryTree(tx as never, 11, approved, [20]);

    expect(created).toBe(4);
    expect(categories.map(({ name, code }) => `${code} ${name}`)).toEqual([
      'IC-001 Gadgets',
      'IC-001-001 Audio & Video',
      'IC-001-001-001 Televisions',
      // Electronics has 3 default sub-categories, so a new one is the fourth.
      'IC-001-004 Drones',
    ]);
  });

  it('gives the root the existing accounts it is passed, so they are not created again', async () => {
    const { tx } = createTx();
    const existing = { inventoryAccountId: 51n };

    await seedItemCategoryTree(tx as never, 11, { name: 'Cameras' }, [20], existing);

    expect(jest.mocked(resolveItemCategoryAccountingAccounts)).toHaveBeenCalledWith(tx, 11, 'Cameras', undefined, existing);
  });

  it('adds nothing when the same branch is saved again', async () => {
    const { tx, categories } = createTx();
    await seedItemCategoryTree(tx as never, 11, approved, [20]);

    await expect(seedItemCategoryTree(tx as never, 11, approved, [20])).resolves.toBe(0);
    expect(categories).toHaveLength(4);
  });
});
