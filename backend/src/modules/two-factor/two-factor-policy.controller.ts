import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { runAsSystem } from '../../common/branch-scope/branch-scope';
import { AnyBranch } from '../../common/branch-scope/branch.decorators';
import { Role } from '../../common/constants/enums';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { TwoFactorPolicyDto } from './dto/two-factor.dto';
import { TwoFactorService } from './two-factor.service';

/** One rule for the whole network, so it is counted over every branch whichever one is chosen. */
@ApiTags('Two-factor sign-in')
@ApiBearerAuth()
@Roles(Role.SUPER_ADMIN)
@AnyBranch()
@Controller('two-factor/policy')
export class TwoFactorPolicyController {
  constructor(private readonly twoFactor: TwoFactorService) {}

  @Get()
  @ApiOperation({ summary: 'Who must use an authenticator app, how many already do, and the server time' })
  get() {
    return runAsSystem(() => this.twoFactor.policy());
  }

  @Put()
  @ApiOperation({ summary: 'Replace the list of account types and roles that must use an authenticator app' })
  set(@Body() dto: TwoFactorPolicyDto, @CurrentUser() actor: AuthUser, @ReqMeta() meta: RequestMeta) {
    return runAsSystem(() => this.twoFactor.setPolicy(dto, actor, meta));
  }
}
