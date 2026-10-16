import type {
  Prisma,
  AccountsPayableVoucherStatus,
  CashVoucherStatus,
  DisbursementVoucherStatus,
  OfficialReceiptStatus,
  AcknowledgementReceiptStatus,
} from '#gr8neo/prisma/books';

type HeaderFilter<Status> = { deletedAt: null; status: { in: Status[] }; id?: { not: bigint }; referenceModule?: string };
type ReferenceGroupArgs<Key extends string, Parent extends string, Status, Sum extends string> = {
  by: [Key];
  where: { companyId: number } & Record<Key, { in: string[] }> & Record<Parent, HeaderFilter<Status>>;
  _sum: Record<Sum, true>;
};
type GroupResult<Key extends string, Sum extends string> = Array<Record<Key, string | null> & { _sum: Record<Sum, Prisma.Decimal | null> }>;

/** Only scalar filters and Books-local records used by allocation validation.
 * The guarded legacy path and new Books transactions both implement this contract.
 */
export interface JournalVoucherAllocationClient {
  $executeRaw(query: TemplateStringsArray, ...values: any[]): Prisma.PrismaPromise<number>;
  journalEntryHeader: {
    findMany(args: {
      where: { branchUnitId: number; companyId: number; referenceNo: { in: string[] }; referenceType: string };
      include: { details: true };
    }): PromiseLike<Array<Prisma.JournalEntryHeaderGetPayload<{ include: { details: true } }>>>;
  };
  officialReceiptDetails: {
    groupBy(
      args: ReferenceGroupArgs<'referenceNo', 'officialReceipt', OfficialReceiptStatus, 'totalReceived'>,
    ): PromiseLike<GroupResult<'referenceNo', 'totalReceived'>>;
  };
  acknowledgementReceiptDetails: {
    groupBy(
      args: ReferenceGroupArgs<'referenceNo', 'acknowledgementReceipt', AcknowledgementReceiptStatus, 'totalReceived'>,
    ): PromiseLike<GroupResult<'referenceNo', 'totalReceived'>>;
  };
  accountsPayableVoucherDetails: {
    groupBy(
      args: Omit<ReferenceGroupArgs<'referenceNo', 'voucher', AccountsPayableVoucherStatus, 'totalAmountDue'>, 'where'> & {
        where: {
          companyId: number;
          referenceNo: { in: string[] };
          voucher: Omit<HeaderFilter<AccountsPayableVoucherStatus>, 'id'> & { apvId?: { not: bigint } };
        };
      },
    ): PromiseLike<GroupResult<'referenceNo', 'totalAmountDue'>>;
  };
  cashVoucherDetail: {
    groupBy(
      args: ReferenceGroupArgs<'referenceId', 'voucher', CashVoucherStatus, 'netPayableAmount'>,
    ): PromiseLike<GroupResult<'referenceId', 'netPayableAmount'>>;
  };
  disbursementVoucherDetail: {
    groupBy(
      args: ReferenceGroupArgs<'referenceId', 'voucher', DisbursementVoucherStatus, 'netPayableAmount'>,
    ): PromiseLike<GroupResult<'referenceId', 'netPayableAmount'>>;
  };
}
