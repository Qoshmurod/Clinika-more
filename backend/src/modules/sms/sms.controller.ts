import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/constants/enums';
import { Roles } from '../../common/decorators/roles.decorator';
import { SmsOverview, SmsService } from './sms.service';

@ApiTags('SMS')
@ApiBearerAuth()
@Controller('sms')
export class SmsController {
  constructor(private readonly sms: SmsService) {}

  @Get('status')
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Whether SMS is on, the messages of the last 7 days and the last error (super admin)' })
  status(): Promise<SmsOverview> {
    return this.sms.overview();
  }
}
