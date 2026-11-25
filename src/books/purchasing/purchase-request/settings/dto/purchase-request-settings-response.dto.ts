import { ApiProperty } from '@nestjs/swagger';

export class PurchaseRequestSettingsResponseDto {
  @ApiProperty({ default: false, description: 'Allow users to pick a Requestor other than themselves.' })
  allowRequestorOverride!: boolean;
}

export class SavePurchaseRequestSettingsResponseDto {
  @ApiProperty({ type: () => PurchaseRequestSettingsResponseDto })
  purchaseRequest!: PurchaseRequestSettingsResponseDto;
}
