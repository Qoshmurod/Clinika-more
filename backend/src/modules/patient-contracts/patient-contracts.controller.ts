import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { paymentScopeOf } from '../../common/permissions/payment-scope';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { ContractBillingService } from './contract-billing.service';
import { ContractPdfService } from './contract-pdf.service';
import { ContractUsageService } from './contract-usage.service';
import { ContractUseDto } from './dto/contract-use.dto';
import { ActivateContractDto, ContractPaymentDto, RefundContractDto } from './dto/contract-payment.dto';
import { ContractQueryDto } from './dto/contract-query.dto';
import { CancelContractDto, CreateContractDto, UpdateContractDto } from './dto/contract.dto';
import { PatientContractsService } from './patient-contracts.service';

@ApiTags('Patient contracts')
@ApiBearerAuth()
@Permissions('PAYMENTS_VIEW')
@Controller('patient-contracts')
export class PatientContractsController {
  constructor(
    private readonly contracts: PatientContractsService,
    private readonly billing: ContractBillingService,
    private readonly usage: ContractUsageService,
    private readonly pdfs: ContractPdfService,
  ) {}

  @Get()
  findAll(@Query() query: ContractQueryDto, @CurrentUser() user: AuthUser) {
    return this.contracts.findAll(query, paymentScopeOf(user));
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.contracts.findOne(id, paymentScopeOf(user));
  }

  @Get(':id/pdf')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'A4 contract PDF (draft: watermark without QR; otherwise QR to the public verification page)' })
  async pdf(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser): Promise<StreamableFile> {
    const { buffer, filename } = await this.pdfs.render(id, paymentScopeOf(user));
    return new StreamableFile(buffer, { type: 'application/pdf', disposition: `inline; filename="${filename}"`, length: buffer.length });
  }

  @Post()
  @Permissions('PAYMENTS_CREATE')
  @ApiOperation({ summary: 'Draft a contract (number and verification token are assigned now)' })
  create(@Body() dto: CreateContractDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.contracts.create(dto, user, meta);
  }

  @Patch(':id')
  @Permissions('PAYMENTS_CREATE')
  @ApiOperation({ summary: 'Edit a DRAFT; `items`, when given, replace all lines' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateContractDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.contracts.update(id, dto, user, meta);
  }

  @Post(':id/activate')
  @HttpCode(HttpStatus.OK)
  @Permissions('PAYMENTS_CREATE')
  @ApiOperation({ summary: 'Signed DRAFT → ACTIVE: creates the contract payment, optional first payment' })
  activate(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ActivateContractDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.contracts.activate(id, dto, user, meta);
  }

  @Post(':id/pay')
  @HttpCode(HttpStatus.OK)
  @Permissions('PAYMENTS_CREATE')
  @ApiOperation({ summary: 'Instalment (full or partial) on the contract payment' })
  pay(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ContractPaymentDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.billing.pay(id, dto, user, meta);
  }

  @Post(':id/refund')
  @HttpCode(HttpStatus.OK)
  @Permissions('PAYMENTS_EDIT')
  @ApiOperation({ summary: 'Refund money paid beyond the used services (cancelled contracts only)' })
  refund(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RefundContractDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.billing.refund(id, dto, user, meta);
  }

  @Post(':id/use')
  @Permissions('PAYMENTS_CREATE')
  @ApiOperation({ summary: 'Issue queue tickets for contract services (no payment; idempotent by idempotencyKey)' })
  use(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ContractUseDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.usage.use(id, dto, user, meta);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @Permissions('PAYMENTS_CREATE', 'PAYMENTS_EDIT')
  @ApiOperation({ summary: 'Cancel a draft (PAYMENTS_CREATE) or an active contract (PAYMENTS_EDIT)' })
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelContractDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.contracts.cancel(id, dto, user, meta);
  }
}
