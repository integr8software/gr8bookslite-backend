import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ApproveBillingReturnRequestDto, ListBillingReturnRequestsQueryDto, RejectBillingReturnRequestDto } from './review-billing-return-request.dto';

describe('refund request review DTO validation', () => {
  const errorsOf = async (cls: new () => object, body: object) => (await validate(plainToInstance(cls, body))).map((e) => e.property);

  it('reject requires 1..255 char reviewNotes', async () => {
    expect(await errorsOf(RejectBillingReturnRequestDto, { reviewNotes: 'no' })).toEqual([]);
    expect(await errorsOf(RejectBillingReturnRequestDto, {})).toEqual(['reviewNotes']);
    expect(await errorsOf(RejectBillingReturnRequestDto, { reviewNotes: '' })).toEqual(['reviewNotes']);
    expect(await errorsOf(RejectBillingReturnRequestDto, { reviewNotes: 'x'.repeat(256) })).toEqual(['reviewNotes']);
  });

  it('approve requires a positive integer amount and optional notes', async () => {
    expect(await errorsOf(ApproveBillingReturnRequestDto, { amountInCents: 1 })).toEqual([]);
    expect(await errorsOf(ApproveBillingReturnRequestDto, { amountInCents: 0 })).toEqual(['amountInCents']);
    expect(await errorsOf(ApproveBillingReturnRequestDto, { amountInCents: 1.5 })).toEqual(['amountInCents']);
    expect(await errorsOf(ApproveBillingReturnRequestDto, { amountInCents: 1, reviewNotes: 'x'.repeat(256) })).toEqual(['reviewNotes']);
  });

  it('list status must be a return request status', async () => {
    expect(await errorsOf(ListBillingReturnRequestsQueryDto, {})).toEqual([]);
    expect(await errorsOf(ListBillingReturnRequestsQueryDto, { status: 'APPROVED' })).toEqual([]);
    expect(await errorsOf(ListBillingReturnRequestsQueryDto, { status: 'NOPE' })).toEqual(['status']);
  });
});
