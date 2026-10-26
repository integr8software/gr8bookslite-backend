import { EmployeePartyLookupService } from './employee-party-lookup.service';

describe('Books employee-party lookup boundary', () => {
  it('queries only the authenticated company/user association and preserves optional absence', async () => {
    const findFirst = jest.fn().mockResolvedValue(null);
    const service = new EmployeePartyLookupService({ persistence: { party: { findFirst } } } as never);
    await expect(service.findActiveEmployeeParty(11, 7)).resolves.toBeNull();
    expect(findFirst).toHaveBeenCalledWith({
      where: { companyId: 11, userId: 7, status: 'ACTIVE', deletedAt: null, pendingUserVerification: false },
      select: { id: true, partyCodeNo: true, partyName: true, firstName: true, middleName: true, lastName: true, suffixName: true },
    });
  });
});
