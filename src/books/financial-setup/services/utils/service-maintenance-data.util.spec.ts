import { BadRequestException } from '@nestjs/common';
import { ChartAccountStatus, ServiceAccountSetupMode, ServiceMaintenanceType } from '#gr8neo/prisma/books';
import {
  buildServiceMaintenanceListWhere,
  buildServiceMaintenanceOrderBy,
  resolveServiceRevenueAccountTitle,
  toCreateServiceMaintenanceData,
  toUpdateServiceMaintenanceData,
  validateServiceMaintenanceInput,
} from './service-maintenance-data.util';

describe('service-maintenance-data.util', () => {
  describe('buildServiceMaintenanceListWhere', () => {
    it('builds default where clause with companyId and deletedAt null', () => {
      const where = buildServiceMaintenanceListWhere(5, {});
      expect(where).toEqual({
        companyId: 5,
        deletedAt: null,
      });
    });

    it('builds where clause with status, accountSetupMode, and serviceType', () => {
      const where = buildServiceMaintenanceListWhere(5, {
        status: ChartAccountStatus.ACTIVE,
        accountSetupMode: ServiceAccountSetupMode.AUTO,
        serviceType: ServiceMaintenanceType.SALES,
      });
      expect(where).toEqual({
        companyId: 5,
        deletedAt: null,
        status: ChartAccountStatus.ACTIVE,
        accountSetupMode: ServiceAccountSetupMode.AUTO,
        serviceType: ServiceMaintenanceType.SALES,
      });
    });

    it('builds where clause with search term across service name, description, and revenueCoa', () => {
      const where = buildServiceMaintenanceListWhere(5, {
        search: '  consulting  ',
      });
      expect(where).toEqual({
        companyId: 5,
        deletedAt: null,
        OR: [
          { serviceName: { contains: 'consulting', mode: 'insensitive' } },
          { description: { contains: 'consulting', mode: 'insensitive' } },
          { revenueCoa: { accountCode: { contains: 'consulting', mode: 'insensitive' } } },
          { revenueCoa: { accountTitle: { contains: 'consulting', mode: 'insensitive' } } },
          { expenseCoa: { accountCode: { contains: 'consulting', mode: 'insensitive' } } },
          { expenseCoa: { accountTitle: { contains: 'consulting', mode: 'insensitive' } } },
        ],
      });
    });
  });

  describe('buildServiceMaintenanceOrderBy', () => {
    it('defaults to sorting by serviceName asc and id asc', () => {
      const orderBy = buildServiceMaintenanceOrderBy({});
      expect(orderBy).toEqual([{ serviceName: 'asc' }, { id: 'asc' }]);
    });

    it('respects custom sortBy and sortDirection', () => {
      const orderBy = buildServiceMaintenanceOrderBy({
        sortBy: 'createdAt',
        sortDirection: 'desc',
      });
      expect(orderBy).toEqual([{ createdAt: 'desc' }, { id: 'asc' }]);
    });
  });

  describe('validateServiceMaintenanceInput', () => {
    it('throws BadRequestException if serviceName is empty or only whitespace', () => {
      expect(() =>
        validateServiceMaintenanceInput({
          serviceName: '   ',
          serviceType: ServiceMaintenanceType.SALES,
          accountSetupMode: ServiceAccountSetupMode.AUTO,
        }),
      ).toThrow(new BadRequestException('Service name is required.'));
    });

    it('requires an Account Title when one is sent', () => {
      expect(() =>
        validateServiceMaintenanceInput({
          serviceName: 'Valid Service',
          serviceType: ServiceMaintenanceType.SALES,
          revenueCoaId: '   ',
        }),
      ).toThrow(new BadRequestException('Select an Account Title.'));
      expect(() =>
        validateServiceMaintenanceInput({ serviceName: 'Valid Service', serviceType: ServiceMaintenanceType.SALES, revenueCoaId: '10' }),
      ).not.toThrow();
      expect(() =>
        validateServiceMaintenanceInput({ serviceName: 'Valid Service', serviceType: ServiceMaintenanceType.PURCHASES, expenseCoaId: '  ' }),
      ).toThrow(new BadRequestException('Select an Account Title.'));
    });
  });

  describe('resolveServiceRevenueAccountTitle', () => {
    it('trims service name', () => {
      expect(resolveServiceRevenueAccountTitle('  Consulting Service  ')).toBe('Consulting Service');
    });
  });

  describe('toCreateServiceMaintenanceData', () => {
    it('always saves an existing account link', () => {
      const data = toCreateServiceMaintenanceData(
        { serviceName: '  Delivery Service  ', serviceType: ServiceMaintenanceType.SALES, description: '  Standard delivery  ', revenueCoaId: '100' },
        100n,
      );

      expect(data).toEqual({
        serviceName: 'Delivery Service',
        serviceType: ServiceMaintenanceType.SALES,
        description: 'Standard delivery',
        accountSetupMode: ServiceAccountSetupMode.EXISTING,
        revenueCoaId: 100n,
        expenseCoaId: null,
        isGeneratedRevenueAccount: false,
      });
    });

    it('saves the account of a purchase service as the expense account', () => {
      const data = toCreateServiceMaintenanceData({ serviceName: 'Repairs', serviceType: ServiceMaintenanceType.PURCHASES, expenseCoaId: '300' }, 300n);

      expect(data).toEqual(expect.objectContaining({ revenueCoaId: null, expenseCoaId: 300n }));
    });
  });

  describe('toUpdateServiceMaintenanceData', () => {
    it('keeps only sent fields and marks the account as existing', () => {
      const data = toUpdateServiceMaintenanceData(
        { serviceName: '  Updated Service  ', status: ChartAccountStatus.INACTIVE },
        ServiceMaintenanceType.SALES,
        200n,
      );

      expect(data).toEqual({
        serviceName: 'Updated Service',
        status: ChartAccountStatus.INACTIVE,
        accountSetupMode: ServiceAccountSetupMode.EXISTING,
        revenueCoaId: 200n,
        expenseCoaId: null,
        isGeneratedRevenueAccount: false,
      });
    });

    it('moves the account to the expense column when the service becomes a purchase service', () => {
      const data = toUpdateServiceMaintenanceData({ serviceType: ServiceMaintenanceType.PURCHASES }, ServiceMaintenanceType.PURCHASES, 300n);

      expect(data).toEqual(expect.objectContaining({ serviceType: ServiceMaintenanceType.PURCHASES, revenueCoaId: null, expenseCoaId: 300n }));
    });
  });
});
