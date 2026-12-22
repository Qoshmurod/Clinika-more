import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { AuthUser } from '../../common/types/auth.types';
import { LoginHistoryQueryDto } from './dto/login-history-query.dto';
import { LoginHistoryService } from './login-history.service';

@ApiTags('Login history')
@ApiBearerAuth()
@Permissions('STAFF_VIEW')
@Controller('login-history')
export class LoginHistoryController {
  constructor(private readonly history: LoginHistoryService) {}

  @Get()
  @ApiOperation({ summary: 'All login attempts (success & failure)' })
  findAll(@Query() query: LoginHistoryQueryDto, @CurrentUser() viewer: AuthUser) {
    return this.history.findAll(query, viewer);
  }
}
