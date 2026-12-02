import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ChartAccountStatus } from '#gr8neo/prisma/books';
import { describe, expect, it, jest } from '@jest/globals';
import { PurchaseRequestItemDto } from './dto/purchase-request-item.dto';
import { PurchaseRequestStatus } from '#gr8neo/prisma/books';
import { PurchaseRequestService, reconcilePurchaseRequestEntryIds, resolvePurchaseRequestSavedTransNo } from './purchase-request.service';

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
    const service = new PurchaseRequestService(prismaProvider as never, core as never, {} as never, {} as never);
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

describe('PurchaseRequestService requestor', () => {
  type Requestor = { requestorPartyId: bigint | null; requestorCodeSnapshot: string | null; requestorNameSnapshot: string | null };
  type ResolveRequestor = (
    user: { id: number },
    companyId: number,
    branchUnitId: number,
    requestedPartyId: string | null | undefined,
    existing?: Requestor,
  ) => Promise<Requestor>;

  const selfParty = { id: 5n, partyCodeNo: 'EMP-5', partyName: 'Ana Santos', firstName: null, middleName: null, lastName: null, suffixName: null };
  const otherParty = { id: 9n, partyCodeNo: 'EMP-9', partyName: 'Ben Cruz', firstName: null, middleName: null, lastName: null, suffixName: null };

  function createService({ allowRequestorOverride = false, self = selfParty }: { allowRequestorOverride?: boolean; self?: typeof selfParty | null } = {}) {
    const findParty = jest.fn<(args: unknown) => Promise<typeof otherParty | null>>().mockResolvedValue(otherParty);
    const getSettings = jest
      .fn<(companyId: number, branchUnitId: number) => Promise<{ allowRequestorOverride: boolean }>>()
      .mockResolvedValue({ allowRequestorOverride });
    const service = new PurchaseRequestService(
      { persistence: { party: { findFirst: findParty } } } as never,
      { auditUserNames: async () => new Map([[1, 'Ana User']]) } as never,
      { findActiveEmployeeParty: async () => self } as never,
      { getPurchaseRequestSettings: getSettings } as never,
    );
    const resolveRequestor = (service as unknown as { resolveRequestor: ResolveRequestor }).resolveRequestor.bind(service);
    return { resolveRequestor, findParty, getSettings };
  }

  it('defaults a new request to the signed-in user employee record', async () => {
    const { resolveRequestor } = createService();

    await expect(resolveRequestor({ id: 1 }, 7, 3, undefined)).resolves.toEqual({
      requestorPartyId: 5n,
      requestorCodeSnapshot: 'EMP-5',
      requestorNameSnapshot: 'Ana Santos',
    });
  });

  it('falls back to the user name when the user has no employee record', async () => {
    const { resolveRequestor } = createService({ self: null });

    await expect(resolveRequestor({ id: 1 }, 7, 3, null)).resolves.toEqual({
      requestorPartyId: null,
      requestorCodeSnapshot: null,
      requestorNameSnapshot: 'Ana User',
    });
  });

  it('rejects another employee when Requestor override is not allowed', async () => {
    const { resolveRequestor, findParty } = createService();

    await expect(resolveRequestor({ id: 1 }, 7, 3, '9')).rejects.toThrow(ForbiddenException);
    expect(findParty).not.toHaveBeenCalled();
  });

  it('accepts another active employee when Requestor override is allowed', async () => {
    const { resolveRequestor, findParty, getSettings } = createService({ allowRequestorOverride: true });

    await expect(resolveRequestor({ id: 1 }, 7, 3, '9')).resolves.toEqual({
      requestorPartyId: 9n,
      requestorCodeSnapshot: 'EMP-9',
      requestorNameSnapshot: 'Ben Cruz',
    });
    expect(getSettings).toHaveBeenCalledWith(7, 3);
    expect(findParty).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: 9n, companyId: 7, partyTypes: { has: 'EMPLOYEE' } }) }),
    );
  });

  it('keeps the saved Requestor when an edit leaves it unchanged, even without override', async () => {
    const { resolveRequestor, getSettings } = createService();
    const saved = { requestorPartyId: 9n, requestorCodeSnapshot: 'EMP-9', requestorNameSnapshot: 'Ben Cruz (old name)' };

    await expect(resolveRequestor({ id: 1 }, 7, 3, undefined, saved)).resolves.toEqual(saved);
    await expect(resolveRequestor({ id: 1 }, 7, 3, '9', saved)).resolves.toEqual(saved);
    expect(getSettings).not.toHaveBeenCalled();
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

describe('resolvePurchaseRequestSavedTransNo', () => {
  it('keeps the final PR No. of an already-numbered request', () => {
    expect(resolvePurchaseRequestSavedTransNo({ transNo: 'PR-000012', temporaryId: 'PRTMP-000004' }, 'PRTMP-000004', 'PR-000012')).toBe('PR-000012');
    expect(resolvePurchaseRequestSavedTransNo({ transNo: 'PR-000012', temporaryId: null }, 'PRTMP-000009', 'PR-000012')).toBe('PR-000012');
  });

  it('keeps the temporary number while the request has no final number yet', () => {
    expect(resolvePurchaseRequestSavedTransNo({ transNo: 'PRTMP-000004', temporaryId: 'PRTMP-000004' }, 'PRTMP-000004', 'PRTMP-000004')).toBe('PRTMP-000004');
  });
});

describe('PurchaseRequestService edit lock', () => {
  type AssertEditable = (existing: { id: bigint; status: PurchaseRequestStatus; transNo: string }) => Promise<void>;

  function createService(linkedOrder: { transNo: string } | null = null) {
    const findOrder = jest.fn<(args: unknown) => Promise<{ transNo: string } | null>>().mockResolvedValue(linkedOrder);
    const service = new PurchaseRequestService({ persistence: { purchaseOrder: { findFirst: findOrder } } } as never, {} as never, {} as never, {} as never);
    const assertEditable = (service as unknown as { assertPurchaseRequestEditable: AssertEditable }).assertPurchaseRequestEditable.bind(service);
    return { assertEditable, findOrder };
  }

  it('allows editing a Closed request with no Closed Purchase Order', async () => {
    const { assertEditable, findOrder } = createService();

    await expect(assertEditable({ id: 1n, status: PurchaseRequestStatus.POSTED, transNo: 'PR-000012' })).resolves.toBeUndefined();
    expect(findOrder).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ status: 'POSTED' }) }));
  });

  it('rejects editing a request copied to a Closed Purchase Order', async () => {
    const { assertEditable } = createService({ transNo: 'PO-000003' });

    await expect(assertEditable({ id: 1n, status: PurchaseRequestStatus.POSTED, transNo: 'PR-000012' })).rejects.toThrow(
      'PR-000012 is already copied to Closed Purchase Order PO-000003 and cannot be edited.',
    );
  });

  it('allows editing an unlinked request that is not Closed', async () => {
    const { assertEditable } = createService();

    await expect(assertEditable({ id: 1n, status: PurchaseRequestStatus.FOR_APPROVAL, transNo: 'PRTMP-000004' })).resolves.toBeUndefined();
  });
});
