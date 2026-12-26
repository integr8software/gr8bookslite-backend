import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { AcknowledgementReceiptService } from './acknowledgement-receipt/acknowledgement-receipt.service';
import { CollectionReceiptService } from './collection-receipt/collection-receipt.service';
import { OfficialReceiptService } from './official-receipt/official-receipt.service';
import { ProvisionalReceiptService } from './provisional-receipt/provisional-receipt.service';

type ReceiptService = Pick<OfficialReceiptService, 'getApprovalHistory'> & {
  updateStatus: (user: AuthUser, id: string, dto: { status: string }) => Promise<unknown>;
};
type ServiceClass = new (...dependencies: never[]) => ReceiptService;

const receipts: Array<[string, string, ServiceClass]> = [
  ['OR', 'officialReceipt', OfficialReceiptService],
  ['CR', 'collectionReceipt', CollectionReceiptService],
  ['AR', 'acknowledgementReceipt', AcknowledgementReceiptService],
  ['PVR', 'provisionalReceipt', ProvisionalReceiptService],
];
const createdAt = new Date('2026-12-01T00:00:00.000Z');
const approvalCreatedAt = new Date('2026-12-05T00:00:00.000Z');

function setup(code: string, model: string, Service: ServiceClass, overrides: Record<string, unknown>) {
  const user = { id: 2, companyId: 12, permissions: ['view', 'update', 'uncancel'].map((action) => `${code}:${action}`) } as AuthUser;
  const receipt = {
    id: 8n,
    branchUnitId: 4,
    companyId: 12,
    temporaryId: `${code}TMP-000008`,
    transactionNo: `${code}TMP-000008`,
    receiptNo: '',
    partyCodeSnapshot: 'EMP-8',
    currencyCode: 'PHP',
    exchangeRate: 1,
    grossAmount: 500,
    createdAt,
    submittedAt: null,
    postedAt: null,
    disapprovedAt: null,
    details: [],
    journalEntries: [],
    ...overrides,
  };
  const approval = {
    id: 'approval',
    createdAt: approvalCreatedAt,
    approvers: [{ userId: 5, sequence: 1, status: 'Pending', approvedAt: null, remarks: null }],
  };
  const update = jest.fn().mockImplementation(({ data }: { data: object }) => Promise.resolve({ ...receipt, ...data }));
  const db = {
    $executeRaw: jest.fn().mockResolvedValue(0),
    $transaction: jest.fn(),
    // Approval Management stores the record under "<reference type>-<record id>".
    approvalTransaction: {
      findFirst: jest.fn(({ where }: { where: { referenceNo: string } }) => Promise.resolve(where.referenceNo === `${code}-8` ? approval : null)),
    },
    cashAdvanceSettlementDocument: { findUnique: jest.fn().mockResolvedValue(null) },
    journalEntryHeader: { findFirst: jest.fn().mockResolvedValue(null), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    [model]: { findUniqueOrThrow: jest.fn().mockResolvedValue(receipt), update },
  };
  db.$transaction.mockImplementation((work: (tx: unknown) => unknown) => work(db));
  const core = {
    assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
    auditUserNames: jest.fn().mockResolvedValue(new Map([[5, 'Mara Santos']])),
    createAuditLog: jest.fn().mockResolvedValue({}),
  };
  const copySource = code === 'OR' || code === 'AR' ? [{}] : [];
  const service = new Service(...([{ persistence: db }, core, { validatePersistedPayload: jest.fn() }, ...copySource, {}] as never[]));
  for (const [method, result] of [
    ['findReceiptOrThrow', receipt],
    ['attachJournalEntries', [receipt]],
    ['mapReceiptsWithAuditUsers', [receipt]],
    ['assertUncancelAvailable', undefined],
  ] as const)
    jest.spyOn(service as never, method as never).mockResolvedValue(result as never);
  jest
    .spyOn(service as never, 'resolveSubmissionStatus' as never)
    .mockImplementation(((_companyId: number, status: string) => Promise.resolve(status)) as never);
  const savedData = () => (update.mock.calls as Array<[{ data: Record<string, unknown> }]>)[0][0].data;
  return { db, receipt, savedData, service, update, user };
}

describe.each(receipts)('%s submission', (code, model, Service) => {
  it('records who submitted and when, and no approver', async () => {
    const { savedData, service, user } = setup(code, model, Service, { status: 'DRAFT' });
    await service.updateStatus(user, '8', { status: 'FOR_APPROVAL' });
    expect(savedData()).toEqual(expect.objectContaining({ status: 'FOR_APPROVAL', submittedAt: expect.any(Date), submittedByUserId: 2 }));
    expect(savedData().approvedAt ?? null).toBeNull();
    expect(savedData().approvedByUserId ?? null).toBeNull();
  });

  it.each(['DISAPPROVED', 'CANCELLED'])('clears the submission when a %s receipt returns to Draft', async (status) => {
    const { savedData, service, user } = setup(code, model, Service, { status, submittedAt: createdAt });
    await service.updateStatus(user, '8', { status: 'DRAFT' });
    expect(savedData()).toEqual(expect.objectContaining({ status: 'DRAFT', submittedAt: null, submittedByUserId: null }));
  });

  it('rejects a direct disapproval while an approval record exists', async () => {
    const { service, update, user } = setup(code, model, Service, { status: 'FOR_APPROVAL' });
    await expect(service.updateStatus(user, '8', { status: 'DISAPPROVED' })).rejects.toThrow('through Approval Management');
    expect(update).not.toHaveBeenCalled();
  });

  it.each([
    ['the saved submission date', { status: 'FOR_APPROVAL', submittedAt: new Date('2026-12-04T00:00:00.000Z') }, '2026-12-04T00:00:00.000Z'],
    ['the approval record date for a receipt submitted before the column existed', { status: 'POSTED' }, approvalCreatedAt.toISOString()],
    ['no submission date for a returned draft', { status: 'DRAFT' }, null],
  ])('shows the approvers and %s in the approval history', async (_label, overrides, submittedAt) => {
    const { service, user } = setup(code, model, Service, overrides);
    const { history } = await service.getApprovalHistory(user, '8');
    expect(history.submittedAt).toBe(submittedAt);
    expect(history.approvers).toEqual([expect.objectContaining({ name: 'Mara Santos', sequence: 1 })]);
  });
});

it('records a new submission when a posted Collection Receipt is edited', async () => {
  const { db, receipt, savedData, service } = setup('CR', 'collectionReceipt', CollectionReceiptService, { status: 'POSTED', submittedAt: createdAt });
  const { resubmitEditedPostedReceipt } = service as unknown as {
    resubmitEditedPostedReceipt: (tx: unknown, companyId: number, receipt: unknown, userId: number) => Promise<unknown>;
  };
  await resubmitEditedPostedReceipt.call(service, db, 12, receipt, 2);
  expect(savedData()).toEqual(expect.objectContaining({ status: 'FOR_APPROVAL', postedAt: null, submittedAt: expect.any(Date), submittedByUserId: 2 }));
});
