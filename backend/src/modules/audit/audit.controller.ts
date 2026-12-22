import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/constants/enums';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthUser } from '../../common/types/auth.types';
import { AuditService } from './audit.service';
import { AuditQueryDto } from './dto/audit-query.dto';

@ApiTags('Audit')
@ApiBearerAuth()
// No permission code opens the audit log: super admins only
@Roles(Role.SUPER_ADMIN)
@Controller('audit')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @ApiOperation({ summary: 'Audit log (paginated, filterable) — super admin only; a super admin\'s own rows only to that super admin' })
  findAll(@Query() query: AuditQueryDto, @CurrentUser() viewer: AuthUser) {
    return this.audit.findAll(query, viewer);
  }
}
