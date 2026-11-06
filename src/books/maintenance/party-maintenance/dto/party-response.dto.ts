import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PartyClassification, PartyStatus, PartyType } from '#gr8neo/prisma/books';
import { PartyEntityTypeNameOptions } from '../../../../common/constants/organization-type.constant';

export class PartyAddressResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  addressName!: string;

  @ApiProperty()
  addressLine1!: string;

  @ApiProperty()
  addressLine2!: string;

  @ApiProperty()
  barangay!: string;

  @ApiProperty()
  barangayCode!: string;

  @ApiProperty()
  cityMunicipality!: string;

  @ApiProperty()
  cityMunicipalityCode!: string;

  @ApiProperty()
  province!: string;

  @ApiProperty()
  provinceCode!: string;

  @ApiProperty()
  region!: string;

  @ApiProperty()
  regionCode!: string;

  @ApiProperty()
  isBilling!: boolean;

  @ApiProperty()
  isBuilding!: boolean;

  @ApiProperty()
  isDefault!: boolean;

  @ApiProperty()
  isDelivery!: boolean;

  @ApiProperty()
  isForeign!: boolean;

  @ApiProperty()
  isHome!: boolean;
}

export class PartyAccountingAccountSummaryResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  accountCode!: string;

  @ApiProperty()
  accountTitle!: string;
}

export class PartyAccountingAccountsResponseDto {
  @ApiProperty({ type: PartyAccountingAccountSummaryResponseDto, nullable: true })
  defaultReceivableAccount!: PartyAccountingAccountSummaryResponseDto | null;

  @ApiProperty({ type: PartyAccountingAccountSummaryResponseDto, nullable: true })
  customerAdvanceAccount!: PartyAccountingAccountSummaryResponseDto | null;

  @ApiProperty({ type: PartyAccountingAccountSummaryResponseDto, nullable: true })
  defaultPayableAccount!: PartyAccountingAccountSummaryResponseDto | null;

  @ApiProperty({ type: PartyAccountingAccountSummaryResponseDto, nullable: true })
  vendorAdvanceAccount!: PartyAccountingAccountSummaryResponseDto | null;

  @ApiProperty({ type: PartyAccountingAccountSummaryResponseDto, nullable: true })
  employeeAdvanceAccount!: PartyAccountingAccountSummaryResponseDto | null;

  @ApiProperty({ type: PartyAccountingAccountSummaryResponseDto, nullable: true })
  employeePayableAccount!: PartyAccountingAccountSummaryResponseDto | null;
}

