import { ApiProperty } from '@nestjs/swagger';

export class RealtimeTicketResponseDto {
  @ApiProperty({ description: 'Short-lived JWT for the Socket.IO handshake `auth.ticket`.' })
  ticket!: string;

  @ApiProperty({ example: 60, description: 'Ticket lifetime in seconds.' })
  expiresIn!: number;
}
