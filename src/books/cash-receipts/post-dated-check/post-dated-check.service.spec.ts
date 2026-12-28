import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import type { CoreLookupService } from '../../../core/access/core-lookup.service';
import type { RealtimeService } from '../../../core/realtime/realtime.service';
import type { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { resolveSubmissionApproval } from '../../system-administration/approval-management/utils/approval-rule-match.util';
import * as numberingHelper from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import type { CreatePostDatedCheckDto } from './dto/post-dated-check.dto';
import { PostDatedCheckService } from './post-dated-check.service';
import { assertPostDatedCheckReady, buildActiveCheckKey } from './utils/post-dated-check-custody';

jest.mock('../../system-administration/approval-management/utils/approval-rule-match.util', () => ({ resolveSubmissionApproval: jest.fn() }));
jest.mock('../../system-administration/transaction-number-sequences/transaction-number-sequence.helper', () => ({
  findTransactionNumberForCompanyBranch: jest.fn(),
  generateTemporaryTransactionNumberForCompanyBranch: jest.fn(),
  lockNumberSequence: jest.fn(),
  resolveTransactionNumberForCompanyBranch: jest.fn(),
  resolveTransactionNumberSequenceForCompanyBranch: jest.fn(),
  resolveUnissuedTransactionNumber: jest.fn(),
  suggestTemporaryTransactionNumberForCompanyBranch: jest.fn(),
}));

const resolveApproval = resolveSubmissionApproval as jest.Mock;
const numbering = numberingHelper as unknown as Record<string, jest.Mock>;
const temporaryNumber = 'PDCWTMP-000001';
const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const customer = { id: 5n, partyCodeNo: 'C-5', classification: 'NON_INDIVIDUAL', partyName: 'Acme', tradeName: null };

function makeUser(overrides: Partial<AuthUser> = {}) {
  return {
    id: 9,
    companyId: 1,
    role: 'USER',
    membershipRole: 'MEMBER',
    membershipStatus: 'ACTIVE',
    accessScope: 'BRANCH',
    permissions: ['PDCW:view', 'PDCW:create', 'PDCW:update', 'PDCW:cancel'],
    userModules: { items: [], byBranch: [{ branchUnitId: 10 }] },
    ...overrides,
  } as unknown as AuthUser;
}

function detailRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 101n,
    registryId: 7n,
    companyId: 1,
    branchUnitId: 10,
    lineNumber: 1,
    pdcDate: day('2027-01-15'),
    pdcBank: 'BDO',
    pdcNo: '000123',
    referenceNo: 'SI-1',
    amount: new Prisma.Decimal('100.10'),
    sourceDetailId: null,
    activeSourceDetailId: null,
    activeCheckKey: 'key',
    ...overrides,
  };
}

function registryRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 7n,
    companyId: 1,
    branchUnitId: 10,
    registryNo: 'PDCW000001',
    temporaryId: null,
    createdByUserId: 9,
    updatedByUserId: null,
    registryDate: day('2026-12-23'),
    type: 'LODGMENT',
    partyId: 5n,
    partyCodeSnapshot: 'C-5',
    partyNameSnapshot: 'Acme',
    remarks: null,
    totalAmount: new Prisma.Decimal('100.10'),
    status: 'DRAFT',
    submittedAt: null,
    postedAt: null,
    disapprovedAt: null,
    createdAt: day('2026-12-23'),
    updatedAt: day('2026-12-23'),
    details: [detailRow()],
    ...overrides,
  };
}

function lodgment(overrides: Partial<CreatePostDatedCheckDto> = {}): CreatePostDatedCheckDto {
  return {
    branchUnitId: 10,
    registryDate: '2026-12-23',
    partyId: '5',
    type: 'Lodgment',
    details: [
      { pdcDate: '2027-01-15', pdcBank: 'BDO', pdcNo: ' 000123 ', referenceNo: 'manual ref', amount: 0.1 },
      { pdcDate: '2027-02-15', pdcBank: 'BDO', pdcNo: '000124', amount: 0.2 },
    ],
    ...overrides,
  };
}

