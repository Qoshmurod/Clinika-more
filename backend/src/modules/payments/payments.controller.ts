import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import type { Lang as LangCode } from '../../common/i18n/i18n.types';
import { API_LANG_QUERY, Lang } from '../../common/i18n/lang.decorator';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { paymentScopeOf } from '../../common/permissions/payment-scope';
import { AddPaymentDto, CancelPaymentDto, DeletePaymentDto, EditPaymentDto, PaymentQueryDto, RefundDto } from './dto/payment.dto';
import { PaymentsService } from './payments.service';

@ApiTags('Payments')
@ApiBearerAuth()
@Permissions('PAYMENTS_VIEW')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get()
  findAll(@Query() query: PaymentQueryDto, @CurrentUser() user: AuthUser) {
    return this.payments.findAll(query, paymentScopeOf(user));
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.payments.findOne(id, undefined, paymentScopeOf(user));
  }

  @Post(':id/pay')
  @HttpCode(HttpStatus.OK)
  @Permissions('PAYMENTS_CREATE')
  @ApiOperation({ summary: 'Top up a partially paid / unpaid payment' })
  async pay(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AddPaymentDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    await this.payments.assertWritable(id, paymentScopeOf(user));
    return this.payments.addPayment(id, dto, user, meta);
  }

  @Post(':id/refund')
  @HttpCode(HttpStatus.OK)
  @Permissions('PAYMENTS_EDIT')
  @ApiOperation({ summary: 'Refund (full by default). Full refund cancels waiting tickets' })
  async refund(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RefundDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    await this.payments.assertWritable(id, paymentScopeOf(user));
    return this.payments.refund(id, dto.amount, dto.reason, user, meta);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @Permissions('PAYMENTS_CREATE')
  @ApiOperation({ summary: 'Cancel a payment with no money received; cancels its open tickets' })
  async cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelPaymentDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.payments.assertWritable(id, paymentScopeOf(user));
    return this.payments.cancel(id, dto.reason, user, meta);
  }

  @Patch(':id')
  @Permissions('PAYMENTS_EDIT')
  @ApiOperation({ summary: 'Correct services / method / paid amount of a same-day payment (reason required, audited)' })
  async edit(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EditPaymentDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    const scope = paymentScopeOf(user);
    await this.payments.assertWritable(id, scope);
    await this.payments.assertServicesInScope((dto.items ?? []).map((i) => i.serviceId), scope);
    return this.payments.edit(id, dto, user, meta);
  }

  @Delete(':id')
  @Permissions('PAYMENTS_DELETE')
  @ApiOperation({ summary: 'Soft delete with a reason: excluded from lists and reports; waiting tickets are cancelled' })
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DeletePaymentDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.payments.assertWritable(id, paymentScopeOf(user));
    return this.payments.remove(id, dto.reason, user, meta);
  }

  @Get(':id/receipt')
  receipt(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.payments.receipt(id, undefined, paymentScopeOf(user));
  }

  @Get(':id/receipt/pdf')
  @ApiProduces('application/pdf')
  @ApiQuery(API_LANG_QUERY)
  async receiptPdf(@Param('id', ParseUUIDPipe) id: string, @Lang() lang: LangCode, @CurrentUser() user: AuthUser): Promise<StreamableFile> {
    const { buffer, filename } = await this.payments.receiptPdf(id, lang, paymentScopeOf(user));
    return new StreamableFile(buffer, { type: 'application/pdf', disposition: `inline; filename="${filename}"`, length: buffer.length });
  }
}
