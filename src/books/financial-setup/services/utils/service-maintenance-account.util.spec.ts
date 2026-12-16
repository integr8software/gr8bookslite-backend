import { BadRequestException } from '@nestjs/common';
import { ChartAccountType, ServiceMaintenanceType } from '#gr8neo/prisma/books';
import { findSelectableServiceAccountOrThrow } from './service-maintenance-account.util';

describe('service-maintenance-account.util', () => {
  function createMockTx(account: unknown) {
    return { chartAccount: { findFirst: jest.fn().mockResolvedValue(account) } };
  }

  describe('findSelectableServiceAccountOrThrow', () => {
    it('throws BadRequestException if the account is not found or not active/posting', async () => {
      await expect(findSelectableServiceAccountOrThrow(1, '55', ServiceMaintenanceType.SALES, createMockTx(null) as never)).rejects.toThrow(
        new BadRequestException('Selected account must be an active posting account.'),
      );
    });

    it('returns an expense account for a purchase service', async () => {
      const account = { id: 55n, accountType: ChartAccountType.EXPENSE };

      await expect(findSelectableServiceAccountOrThrow(1, '55', ServiceMaintenanceType.PURCHASES, createMockTx(account) as never)).resolves.toBe(account);
    });

    it('returns a revenue account for a sales service', async () => {
      const account = { id: 55n, accountType: ChartAccountType.REVENUE };

      await expect(findSelectableServiceAccountOrThrow(1, '55', ServiceMaintenanceType.SALES, createMockTx(account) as never)).resolves.toBe(account);
    });

    it('rejects a non-expense account for a purchase service', async () => {
      const account = { id: 55n, accountType: ChartAccountType.REVENUE };

      await expect(findSelectableServiceAccountOrThrow(1, '55', ServiceMaintenanceType.PURCHASES, createMockTx(account) as never)).rejects.toThrow(
        new BadRequestException('Selected account for purchase of service must be an active posting expense account.'),
      );
    });

    it('rejects a non-revenue account for a sales service', async () => {
      const account = { id: 55n, accountType: ChartAccountType.EXPENSE };

      await expect(findSelectableServiceAccountOrThrow(1, '55', ServiceMaintenanceType.SALES, createMockTx(account) as never)).rejects.toThrow(
        new BadRequestException('Selected account for sale of service must be an active posting revenue account.'),
      );
    });
  });
});
