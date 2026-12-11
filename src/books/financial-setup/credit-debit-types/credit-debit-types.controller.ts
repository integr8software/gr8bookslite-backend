import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { CreditDebitTypesService } from './credit-debit-types.service';
import {
  CreditDebitTypesContainerResponseDto,
  CreditDebitTypesListResponseDto,
  CreditDebitTypesOptionsResponseDto,
  CreditDebitTypesStatusDto,
  SaveCreditDebitTypesDto,
} from './dto/credit-debit-types.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Credit & Debit Types')
@Controller({ path: 'financial-setup/credit-debit-types', version: '1' })
export class CreditDebitTypesController {
  constructor(private readonly service: CreditDebitTypesService) {}

  @Get()
  @ApiOperation({ summary: 'Get all credit and debit memo types' })
  @ApiOkResponse({ type: CreditDebitTypesListResponseDto })
  findAll(@CurrentUser() user: AuthUser) {
    return this.service.findAll(user);
  }

  @Get('options')
  @ApiOperation({ summary: 'Get active credit and debit memo types for transaction forms' })
  @ApiOkResponse({ type: CreditDebitTypesOptionsResponseDto })
  findOptions(@CurrentUser() user: AuthUser) {
    return this.service.findOptions(user);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single credit or debit memo type by ID' })
  @ApiOkResponse({ type: CreditDebitTypesContainerResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.findOne(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a new credit or debit memo type' })
  @ApiCreatedResponse({ type: CreditDebitTypesContainerResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: SaveCreditDebitTypesDto) {
    return this.service.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a credit or debit memo type' })
  @ApiOkResponse({ type: CreditDebitTypesContainerResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: SaveCreditDebitTypesDto) {
    return this.service.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update the status of a credit or debit memo type' })
  @ApiOkResponse({ type: CreditDebitTypesContainerResponseDto })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: CreditDebitTypesStatusDto) {
    return this.service.updateStatus(user, id, dto);
  }
}
