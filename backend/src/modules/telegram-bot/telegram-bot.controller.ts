import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/constants/enums';
import { Roles } from '../../common/decorators/roles.decorator';
import { TelegramBotService, TelegramBotStatus } from './telegram-bot.service';

@ApiTags('Telegram bot')
@ApiBearerAuth()
@Controller('telegram-bot')
export class TelegramBotController {
  constructor(private readonly bot: TelegramBotService) {}

  @Get('status')
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Whether the lab results bot runs, and its @username (shown on the settings page)' })
  status(): TelegramBotStatus {
    return this.bot.status();
  }
}