function setup() {
  const registry = {
    findMany: jest.fn().mockResolvedValue([]),
    findFirst: jest.fn().mockResolvedValue(registryRow()),
    findUniqueOrThrow: jest.fn().mockResolvedValue(registryRow()),
    findFirstOrThrow: jest.fn().mockResolvedValue(registryRow()),
    create: jest.fn().mockResolvedValue(registryRow()),
    update: jest.fn().mockResolvedValue(registryRow()),
    updateMany: jest.fn().mockResolvedValue({ count: 1 }),
  };
  const detail = {
    findMany: jest.fn().mockResolvedValue([]),
    findFirst: jest.fn().mockResolvedValue(null),
    updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
  };
  const party = { findFirst: jest.fn().mockResolvedValue(customer), findMany: jest.fn().mockResolvedValue([customer]) };
  const db = { postDatedCheckRegistry: registry, postDatedCheckDetail: detail, party, $transaction: jest.fn() };
  db.$transaction.mockImplementation((work: (tx: unknown) => unknown) => work(db));
  const core = {
    assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
    findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 10 }),
    numberingReferences: jest.fn(),
    createAuditLog: jest.fn().mockResolvedValue(undefined),
    auditUserNames: jest.fn().mockResolvedValue(new Map([[9, 'Ana']])),
  };
  const realtime = { signalApprovalSubmitted: jest.fn() };
  const service = new PostDatedCheckService(
    { persistence: db } as unknown as BooksPrismaService,
    core as unknown as CoreLookupService,
    realtime as unknown as RealtimeService,
  );
  return { service, registry, detail, party, core, realtime };
}

type CreateArgs = { data: { totalAmount: Prisma.Decimal; partyNameSnapshot: string; details: { create: Array<Record<string, unknown>> } } };
const createArgs = (mock: jest.Mock) => (mock.mock.calls as Array<[CreateArgs]>)[0][0].data;

