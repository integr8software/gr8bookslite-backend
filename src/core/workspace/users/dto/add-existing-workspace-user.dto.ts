import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsBoolean, IsEmail, IsOptional, ValidateNested } from 'class-validator';
import { WorkspaceUserAddOnPaymentDto, WorkspaceUserPartyAssignmentDto } from './create-workspace-user.dto';
import { WorkspaceUserAssignmentDto } from './workspace-user-assignment.dto';

// Adds an account that already exists; name and contact stay owned by the account.
export class AddExistingWorkspaceUserDto {
  @IsEmail()
  email!: string;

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

  @ApiPropertyOptional({ default: false, description: 'Invite the person instead; they join a company only after accepting.' })
  @IsOptional()
  @IsBoolean()
  requireAcceptance?: boolean;
}
