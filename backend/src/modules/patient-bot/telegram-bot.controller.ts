import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/constants/enums';
import { Roles } from '../../common/decorators/roles.decorator';
import { PollingBotStatus } from '../../common/telegram/polling-bot';
import { TelegramBotService } from './telegram-bot.service';

@ApiTags('Telegram bot')
@ApiBearerAuth()
@Controller('telegram-bot')
export class TelegramBotController {
  constructor(private readonly bot: TelegramBotService) {}

  @Get('status')
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Whether the patient bot runs, and its @username (shown on the settings page)' })
  status(): PollingBotStatus {
    return this.bot.status();
  }
}
