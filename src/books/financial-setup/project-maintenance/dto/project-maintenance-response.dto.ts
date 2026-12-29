import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ProjectMaintenanceStatus } from '#gr8neo/prisma/books';

export class ProjectMaintenanceResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ nullable: true })
  projectCode!: string | null;

  @ApiProperty()
  projectName!: string;

  @ApiProperty({ example: 100000 })
  projectBudget!: number;

  @ApiProperty({ nullable: true })
  address!: string | null;

  @ApiProperty({ nullable: true })
  projectManager!: string | null;

  @ApiProperty({ nullable: true })
  description!: string | null;

  @ApiProperty({ enum: ProjectMaintenanceStatus })
  status!: ProjectMaintenanceStatus;

  @ApiProperty({ nullable: true })
  createdBy!: string | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty({ nullable: true })
  updatedBy!: string | null;

  @ApiProperty()
  updatedAt!: Date;
}

export class ProjectMaintenanceOptionResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ nullable: true })
  projectCode!: string | null;

  @ApiProperty()
  projectName!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ nullable: true })
  address!: string | null;

  @ApiProperty({ nullable: true })
  description!: string | null;

  @ApiProperty({ enum: ProjectMaintenanceStatus })
  status!: ProjectMaintenanceStatus;
}

export class ProjectMaintenanceStatisticsResponseDto {
  @ApiProperty()
  totalProjects!: number;

  @ApiProperty()
  activeProjects!: number;

  @ApiProperty()
  inactiveProjects!: number;
}

export class ProjectMaintenancePermissionsResponseDto {
  @ApiProperty()
  canView!: boolean;

  @ApiProperty()
  canCreate!: boolean;

  @ApiProperty()
  canUpdate!: boolean;

  @ApiProperty()
  canExport!: boolean;

  @ApiPropertyOptional()
  canImport?: boolean;
}

export class ProjectMaintenancePaginationResponseDto {
  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;

  @ApiProperty()
  total!: number;

  @ApiProperty()
  totalPages!: number;
}

export class ProjectMaintenanceListResponseDto {
  @ApiProperty({ type: [ProjectMaintenanceResponseDto] })
  projects!: ProjectMaintenanceResponseDto[];

  @ApiProperty({ type: ProjectMaintenanceStatisticsResponseDto })
  statistics!: ProjectMaintenanceStatisticsResponseDto;

  @ApiProperty({ type: ProjectMaintenancePaginationResponseDto })
  pagination!: ProjectMaintenancePaginationResponseDto;

  @ApiProperty({ type: ProjectMaintenancePermissionsResponseDto })
  permissions!: ProjectMaintenancePermissionsResponseDto;
}

export class ProjectMaintenanceOptionsResponseDto {
  @ApiProperty({ type: [ProjectMaintenanceOptionResponseDto] })
  projects!: ProjectMaintenanceOptionResponseDto[];
}

export class ProjectMaintenanceNextCodeResponseDto {
  @ApiProperty({ example: 'PRJ-2026-001' })
  projectCode!: string;
}

export class ProjectMaintenanceContainerResponseDto {
  @ApiProperty({ type: ProjectMaintenanceResponseDto })
  project!: ProjectMaintenanceResponseDto;

  @ApiProperty({ type: ProjectMaintenancePermissionsResponseDto })
  permissions!: ProjectMaintenancePermissionsResponseDto;
}

export class SaveProjectMaintenanceResponseDto {
  @ApiProperty()
  message!: string;

  @ApiProperty({ type: ProjectMaintenanceResponseDto })
  project!: ProjectMaintenanceResponseDto;
}