describe('PostDatedCheckService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resolveApproval.mockResolvedValue({ path: [], isSequential: false });
    numbering.findTransactionNumberForCompanyBranch.mockResolvedValue({ inputMode: 'AUTO' });
    numbering.resolveTransactionNumberSequenceForCompanyBranch.mockResolvedValue({ inputMode: 'AUTO' });
    numbering.generateTemporaryTransactionNumberForCompanyBranch.mockResolvedValue(temporaryNumber);
    numbering.suggestTemporaryTransactionNumberForCompanyBranch.mockResolvedValue(temporaryNumber);
    numbering.resolveTransactionNumberForCompanyBranch.mockResolvedValue('PDCW000001');
  });

  it('gives an automatic draft its temporary number and ignores a typed one', async () => {
    const { service, registry } = setup();
    await service.create(makeUser(), lodgment({ registryNo: 'TYPED-1' }));
    expect(createArgs(registry.create)).toMatchObject({ registryNo: temporaryNumber, temporaryId: temporaryNumber });
    expect(numbering.resolveTransactionNumberForCompanyBranch).not.toHaveBeenCalled();
  });

  it('keeps the typed number of a manual draft next to its temporary number', async () => {
    const { service, registry } = setup();
    numbering.findTransactionNumberForCompanyBranch.mockResolvedValue({ inputMode: 'MANUAL' });
    numbering.resolveTransactionNumberForCompanyBranch.mockResolvedValue('TYPED-1');
    await service.create(makeUser(), lodgment({ registryNo: 'TYPED-1' }));
    expect(createArgs(registry.create)).toMatchObject({ registryNo: 'TYPED-1', temporaryId: temporaryNumber });
    expect(numbering.resolveTransactionNumberForCompanyBranch).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ requestedTransactionNumber: 'TYPED-1' }),
      undefined,
    );
  });

  it('changes a draft number through the shared rule and checks other registries only', async () => {
    const { service, registry } = setup();
    numbering.resolveUnissuedTransactionNumber.mockResolvedValue('TYPED-2');
    await service.update(makeUser(), '7', lodgment({ registryNo: 'TYPED-2' }));
    expect(registry.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ registryNo: 'TYPED-2' }) as unknown }));
    const [[, options]] = numbering.resolveUnissuedTransactionNumber.mock.calls as Array<
      [unknown, { temporaryTransactionNumber: string; isIssued: (number: string, context: object) => Promise<boolean> }]
    >;
    expect(options.temporaryTransactionNumber).toBe('PDCW000001');
    registry.findFirst.mockResolvedValue(null);
    expect(await options.isIssued('TYPED-2', { companyId: 1, branchUnitId: 10, scope: 'branch' })).toBe(false);
    expect(registry.findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ branchUnitId: 10, id: { not: 7n } }) as unknown }),
    );
  });

  it('replaces the temporary number only when the registry posts', async () => {
    const { service, registry } = setup();
    registry.findFirstOrThrow.mockResolvedValue(registryRow({ registryNo: temporaryNumber, temporaryId: temporaryNumber }));
    await service.submit(makeUser(), '7');
    expect(registry.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ registryNo: 'PDCW000001', status: 'POSTED' }) as unknown }),
    );
    numbering.resolveTransactionNumberForCompanyBranch.mockClear();
    resolveApproval.mockResolvedValue({ path: [{ userId: 2, sequence: 1 }], isSequential: false });
    await service.submit(makeUser(), '7');
    expect(numbering.resolveTransactionNumberForCompanyBranch).not.toHaveBeenCalled();
  });

  it('keeps a typed number and the number of a draft saved before temporary numbers', async () => {
    const { service, registry } = setup();
    for (const temporaryId of [temporaryNumber, null]) {
      registry.findFirstOrThrow.mockResolvedValue(registryRow({ registryNo: 'PDCW000042', temporaryId }));
      await service.submit(makeUser(), '7');
      expect(registry.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ registryNo: 'PDCW000042' }) as unknown }));
    }
    expect(numbering.resolveTransactionNumberForCompanyBranch).not.toHaveBeenCalled();
  });

  it('previews a temporary number, or nothing when numbering is manual', async () => {
    const { service } = setup();
    expect(await service.transactionNumber(makeUser(), 10)).toEqual({ inputMode: 'AUTO', transactionNumber: temporaryNumber });
    numbering.resolveTransactionNumberSequenceForCompanyBranch.mockResolvedValue({ inputMode: 'MANUAL' });
    expect(await service.transactionNumber(makeUser(), 10)).toEqual({ inputMode: 'MANUAL', transactionNumber: '' });
  });

  it('returns audit user names', async () => {
    const { service, registry } = setup();
    registry.findMany.mockResolvedValue([registryRow(), registryRow({ createdByUserId: null, updatedByUserId: 9 })]);
    const { registries } = await service.list(makeUser(), 10);
    expect(registries.map(({ createdBy, updatedBy }) => [createdBy, updatedBy])).toEqual([
      ['Ana', null],
      ['System Generated', 'Ana'],
    ]);
  });

  it('saves several checks with a server total, customer snapshot and unchanged check numbers', async () => {
    const { service, registry } = setup();
    await service.create(makeUser(), lodgment());
    const data = createArgs(registry.create);
    expect(data.totalAmount.toFixed(2)).toBe('0.30');
    expect(data.partyNameSnapshot).toBe('Acme');
    expect(data.details.create).toEqual([
      expect.objectContaining({ lineNumber: 1, pdcNo: '000123', referenceNo: 'manual ref', activeCheckKey: buildActiveCheckKey(5n, 'BDO', '000123') }),
      expect.objectContaining({ lineNumber: 2, pdcNo: '000124', referenceNo: null }),
    ]);
  });

  it('rejects a repeated check number in one lodgment even for another bank', async () => {
    const { service, registry } = setup();
    const details = [
      { pdcDate: '2027-01-15', pdcBank: 'BDO', pdcNo: 'a1', amount: 1 },
      { pdcDate: '2027-01-15', pdcBank: 'BPI', pdcNo: 'A1', amount: 1 },
    ];
    await expect(service.create(makeUser(), lodgment({ details }))).rejects.toThrow(BadRequestException);
    expect(registry.create).not.toHaveBeenCalled();
  });

  it.each([
    ['an impossible date', { pdcDate: '2027-02-30', amount: 1 }],
    ['a zero amount', { pdcDate: '2027-02-28', amount: 0 }],
    ['three decimals', { pdcDate: '2027-02-28', amount: 1.001 }],
  ])('rejects %s', async (_label, line) => {
    const { service } = setup();
    await expect(service.create(makeUser(), lodgment({ details: [{ pdcBank: 'BDO', pdcNo: '1', ...line }] }))).rejects.toThrow(BadRequestException);
  });

  it('rejects a check that is active in another registry', async () => {
    const { service, detail } = setup();
    detail.findFirst.mockResolvedValue({ pdcNo: '000123' });
    await expect(service.create(makeUser(), lodgment())).rejects.toThrow(ConflictException);
  });

  it('releases a subset of checks using stored details, not client copies', async () => {
    const { service, registry, detail } = setup();
    detail.findMany.mockResolvedValue([detailRow()]);
    await service.create(makeUser(), lodgment({ type: 'Release', details: [{ sourceDetailId: '101', pdcNo: 'forged', amount: 999 }] }));
    const data = createArgs(registry.create);
    expect(data.details.create).toEqual([expect.objectContaining({ pdcNo: '000123', referenceNo: 'SI-1', sourceDetailId: 101n, activeSourceDetailId: 101n })]);
    expect(data.totalAmount.toFixed(2)).toBe('100.10');
    expect(detail.findMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: { in: [101n] },
        registry: { companyId: 1, branchUnitId: 10, partyId: 5n, type: 'LODGMENT', status: 'POSTED' },
      }) as unknown,
    });
  });

  it('rejects a release of an unavailable check', async () => {
    const { service } = setup();
    await expect(service.create(makeUser(), lodgment({ type: 'Release', details: [{ sourceDetailId: '101' }] }))).rejects.toThrow(ConflictException);
  });

  it('reports the losing side of simultaneous releases as a conflict', async () => {
    const { service, registry, detail, core } = setup();
    detail.findMany.mockResolvedValue([detailRow()]);
    registry.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('unique', { code: 'P2002', clientVersion: 'test', meta: { target: ['active_source_detail_id'] } }),
    );
    await expect(service.create(makeUser(), lodgment({ type: 'Release', details: [{ sourceDetailId: '101' }] }))).rejects.toThrow(
      'A selected check is already reserved by another release.',
    );
    expect(core.createAuditLog).not.toHaveBeenCalled();
  });

  it('requires an active customer', async () => {
    const { service, party } = setup();
    party.findFirst.mockResolvedValue(null);
    await expect(service.create(makeUser(), lodgment())).rejects.toThrow('Select an active customer.');
    expect(party.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ companyId: 1, status: 'ACTIVE', partyTypes: { has: 'CUSTOMER' } }) as unknown }),
    );
  });

  it('releases checks of a customer who is no longer active, and lists that customer for releases only', async () => {
    const { service, registry, detail, party } = setup();
    detail.findMany.mockResolvedValue([detailRow()]);
    await service.create(makeUser(), lodgment({ type: 'Release', details: [{ sourceDetailId: '101' }] }));
    registry.findUniqueOrThrow.mockResolvedValue(registryRow({ type: 'RELEASE' }));
    await service.submit(makeUser(), '7');
    expect((party.findFirst.mock.calls as Array<[{ where: unknown }]>).map(([args]) => args.where)).toEqual([
      { companyId: 1, id: 5n },
      { companyId: 1, id: 5n },
    ]);

    await service.parties(makeUser(), 10, 'Release');
    await service.parties(makeUser(), 10, 'Lodgment');
    const active = expect.objectContaining({ companyId: 1, status: 'ACTIVE' }) as unknown;
    const holdsChecks = {
      companyId: 1,
      postDatedCheckRegistries: {
        some: { companyId: 1, branchUnitId: 10, type: 'LODGMENT', status: 'POSTED', details: { some: { activeCheckKey: { not: null } } } },
      },
    };
    expect((party.findMany.mock.calls as Array<[{ where: unknown }]>).map(([args]) => args.where)).toEqual([{ OR: [active, holdsChecks] }, active]);
  });

  it('blocks other branches, missing permissions and other companies', async () => {
    const { service, registry } = setup();
    const otherBranch = makeUser({ userModules: { items: [], byBranch: [] } });
    await expect(service.list(otherBranch, 10)).rejects.toThrow(ForbiddenException);
    await expect(service.one(otherBranch, '7')).rejects.toThrow(ForbiddenException);
    await expect(service.submit(otherBranch, '7')).rejects.toThrow(ForbiddenException);
    await expect(service.create(makeUser({ permissions: ['PDCW:view'] }), lodgment())).rejects.toThrow(ForbiddenException);
    registry.findFirst.mockResolvedValue(null);
    await expect(service.one(makeUser(), '7')).rejects.toThrow(NotFoundException);
    expect(registry.findFirst).toHaveBeenLastCalledWith(expect.objectContaining({ where: { id: 7n, companyId: 1 } }));
  });

  it('returns wire labels and permissions in the list', async () => {
    const { service, registry } = setup();
    registry.findMany.mockResolvedValue([registryRow({ status: 'FOR_APPROVAL' })]);
    const result = await service.list(makeUser(), 10);
    expect(result.registries[0]).toMatchObject({ id: '7', type: 'Lodgment', status: 'For Approval', registryDate: '2026-12-23', totalAmount: 100.1 });
    expect(result.permissions).toMatchObject({ canView: true, canCreate: true, canUpdate: true, canCancel: true });
  });

  it('monitors checks of posted lodgments only and counts only posted releases', async () => {
    const { service, registry, detail } = setup();
    const lodged = registryRow({ status: 'POSTED', updatedByUserId: 9 });
    detail.findMany.mockResolvedValue([
      { ...detailRow(), registry: lodged, releases: [{ registry: { id: 8n, registryNo: 'PDCW000002' } }] },
      { ...detailRow({ id: 102n, pdcNo: '000124', referenceNo: null }), registry: lodged, releases: [] },
    ]);
    const result = await service.monitoring(makeUser(), 10);
    expect(result.checks[0]).toEqual({
      id: '101',
      pdcDate: '2027-01-15',
      pdcBank: 'BDO',
      pdcNo: '000123',
      referenceNo: 'SI-1',
      amount: 100.1,
      partyCode: 'C-5',
      partyName: 'Acme',
      lodgmentId: '7',
      lodgmentNo: 'PDCW000001',
      releaseId: '8',
      releaseNo: 'PDCW000002',
      createdBy: 'Ana',
      createdAt: '2026-12-23T00:00:00.000Z',
      updatedBy: 'Ana',
      updatedAt: '2026-12-23T00:00:00.000Z',
    });
    expect(result.checks[1]).toMatchObject({ id: '102', referenceNo: '', releaseId: null, releaseNo: null });
    expect(result.permissions).toMatchObject({ canView: true, canCreate: true });
    const [query] = (detail.findMany.mock.calls as Array<[{ where: unknown; include: { releases: { where: unknown } } }]>)[0];
    expect(query.where).toEqual({
      companyId: 1,
      branchUnitId: 10,
      registry: { companyId: 1, branchUnitId: 10, type: 'LODGMENT', status: 'POSTED' },
    });
    expect(query.include.releases.where).toEqual({ registry: { type: 'RELEASE', status: 'POSTED' } });
    expect(registry.findMany).not.toHaveBeenCalled();
    await expect(service.monitoring(makeUser(), 11)).rejects.toThrow(ForbiddenException);
    await expect(service.monitoring(makeUser({ permissions: [] }), 10)).rejects.toThrow(ForbiddenException);
  });

  it('returns branch permissions without loading registries', async () => {
    const { service, registry } = setup();
    const permissions = await service.branchPermissions(makeUser({ permissions: ['PDCW:view', 'PDCW:create'] }), 10);
    expect(permissions).toMatchObject({ canView: true, canCreate: true, canUpdate: false, canCancel: false });
    expect(registry.findMany).not.toHaveBeenCalled();
    await expect(service.branchPermissions(makeUser(), 11)).rejects.toThrow(ForbiddenException);
    await expect(service.branchPermissions(makeUser({ permissions: [] }), 10)).rejects.toThrow(ForbiddenException);
  });

  it('accepts a total up to the limit with exact cents and rejects one cent more', async () => {
    const { service, registry } = setup();
    const checks = (...amounts: number[]) =>
      lodgment({ details: amounts.map((amount, index) => ({ pdcDate: '2027-01-15', pdcBank: 'BDO', pdcNo: `${index}`, amount })) });
    await service.create(makeUser(), checks(34_999_999_999_999.99, 0.01));
    expect(createArgs(registry.create).totalAmount.toFixed(2)).toBe('35000000000000.00');
    await expect(service.create(makeUser(), checks(35_000_000_000_000, 0.01))).rejects.toThrow('Registry total exceeds the supported amount.');

    registry.findFirst.mockResolvedValue(registryRow({ totalAmount: new Prisma.Decimal('34999999999999.99') }));
    const { totalAmount } = await service.one(makeUser(), '7');
    expect((JSON.parse(JSON.stringify({ totalAmount })) as { totalAmount: number }).totalAmount.toFixed(2)).toBe('34999999999999.99');
    expect(Math.round(totalAmount * 100)).toBe(3_499_999_999_999_999);
  });

  it('records audit entries under the catalog module name', async () => {
    const { service, core } = setup();
    await service.create(makeUser(), lodgment());
    expect(core.createAuditLog).toHaveBeenCalledWith({
      data: expect.objectContaining({
        entityType: 'Post Dated Check',
        metadata: expect.objectContaining({ module: 'Post Dated Check' }) as unknown,
      }) as unknown,
    });
  });

  it('stores attachments, keeps saved ones when they are not sent, and leaves files out of the list', async () => {
    const attachments = [{ id: 'a', name: 'check.png', dataUrl: 'data:image/png;base64,AA==' }];
    const { service, registry } = setup();
    registry.create.mockResolvedValue(registryRow({ attachments }));
    await expect(service.create(makeUser(), lodgment({ attachments }))).resolves.toMatchObject({ attachments });
    expect(createArgs(registry.create)).toMatchObject({ attachments });

    await service.update(makeUser(), '7', lodgment());
    expect((registry.update.mock.calls as Array<[{ data: { attachments?: unknown } }]>)[0][0].data.attachments).toBeUndefined();

    await service.list(makeUser(), 10);
    expect(registry.findMany).toHaveBeenCalledWith(expect.objectContaining({ omit: { attachments: true } }));
  });

  it('reads files only when a record is opened', async () => {
    const { service, registry, detail } = setup();
    const omitted = expect.objectContaining({ omit: { attachments: true } }) as unknown;
    const attachments = [{ id: 'a', name: 'check.png' }];
    registry.findFirst.mockResolvedValue(registryRow({ attachments }));
    await expect(service.one(makeUser(), '7')).resolves.toMatchObject({ attachments });
    expect(registry.findFirst).toHaveBeenLastCalledWith(expect.objectContaining({ omit: { attachments: false } }));

    await service.monitoring(makeUser(), 10);
    expect(detail.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ include: expect.objectContaining({ registry: { omit: { attachments: true } } }) as unknown }),
    );

    await assertPostDatedCheckReady({ postDatedCheckRegistry: registry } as unknown as Prisma.TransactionClient, 1, 7n, 'DRAFT');
    expect(registry.findFirst).toHaveBeenLastCalledWith(omitted);
    expect(registry.findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({
        include: { details: { include: { sourceDetail: { include: { registry: { omit: { attachments: true } } } } } } },
      }),
    );
  });

  it('replaces draft lines and keeps the branch fixed', async () => {
    const { service, registry, detail } = setup();
    await service.update(makeUser(), '7', lodgment());
    expect(detail.deleteMany).toHaveBeenCalledWith({ where: { registryId: 7n, companyId: 1 } });
    expect(registry.update).toHaveBeenCalledTimes(1);
    await expect(service.update(makeUser(), '7', lodgment({ branchUnitId: 11 }))).rejects.toThrow(BadRequestException);
  });

  it('posts a release directly without a rule and ends custody of its source check', async () => {
    const { service, registry, detail } = setup();
    const source = { ...detailRow(), registry: registryRow({ id: 3n, status: 'POSTED' }) };
    const release = registryRow({
      type: 'RELEASE',
      details: [detailRow({ id: 201n, sourceDetailId: 101n, activeSourceDetailId: 101n, sourceDetail: source })],
    });
    registry.findFirst.mockResolvedValue(release);
    registry.update.mockResolvedValue({ ...release, status: 'POSTED' });
    detail.findMany.mockResolvedValue([{ activeSourceDetailId: 101n }]);
    expect((await service.submit(makeUser(), '7')).status).toBe('Posted');
    expect(detail.updateMany).toHaveBeenCalledWith({ where: { id: { in: [101n] }, companyId: 1 }, data: { activeCheckKey: null } });
  });

  it('waits for Approval Management when a rule matches', async () => {
    const { service, registry } = setup();
    resolveApproval.mockResolvedValue({ path: [{ userId: 2, sequence: 1 }], isSequential: false });
    registry.update.mockResolvedValue(registryRow({ status: 'FOR_APPROVAL' }));
    expect((await service.submit(makeUser(), '7')).status).toBe('For Approval');
    expect(registry.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.not.objectContaining({ postedAt: expect.anything() as unknown }) as unknown }),
    );
  });

  it('needs a typed number before approval when numbering changed to manual', async () => {
    const { service, registry } = setup();
    resolveApproval.mockResolvedValue({ path: [{ userId: 2, sequence: 1 }], isSequential: false });
    registry.findUniqueOrThrow.mockResolvedValue(registryRow({ registryNo: temporaryNumber, temporaryId: temporaryNumber }));
    await service.submit(makeUser(), '7');
    expect(registry.update).toHaveBeenCalledTimes(1);
    numbering.findTransactionNumberForCompanyBranch.mockResolvedValue({ inputMode: 'MANUAL' });
    await expect(service.submit(makeUser(), '7')).rejects.toThrow('Transaction number is required for manual PDCW numbering.');
    expect(registry.update).toHaveBeenCalledTimes(1);
    registry.findUniqueOrThrow.mockResolvedValue(registryRow({ registryNo: 'TYPED-1', temporaryId: temporaryNumber }));
    await service.submit(makeUser(), '7');
    expect(registry.update).toHaveBeenCalledTimes(2);
  });

  it('notifies approvers after a submission is saved, not when it fails', async () => {
    const { service, registry, realtime } = setup();
    resolveApproval.mockResolvedValue({ path: [{ userId: 2, sequence: 1 }], isSequential: false });
    registry.update.mockResolvedValue(registryRow({ status: 'FOR_APPROVAL' }));
    registry.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.submit(makeUser(), '7')).rejects.toThrow(ConflictException);
    expect(realtime.signalApprovalSubmitted).not.toHaveBeenCalled();
    await service.submit(makeUser(), '7');
    expect(realtime.signalApprovalSubmitted).toHaveBeenCalledTimes(1);
    expect(realtime.signalApprovalSubmitted).toHaveBeenCalledWith(1, 'PDCW', 'FOR_APPROVAL');
  });

  it('rejects a submission that loses the draft to a concurrent change', async () => {
    const { service, registry } = setup();
    registry.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.submit(makeUser(), '7')).rejects.toThrow(ConflictException);
    expect(registry.update).not.toHaveBeenCalled();
  });

  it('frees reservations when a draft is cancelled and refuses to cancel a posted registry', async () => {
    const { service, registry, detail } = setup();
    registry.update.mockResolvedValue(registryRow({ status: 'CANCELLED' }));
    await service.cancel(makeUser(), '7');
    expect(detail.updateMany).toHaveBeenCalledWith({ where: { registryId: 7n, companyId: 1 }, data: { activeCheckKey: null, activeSourceDetailId: null } });
    registry.findFirst.mockResolvedValue(registryRow({ status: 'POSTED' }));
    await expect(service.cancel(makeUser(), '7')).rejects.toThrow(BadRequestException);
  });
});
