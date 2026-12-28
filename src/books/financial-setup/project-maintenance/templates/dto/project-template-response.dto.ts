import { ApiProperty } from '@nestjs/swagger';
import { ProjectMaintenanceStatus } from '#gr8neo/prisma/books';
import { ProjectMaintenancePermissionsResponseDto } from '../../dto/project-maintenance-response.dto';

export class ProjectTemplateResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  templateName!: string;

  @ApiProperty()
  projectName!: string;

  @ApiProperty({ type: Number, nullable: true, example: 100000 })
  projectBudget!: number | null;

  @ApiProperty()
  address!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty({ enum: ProjectMaintenanceStatus })
  status!: ProjectMaintenanceStatus;

  @ApiProperty({ type: String, nullable: true })
  createdBy!: string | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty({ type: String, nullable: true })
  updatedBy!: string | null;

  @ApiProperty({ type: Date, nullable: true })
  updatedAt!: Date | null;
}

export class ProjectTemplateListResponseDto {
  @ApiProperty({ type: [ProjectTemplateResponseDto] })
  templates!: ProjectTemplateResponseDto[];

  @ApiProperty({ type: ProjectMaintenancePermissionsResponseDto })
  permissions!: ProjectMaintenancePermissionsResponseDto;
}

export class SaveProjectTemplateResponseDto {
  @ApiProperty()
  message!: string;

  @ApiProperty({ type: ProjectTemplateResponseDto })
  template!: ProjectTemplateResponseDto;
}

export class DeleteProjectTemplateResponseDto {
  @ApiProperty()
  message!: string;
}
