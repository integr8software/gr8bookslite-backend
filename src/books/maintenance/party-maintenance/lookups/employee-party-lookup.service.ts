import { Injectable } from '@nestjs/common';
import { PartyStatus } from '#gr8neo/prisma/books';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';

@Injectable()
export class EmployeePartyLookupService {
  constructor(private readonly prisma: BooksPrismaService) {}

  /** Internal Core caller supplies its authenticated user and selected company IDs. */
  async findActiveEmployeeParty(companyId: number, userId: number) {
    return this.prisma.persistence.party.findFirst({
      where: { companyId, userId, status: PartyStatus.ACTIVE, deletedAt: null, pendingUserVerification: false },
      select: { id: true, partyCodeNo: true, partyName: true, firstName: true, middleName: true, lastName: true, suffixName: true },
    });
  }
}
