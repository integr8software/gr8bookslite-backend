import { BadRequestException } from '@nestjs/common';
import { ChartAccountStatus } from '#gr8neo/prisma/books';
import { describe, expect, it, jest } from '@jest/globals';
import { PurchaseRequestItemDto } from './dto/purchase-request-item.dto';
import { PurchaseRequestService, reconcilePurchaseRequestEntryIds } from './purchase-request.service';

type BuildItemData = (
  companyId: number,
  branchUnitId: number,
  items: PurchaseRequestItemDto[],
  purchaseType: string,
  allowIncomplete?: boolean,
  vatInclusive?: boolean,
) => Promise<Array<Record<string, unknown>>>;

describe('reconcilePurchaseRequestEntryIds', () => {
  const existingEntries = [
    { id: 38n, lineNo: 1 },
    { id: 39n, lineNo: 2 },
  ];

  it('preserves submitted entry IDs and identifies removed rows', () => {
    const result = reconcilePurchaseRequestEntryIds(existingEntries, [{ id: '39' }, {}]);

    expect(result.entryIds).toEqual([39n, null]);
    expect(result.removedEntries).toEqual([{ id: 38n, lineNo: 1 }]);
  });

  it('rejects an entry ID that belongs to another request', () => {
    expect(() => reconcilePurchaseRequestEntryIds(existingEntries, [{ id: '99' }])).toThrow(
      new BadRequestException('A purchase request entry does not belong to this request. Refresh the page and try again.'),
    );
  });

  it('rejects duplicate entry IDs in one update', () => {
    expect(() => reconcilePurchaseRequestEntryIds(existingEntries, [{ id: '38' }, { id: '38' }])).toThrow(
      new BadRequestException('A purchase request entry cannot be included more than once.'),
    );
  });
});

describe('PurchaseRequestService entry source handling', () => {
  function createService() {
    const findResponsibilityCenter: jest.MockedFunction<(args: unknown) => Promise<null>> = jest.fn();
    const findServiceMaintenance: jest.MockedFunction<(args: unknown) => Promise<{ id: bigint } | null>> = jest.fn();
    const prisma = {
      responsibilityCenter: { findFirst: findResponsibilityCenter },
      serviceMaintenance: { findFirst: findServiceMaintenance },
    };
    const prismaProvider = { persistence: prisma };
    const core = {};
    const service = new PurchaseRequestService(prismaProvider as never, core as never);
    const purchaseRequestService = service as unknown as { buildItemData: BuildItemData };
    const buildItemData: BuildItemData = (companyId, branchUnitId, items, purchaseType, allowIncomplete, vatInclusive) =>
      purchaseRequestService.buildItemData(companyId, branchUnitId, items, purchaseType, allowIncomplete, vatInclusive);

    return { buildItemData, findServiceMaintenance };
  }

  it('stores the selected Service Maintenance ID and clears item-only fields for Services', async () => {
    const { buildItemData, findServiceMaintenance } = createService();
    findServiceMaintenance.mockResolvedValue({ id: 42n });

    const [entry] = await buildItemData(7, 3, [createItem({ itemId: 'local-item-1', serviceMaintenanceId: '42' })], 'Services');

    expect(findServiceMaintenance).toHaveBeenCalledWith({
      where: {
        id: 42n,
        companyId: 7,
        deletedAt: null,
        status: ChartAccountStatus.ACTIVE,
      },
    });
    expect(entry).toEqual(
      expect.objectContaining({
        itemId: null,
        serviceMaintenanceId: 42n,
        itemCode: 'ITEM-1',
        barcode: null,
        uom: null,
      }),
    );
  });

  it.each(['Goods', 'Assets'])('stores the Item ID and does not resolve a service for %s', async (purchaseType) => {
    const { buildItemData, findServiceMaintenance } = createService();

    const [entry] = await buildItemData(7, 3, [createItem({ itemId: 'local-item-1' })], purchaseType);

    expect(findServiceMaintenance).not.toHaveBeenCalled();
    expect(entry).toEqual(
      expect.objectContaining({
        itemId: 'local-item-1',
        serviceMaintenanceId: null,
        barcode: '123456',
        uom: 'PC',
      }),
    );
  });

  it('allows a goods line without a barcode', async () => {
    const { buildItemData } = createService();

    const [entry] = await buildItemData(7, 3, [createItem({ barcode: null })], 'Goods');

    expect(entry).toEqual(expect.objectContaining({ barcode: null, uom: 'PC' }));
  });

  it('applies VAT-inclusive selection to every persisted entry', async () => {
    const { buildItemData } = createService();

    const [entry] = await buildItemData(7, 3, [createItem()], 'Goods', false, true);

    expect(entry).toEqual(expect.objectContaining({ vatInclusive: true }));
  });

  it('supports Goods & Services by correctly routing item vs service lines', async () => {
    const { buildItemData, findServiceMaintenance } = createService();
    findServiceMaintenance.mockResolvedValue({ id: 42n });

    const entries = await buildItemData(
      7,
      3,
      [createItem({ itemId: 'item-1', barcode: '123', uom: 'PC' }), createItem({ serviceMaintenanceId: '42', description: 'Repair service' })],
      'Goods & Services',
    );

    expect(entries[0]).toEqual(
      expect.objectContaining({
        itemId: 'item-1',
        serviceMaintenanceId: null,
        barcode: '123',
        uom: 'PC',
      }),
    );
    expect(entries[1]).toEqual(
      expect.objectContaining({
        itemId: null,
        serviceMaintenanceId: 42n,
        barcode: null,
        uom: null,
      }),
    );
  });

  it('rejects a Service ID that is not active in the current company', async () => {
    const { buildItemData, findServiceMaintenance } = createService();
    findServiceMaintenance.mockResolvedValue(null);

    await expect(buildItemData(7, 3, [createItem({ serviceMaintenanceId: '99' })], 'Services')).rejects.toThrow(
      new BadRequestException('Select a valid service from Service Maintenance.'),
    );
  });
});

function createItem(overrides: Partial<PurchaseRequestItemDto> = {}): PurchaseRequestItemDto {
  return {
    itemCode: 'ITEM-1',
    barcode: '123456',
    description: 'Maintenance service',
    uom: 'PC',
    qty: 2,
    lotNo: 'LOT-1',
    cost: 100,
    ...overrides,
  };
}
