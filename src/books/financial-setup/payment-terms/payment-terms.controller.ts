import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { CreateTermDto } from './dto/create-term.dto';
import { GetTermListQueryDto } from './dto/get-term-list-query.dto';
import { ImportTermsDto } from './dto/import-terms.dto';
import { ImportTermsResponseDto, SaveTermResponseDto, TermContainerResponseDto, TermListResponseDto, TermLookupResponseDto } from './dto/term-response.dto';
import { TermLookupQueryDto } from './dto/term-lookup-query.dto';
import { TermsLookupService } from './lookups/terms-lookup.service';
import { UpdateTermDto } from './dto/update-term.dto';
import { PaymentTermsService } from './payment-terms.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Payment Terms')
@Controller({
  path: 'financial-setup/payment-terms',
  version: '1',
})
export class PaymentTermsController {
  constructor(
    private readonly paymentTermsService: PaymentTermsService,
    private readonly termsLookupService: TermsLookupService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Get paginated list of term records' })
  @ApiOkResponse({ type: TermListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetTermListQueryDto) {
    return this.paymentTermsService.findAll(user, query);
  }

  @Get('options')
  @ApiOperation({ summary: 'Get term options' })
  @ApiOkResponse({ type: TermLookupResponseDto })
  findOptions(@CurrentUser() user: AuthUser, @Query() query: TermLookupQueryDto) {
    return this.termsLookupService.findOptionsForCompanyUser(user, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get term details by ID' })
  @ApiOkResponse({ type: TermContainerResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.paymentTermsService.findOne(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a term record' })
  @ApiCreatedResponse({ type: SaveTermResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateTermDto) {
    return this.paymentTermsService.create(user, dto);
  }

  @Post('import')
  @ApiOperation({ summary: 'Import term records' })
  @ApiCreatedResponse({ type: ImportTermsResponseDto })
  importTerms(@CurrentUser() user: AuthUser, @Body() dto: ImportTermsDto) {
    return this.paymentTermsService.importTerms(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a term record' })
  @ApiOkResponse({ type: SaveTermResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateTermDto) {
    return this.paymentTermsService.update(user, id, dto);
  }
}
