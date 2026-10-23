import { Controller, Headers, HttpCode, Post, Req } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { PaymongoWebhookService } from './services/paymongo-webhook.service';

@Public()
@ApiTags('PayMongo Webhooks')
@Controller({
  path: 'webhooks/paymongo',
  version: '1',
})
export class PaymongoWebhookController {
  constructor(private readonly paymongoWebhookService: PaymongoWebhookService) {}

  @Post()
  @HttpCode(200)
  @ApiOperation({ summary: 'Ingest PayMongo webhook events' })
  @ApiOkResponse({ description: 'PayMongo webhook processed.' })
  async ingestWebhook(@Req() request: Request & { rawBody?: Buffer }, @Headers('paymongo-signature') signatureHeader: string | undefined) {
    const result = await this.paymongoWebhookService.handleWebhook(request.rawBody, signatureHeader);

    return {
      message: 'SUCCESS',
      ...result,
    };
  }
}
