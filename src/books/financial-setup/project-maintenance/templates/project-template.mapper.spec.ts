import { Prisma, ProjectMaintenanceStatus } from '#gr8neo/prisma/books';
import { SystemGeneratedAuditLabel } from '../../../../common/utils/audit-user.util';
import { mapProjectTemplate } from './project-template.mapper';

type StoredTemplate = Parameters<typeof mapProjectTemplate>[0];

const stored: StoredTemplate = {
  id: 7n,
  companyId: 11,
  templateName: 'Office Fit-out',
  projectName: 'Head Office',
  projectBudget: new Prisma.Decimal('1500.50'),
  address: 'Makati City',
  projectDescription: 'Standard scope',
  status: ProjectMaintenanceStatus.INACTIVE,
  createdByUserId: 1,
  updatedByUserId: 2,
  createdAt: new Date('2026-12-22T00:00:00.000Z'),
  updatedAt: new Date('2026-12-23T00:00:00.000Z'),
};
const userNames = new Map([
  [1, 'Creator'],
  [2, 'Editor'],
]);

describe('mapProjectTemplate', () => {
  it('returns the saved defaults without exposing the company id', () => {
    expect(mapProjectTemplate(stored, userNames)).toEqual({
      id: '7',
      templateName: 'Office Fit-out',
      projectName: 'Head Office',
      projectBudget: 1500.5,
      address: 'Makati City',
      description: 'Standard scope',
      status: ProjectMaintenanceStatus.INACTIVE,
      createdBy: 'Creator',
      createdAt: stored.createdAt,
      updatedBy: 'Editor',
      updatedAt: stored.updatedAt,
    });
  });

  it('returns blank text for unset defaults and keeps an unset budget different from zero', () => {
    const unset = mapProjectTemplate({ ...stored, projectName: null, projectBudget: null, address: null, projectDescription: null }, userNames);
    expect(unset).toMatchObject({ projectName: '', projectBudget: null, address: '', description: '' });

    expect(mapProjectTemplate({ ...stored, projectBudget: new Prisma.Decimal(0) }, userNames).projectBudget).toBe(0);
  });

  it('labels templates without a creator as system generated and never invents a user name', () => {
    expect(mapProjectTemplate({ ...stored, createdByUserId: null, updatedByUserId: null }, userNames)).toMatchObject({
      createdBy: SystemGeneratedAuditLabel,
      updatedBy: null,
    });
    expect(mapProjectTemplate(stored, new Map())).toMatchObject({ createdBy: null, updatedBy: null });
  });
});
