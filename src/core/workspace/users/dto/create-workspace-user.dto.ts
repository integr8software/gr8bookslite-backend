import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsEmail, IsInt, IsOptional, IsString, Matches, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { WorkspaceUserAssignmentDto } from './workspace-user-assignment.dto';

const ContactNumberPattern = /^\+63 [\d ]{7,14}$/;

export class CreateWorkspaceUserDto {
  @IsString()
  @MinLength(2)
  name!: string;

  @IsEmail()
  email!: string;

  @IsOptional()
  @Matches(ContactNumberPattern, {
    message: 'Enter a valid contact number in the format.',
  })
  @IsString()
  contactNumber?: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Add at least one company.' })
  @ValidateNested({ each: true })
  @Type(() => WorkspaceUserAssignmentDto)
  companyAssignments!: WorkspaceUserAssignmentDto[];

  @ApiPropertyOptional({ type: () => [WorkspaceUserPartyAssignmentDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WorkspaceUserPartyAssignmentDto)
  partyAssignments?: WorkspaceUserPartyAssignmentDto[];

  @ApiPropertyOptional({
    type: () => [WorkspaceUserAddOnPaymentDto],
    description: 'Paid prorated add-on checkouts, one per company that charges for an extra user.',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WorkspaceUserAddOnPaymentDto)
  addOnPayments?: WorkspaceUserAddOnPaymentDto[];
}

export class WorkspaceUserAddOnPaymentDto {
  @ApiProperty({ type: Number, minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  companyId!: number;

  @ApiProperty({ type: Number, minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  paymentAttemptId!: number;
}

export class WorkspaceUserPartyAssignmentDto {
  @ApiProperty({ type: Number, minimum: 1, description: 'Company assigned to this workspace user.' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  companyId!: number;

  @IsOptional()
  @IsString()
  @ApiPropertyOptional({ type: String, description: 'Employee party identifier, when selected.' })
  partyId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  @ApiPropertyOptional({ type: String, maxLength: 80, description: 'Employee party code, when supplied.' })
  partyCodeNo?: string;
}
