import { Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { ApiBearerAuth, ApiCreatedResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { getVerifiedCompanyContext } from '../../common/access/verified-company-context';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { JwtPayload } from '../../common/interfaces/jwt-payload.interface';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { getJwtSecret } from '../auth/utils/jwt-config.util';
import { RealtimeTicketResponseDto } from './dto/realtime-ticket-response.dto';
import { deriveRealtimeTicketSecret, RealtimeAudience } from './utils/realtime-ticket.util';

const TicketTtlSeconds = 60;

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Realtime')
@Controller({
  path: 'realtime',
  version: '1',
})
export class RealtimeController {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  @Post('ticket')
  @HttpCode(201)
  @ApiOperation({ summary: 'Issue a 60-second ticket for the realtime socket handshake' })
  @ApiCreatedResponse({ description: 'Realtime ticket issued.', type: RealtimeTicketResponseDto })
  async issueTicket(@CurrentUser() user: AuthUser): Promise<RealtimeTicketResponseDto> {
    const payload: JwtPayload = {
      sub: user.id,
      companyId: user.companyId,
      role: user.role,
      systemRole: user.systemRole,
      membershipRole: user.membershipRole,
      companyRoleId: user.companyRoleId,
      sid: getVerifiedCompanyContext(user)?.sessionId,
    };
    const ticket = await this.jwtService.signAsync(payload, {
      secret: deriveRealtimeTicketSecret(getJwtSecret(this.configService)),
      audience: RealtimeAudience,
      expiresIn: TicketTtlSeconds,
    });

    return { ticket, expiresIn: TicketTtlSeconds };
  }
}
