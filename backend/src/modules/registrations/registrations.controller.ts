import { Body, Controller, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { CheckoutDto } from './dto/checkout.dto';
import { RegistrationsService } from './registrations.service';

@ApiTags('Registrations (checkout)')
@ApiBearerAuth()
@Permissions('PAYMENTS_CREATE')
@Controller('registrations')
export class RegistrationsController {
  constructor(private readonly registrations: RegistrationsService) {}

  @Post()
  @ApiOperation({
    summary: 'Patient + payment + queue tickets in one transaction (idempotent by idempotencyKey). A new patient also needs PATIENTS_CREATE',
  })
  checkout(@Body() dto: CheckoutDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.registrations.checkout(dto, user, meta);
  }
}
