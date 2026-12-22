import { ConflictException, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { HeadOfficeOnly } from '../../common/branch-scope/branch.decorators';
import { DataSource } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { UpdateState, UpdateStateService } from './update-state.service';

@ApiTags('System')
@ApiBearerAuth()
@Permissions('SYSTEM_UPDATE')
@HeadOfficeOnly()
@Controller('system')
export class SystemController {
  constructor(
    private readonly state: UpdateStateService,
    private readonly audit: AuditService,
    private readonly dataSource: DataSource,
  ) {}

  @Get('update')
  @ApiOperation({ summary: 'Update agent status: is a newer version available, pending request, last result' })
  status(): Promise<UpdateState> {
    return this.state.read();
  }

  @Post('update')
  @HttpCode(200)
  @ApiOperation({ summary: 'Ask the host update agent to install the pending update now' })
  async requestUpdate(@CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta): Promise<UpdateState> {
    const before = await this.state.read();
    if (!before.supported) {
      throw new ConflictException({ code: 'UPDATE_AGENT_MISSING', message: 'Yangilash agenti o‘rnatilmagan' });
    }
    if (!before.available) {
      throw new ConflictException({ code: 'NO_UPDATE', message: 'Yangi versiya yo‘q' });
    }
    // M7: the audit row and the request file succeed together — the file is written inside the audit transaction and a
    // failed write rethrows, rolling the audit row back (no "update requested" row for a request the agent never got)
    await this.dataSource.transaction(async (manager) => {
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.SYSTEM_UPDATE,
          module: AUDIT_MODULES.SYSTEM,
          entity: 'System',
          entityId: null,
          newValue: { from: before.current, to: before.remote, count: before.count },
          description: `Update requested: ${before.current} -> ${before.remote} (${before.count} commits)`,
          meta,
        },
        manager,
      );
      try {
        await this.state.request(user.login);
      } catch {
        throw new ConflictException({ code: 'UPDATE_STATE_UNWRITABLE', message: 'Yangilanish holati papkasiga yozib bo‘lmadi (ruxsatlarni tekshiring)' });
      }
    });
    return this.state.read();
  }
}
