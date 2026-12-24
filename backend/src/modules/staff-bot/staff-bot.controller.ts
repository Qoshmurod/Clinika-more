import { Controller, Delete, Get, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AnyBranch } from '../../common/branch-scope/branch.decorators';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { StaffBotService } from './staff-bot.service';

@ApiTags('Staff bot')
@ApiBearerAuth()
@AnyBranch()
@Controller('staff-bot')
export class StaffBotController {
  constructor(private readonly bot: StaffBotService) {}

  @Get()
  @ApiOperation({ summary: "Whether the staff bot runs, and the caller's own connection" })
  view(@CurrentUser() user: AuthUser) {
    return this.bot.view(user);
  }

  @Post('link')
  @HttpCode(200)
  @ApiOperation({ summary: 'One-time link (10 minutes) that connects the Telegram account opening it. 409 STAFF_BOT_OFF' })
  invite(@CurrentUser() user: AuthUser) {
    return this.bot.invite(user);
  }

  @Delete('link')
  async disconnect(@CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    await this.bot.disconnect(user, meta);
    return { ok: true };
  }
}