export class PartyResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  partyCodeNo!: string;

  @ApiProperty({ enum: PartyClassification })
  classification!: PartyClassification;

  @ApiProperty({ enum: PartyEntityTypeNameOptions, nullable: true })
  partyEntityType!: string | null;

  @ApiProperty({ enum: PartyType, isArray: true })
  partyTypes!: PartyType[];

  @ApiProperty({ enum: PartyStatus })
  status!: PartyStatus;

  @ApiProperty()
  partyName!: string;

  @ApiProperty()
  tradeName!: string;

  @ApiProperty()
  firstName!: string;

  @ApiProperty()
  middleName!: string;

  @ApiProperty()
  lastName!: string;

  @ApiProperty()
  suffixName!: string;

  @ApiProperty()
  honorific!: string;

  @ApiProperty()
  gender!: string;

  @ApiProperty()
  civilStatus!: string;

  @ApiProperty()
  nationality!: string;

  @ApiProperty()
  memberRegistrationDate!: string;

  @ApiProperty({ type: PartyAddressResponseDto })
  address!: PartyAddressResponseDto;

  @ApiProperty({ type: [PartyAddressResponseDto] })
  addresses!: PartyAddressResponseDto[];

  @ApiProperty()
  defaultReceivableAccount!: string;

  @ApiProperty()
  customerAdvanceAccount!: string;

  @ApiProperty()
  defaultPayableAccount!: string;

  @ApiProperty()
  vendorAdvanceAccount!: string;

  @ApiProperty({ type: [String] })
  purchaseType!: string[];

  @ApiProperty({ description: 'Employee advance Disbursement Type ID.' })
  employeeAdvanceAccount!: string;

  @ApiProperty({ description: 'Employee payable Disbursement Type ID, linked to a posting account.' })
  employeePayableAccount!: string;

  @ApiProperty()
  cashAdvanceLimit!: string;

  @ApiProperty({ type: PartyAccountingAccountsResponseDto })
  accountingAccounts!: PartyAccountingAccountsResponseDto;

  @ApiProperty()
  termId!: string;

  @ApiProperty()
  termName!: string;

  @ApiProperty()
  liquidationTermId!: string;

  @ApiProperty()
  liquidationTermName!: string;

  @ApiProperty()
  defaultResponsibilityCenterId!: string;

  @ApiProperty()
  defaultResponsibilityCenterName!: string;

  @ApiProperty()
  defaultPaymentTypeId!: string;

  @ApiProperty()
  defaultPaymentTypeName!: string;

  @ApiProperty()
  defaultBankAccountId!: string;

  @ApiProperty()
  defaultBank!: string;

  @ApiProperty()
  defaultBankAccountNo!: string;

  @ApiProperty()
  tin!: string;

  @ApiProperty()
  atcCode!: string;

  @ApiProperty({ enum: ['Gross Up', 'Inclusive', 'None'] })
  defaultTaxTreatment!: string;

  @ApiProperty()
  defaultPurchaseInputVatTaxSourceKey!: string;

  @ApiProperty()
  defaultPurchaseEwtTaxSourceKey!: string;

  @ApiProperty()
  defaultPurchaseFwtTaxSourceKey!: string;

  @ApiProperty()
  defaultPurchaseWvatTaxSourceKey!: string;

  @ApiProperty()
  defaultSalesOutputVatTaxSourceKey!: string;

  @ApiProperty()
  defaultSalesCwtTaxSourceKey!: string;

  @ApiProperty()
  defaultSalesWvatTaxSourceKey!: string;

  @ApiProperty()
  contactPerson!: string;

  @ApiProperty()
  email!: string;

  @ApiProperty()
  contactNo!: string;

  @ApiProperty()
  landline!: string;

  @ApiProperty({ nullable: true })
  createdBy!: string | null;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty({ nullable: true })
  updatedBy!: string | null;

  @ApiProperty({ nullable: true })
  updatedAt!: string | null;
}

export class PartyStatisticsResponseDto {
  @ApiProperty()
  activeParties!: number;

  @ApiProperty()
  inactiveParties!: number;

  @ApiProperty()
  individualParties!: number;

  @ApiProperty()
  multiTypeParties!: number;

  @ApiProperty()
  nonIndividualParties!: number;

  @ApiProperty()
  totalParties!: number;
}

export class PartyPermissionsResponseDto {
  @ApiProperty()
  canView!: boolean;

  @ApiProperty()
  canCreate!: boolean;

  @ApiProperty()
  canUpdate!: boolean;

  @ApiProperty()
  canCancel!: boolean;

  @ApiProperty()
  canUncancel!: boolean;

  @ApiProperty()
  canExport!: boolean;

  @ApiPropertyOptional()
  canImport?: boolean;
}

export class PartyPaginationResponseDto {
  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;

  @ApiProperty()
  total!: number;

  @ApiProperty()
  totalPages!: number;
}

export class PartyListResponseDto {
  @ApiProperty({ type: [PartyResponseDto] })
  parties!: PartyResponseDto[];

  @ApiProperty()
  totalRows!: number;

  @ApiProperty({ type: PartyStatisticsResponseDto })
  statistics!: PartyStatisticsResponseDto;

  @ApiProperty({ type: PartyPaginationResponseDto })
  pagination!: PartyPaginationResponseDto;

