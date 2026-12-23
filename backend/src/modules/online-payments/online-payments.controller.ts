import { Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { paymentScopeOf } from '../../common/permissions/payment-scope';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { PaymentsService } from '../payments/payments.service';
import { OnlinePaymentsService } from './online-payments.service';

@ApiTags('Payments')
@ApiBearerAuth()
@Permissions('PAYMENTS_VIEW')
@Controller('payments/:id/online')
export class OnlinePaymentsController {
  constructor(
    private readonly online: OnlinePaymentsService,
    private readonly payments: PaymentsService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Online payment providers and attempts of a payment' })
  async view(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    await this.payments.assertWritable(id, paymentScopeOf(user));
    return this.online.view(id);
  }

  @Post('links')
  @HttpCode(HttpStatus.OK)
  @Permissions('PAYMENTS_CREATE')
  @ApiOperation({ summary: 'Payme / Click links with QR codes for the amount left' })
  async links(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    await this.payments.assertWritable(id, paymentScopeOf(user));
    return this.online.links(id);
  }

  @Post(':onlineId/release')
  @HttpCode(HttpStatus.OK)
  @Permissions('PAYMENTS_CREATE')
  @ApiOperation({ summary: 'Give up an unfinished online attempt so the desk can take the payment' })
  async release(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('onlineId', ParseUUIDPipe) onlineId: string,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.payments.assertWritable(id, paymentScopeOf(user));
    return this.online.release(id, onlineId, user, meta);
  }
}
