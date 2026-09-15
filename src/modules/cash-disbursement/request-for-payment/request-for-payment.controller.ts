import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { TransactionNumberSuggestionResponseDto } from '../../../common/dto/transaction-number-suggestion-response.dto';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { CreateRequestForPaymentDto } from './dto/create-request-for-payment.dto';
import { GetRequestForPaymentListQueryDto } from './dto/get-request-for-payment-list-query.dto';
import { RequestForPaymentListResponseDto, RequestForPaymentResponseDto } from './dto/request-for-payment-response.dto';
import { UpdateRequestForPaymentDto } from './dto/update-request-for-payment.dto';
import { UpdateRequestForPaymentStatusDto } from './dto/update-request-for-payment-status.dto';
import { RequestForPaymentService } from './request-for-payment.service';

@ApiTags('Request for Payment')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({ path: 'cash-disbursement/request-for-payment', version: '1' })
export class RequestForPaymentController {
  constructor(private readonly service: RequestForPaymentService) {}

  @Get('transaction-number')
  @ApiOperation({ summary: 'Suggest a Request for Payment transaction number' })
  @ApiOkResponse({ description: 'Transaction number retrieved.', type: TransactionNumberSuggestionResponseDto })
  @ApiQuery({ name: 'branchUnitId', required: false, type: Number })
  suggestTransactionNumber(@CurrentUser() user: AuthUser, @Query('branchUnitId') branchUnitId?: number) {
    return this.service.suggestTransactionNumber(user, branchUnitId);
  }

  @Get()
  @ApiOperation({ summary: 'List Requests for Payment with pagination and filtering' })
  @ApiOkResponse({ type: RequestForPaymentListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetRequestForPaymentListQueryDto) {
    return this.service.findAll(user, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get Request for Payment details by ID' })
  @ApiOkResponse({ type: RequestForPaymentResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.findOne(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a Request for Payment' })
  @ApiCreatedResponse({ type: RequestForPaymentResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateRequestForPaymentDto) {
    return this.service.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a Request for Payment' })
  @ApiOkResponse({ type: RequestForPaymentResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateRequestForPaymentDto) {
    return this.service.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update Request for Payment status' })
  @ApiOkResponse({ type: RequestForPaymentResponseDto })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateRequestForPaymentStatusDto) {
    return this.service.updateStatus(user, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Soft delete a Request for Payment' })
  @ApiOkResponse({ description: 'Deleted successfully' })
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.remove(user, id);
  }
}