  @ApiProperty({ type: PartyPermissionsResponseDto })
  permissions!: PartyPermissionsResponseDto;
}

export class PartyContainerResponseDto {
  @ApiProperty({ type: PartyResponseDto })
  party!: PartyResponseDto;

  @ApiProperty({ type: PartyPermissionsResponseDto })
  permissions!: PartyPermissionsResponseDto;
}

export class SavePartyResponseDto {
  @ApiProperty()
  message!: string;

  @ApiProperty({ type: PartyResponseDto })
  party!: PartyResponseDto;
}

export class ImportPartiesResponseDto {
  @ApiProperty()
  message!: string;

  @ApiProperty({ type: [PartyResponseDto] })
  parties!: PartyResponseDto[];
}

export class PartyOptionResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  partyCodeNo!: string;

  @ApiProperty({ enum: PartyClassification })
  classification!: PartyClassification;

  @ApiProperty({ enum: PartyType, isArray: true })
  partyTypes!: PartyType[];

  @ApiProperty()
  name!: string;

  @ApiProperty()
  contactPerson!: string;

  @ApiProperty()
  email!: string;

  @ApiProperty()
  contactNo!: string;

  @ApiProperty({ enum: PartyStatus })
  status!: PartyStatus;

  @ApiPropertyOptional()
  cashAdvanceLimit?: string;

  @ApiPropertyOptional({ description: 'Available cash advance balance for the employee.' })
  cashAdvanceBalance?: string;

  @ApiPropertyOptional({ description: 'Total active cash advances for the party.' })
  totalCashAdvance?: string;

  @ApiPropertyOptional({ description: 'Cash advance limit remaining after active advances.' })
  availableCashAdvance?: string;

  @ApiPropertyOptional({ enum: PartyEntityTypeNameOptions, nullable: true })
  partyEntityType?: string | null;

  @ApiPropertyOptional()
  partyName?: string;

  @ApiPropertyOptional()
  tradeName?: string;

  @ApiPropertyOptional()
  firstName?: string;

  @ApiPropertyOptional()
  middleName?: string;

  @ApiPropertyOptional()
  lastName?: string;

  @ApiPropertyOptional()
  suffixName?: string;

  @ApiPropertyOptional()
  honorific?: string;

  @ApiPropertyOptional()
  gender?: string;

  @ApiPropertyOptional()
  civilStatus?: string;

  @ApiPropertyOptional()
  nationality?: string;

  @ApiPropertyOptional()
  memberRegistrationDate?: string;

  @ApiPropertyOptional({ type: PartyAddressResponseDto, nullable: true })
  address?: PartyAddressResponseDto | null;

  @ApiPropertyOptional({ type: [PartyAddressResponseDto] })
  addresses?: PartyAddressResponseDto[];

  @ApiPropertyOptional()
  defaultReceivableAccount?: string;

  @ApiPropertyOptional()
  customerAdvanceAccount?: string;

  @ApiPropertyOptional()
  defaultPayableAccount?: string;

  @ApiPropertyOptional()
  vendorAdvanceAccount?: string;

  @ApiPropertyOptional({ description: 'Employee advance Disbursement Type ID.' })
  employeeAdvanceAccount?: string;

  @ApiPropertyOptional({ description: 'Employee payable Disbursement Type ID, linked to a posting account.' })
  employeePayableAccount?: string;

  @ApiPropertyOptional({ type: PartyAccountingAccountsResponseDto })
  accountingAccounts?: PartyAccountingAccountsResponseDto;

  @ApiPropertyOptional()
  termId?: string;

  @ApiPropertyOptional()
  termName?: string;

  @ApiPropertyOptional()
  defaultResponsibilityCenterId?: string;

  @ApiPropertyOptional()
  defaultResponsibilityCenterName?: string;

  @ApiPropertyOptional()
  defaultPaymentTypeId?: string;

  @ApiPropertyOptional()
  defaultPaymentTypeName?: string;

  @ApiPropertyOptional()
  defaultBankAccountId?: string;

  @ApiPropertyOptional()
  defaultBank?: string;

  @ApiPropertyOptional()
  defaultBankAccountNo?: string;

  @ApiPropertyOptional()
  tin?: string;

  @ApiPropertyOptional()
  atcCode?: string;

  @ApiPropertyOptional({ enum: ['Gross Up', 'Inclusive', 'None'] })
  defaultTaxTreatment?: string;

  @ApiPropertyOptional()
  defaultPurchaseInputVatTaxSourceKey?: string;

  @ApiPropertyOptional()
  defaultPurchaseEwtTaxSourceKey?: string;

  @ApiPropertyOptional()
  defaultPurchaseFwtTaxSourceKey?: string;

  @ApiPropertyOptional()
  defaultPurchaseWvatTaxSourceKey?: string;

  @ApiPropertyOptional()
  defaultSalesOutputVatTaxSourceKey?: string;

  @ApiPropertyOptional()
  defaultSalesCwtTaxSourceKey?: string;

  @ApiPropertyOptional()
  defaultSalesWvatTaxSourceKey?: string;

  @ApiPropertyOptional()
  landline?: string;
}

export class PartyOptionsResponseDto {
  @ApiProperty({ type: [PartyOptionResponseDto] })
  parties!: PartyOptionResponseDto[];
}

export class PartyAccountingAccountOptionResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  accountNumber!: string;

  @ApiProperty()
  accountName!: string;

  @ApiProperty()
  accountType!: string;

  @ApiProperty()
  statementGroup!: string;

  @ApiProperty()
  statementSection!: string;

  @ApiProperty({ enum: ['Debit', 'Credit'] })
  normalBalance!: 'Debit' | 'Credit';

  @ApiProperty()
  accountCategory!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty({ enum: ['Active', 'Inactive'] })
  status!: 'Active' | 'Inactive';
}

export class PartyAccountingAccountIdsResponseDto {
  @ApiProperty()
  defaultReceivableAccount!: string;

  @ApiProperty()
  customerAdvanceAccount!: string;

  @ApiProperty()
  defaultPayableAccount!: string;

  @ApiProperty()
  vendorAdvanceAccount!: string;

  @ApiProperty({ description: 'Default employee advance Disbursement Type ID.' })
  employeeAdvanceAccount!: string;

  @ApiProperty({ description: 'Default employee payable Disbursement Type ID, linked to a posting account.' })
  employeePayableAccount!: string;
}

export class PartyAccountingAccountOptionsResponseDto {
  @ApiProperty({ type: [PartyAccountingAccountOptionResponseDto] })
  defaultReceivableAccount!: PartyAccountingAccountOptionResponseDto[];

  @ApiProperty({ type: [PartyAccountingAccountOptionResponseDto] })
  customerAdvanceAccount!: PartyAccountingAccountOptionResponseDto[];

  @ApiProperty({ type: [PartyAccountingAccountOptionResponseDto] })
  defaultPayableAccount!: PartyAccountingAccountOptionResponseDto[];

  @ApiProperty({ type: [PartyAccountingAccountOptionResponseDto] })
  vendorAdvanceAccount!: PartyAccountingAccountOptionResponseDto[];

  @ApiProperty({ type: [PartyAccountingAccountOptionResponseDto] })
  employeeAdvanceAccount!: PartyAccountingAccountOptionResponseDto[];

  @ApiProperty({ type: [PartyAccountingAccountOptionResponseDto] })
  employeePayableAccount!: PartyAccountingAccountOptionResponseDto[];
}

export class PartyAccountingOptionsResponseDto {
  @ApiProperty({ type: PartyAccountingAccountIdsResponseDto })
  defaultAccounts!: PartyAccountingAccountIdsResponseDto;

  @ApiProperty({ type: PartyAccountingAccountOptionsResponseDto })
  accountOptions!: PartyAccountingAccountOptionsResponseDto;
}
