import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { HeadOfficeOnly } from '../../common/branch-scope/branch.decorators';
import { AuditAction, Role } from '../../common/constants/enums';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService, diffObjects } from '../audit/audit.service';
import { UpdateSettingsDto } from './dto/update-settings.dto';
import { staffSettings } from './settings-view';
import { SettingsService } from './settings.service';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReceiptValidityDto } from './dto/receipt-validity.dto';

@ApiTags('Settings')
@Controller('settings')
export class SettingsController {
  constructor(
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @ApiBearerAuth()
  @ApiOperation({ summary: 'All settings (super admin) or the subset the staff pages show' })
  async getAll(@CurrentUser() user: AuthUser) {
    // The super admin edits what they get here, so without the branch's own name and address
    return user.isSuperAdmin ? this.settings.getNetwork() : staffSettings(await this.settings.getAll());
  }

  @Public()
  @Get('public')
  @ApiOperation({ summary: 'Public subset (kiosk, queue display, login page)' })
  getPublic() {
    return this.settings.getPublic();
  }

  @HeadOfficeOnly()
  @Patch('receipt-validity')
  @ApiBearerAuth()
  @Permissions('PAYMENT_VALIDITY_SET')
  @ApiOperation({ summary: 'Receipt validity in days (super admin or PAYMENT_VALIDITY_SET holders)' })
  async setReceiptValidity(@Body() dto: ReceiptValidityDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    const { before, after } = await this.settings.update({ receiptValidityDays: dto.days } as UpdateSettingsDto, user.id);
    if (before.receiptValidityDays !== after.receiptValidityDays) {
      await this.audit.log({
        userId: user.id,
        action: AuditAction.UPDATE,
        module: AUDIT_MODULES.SETTINGS,
        entity: 'SystemSetting',
        entityId: null,
        oldValue: { receiptValidityDays: before.receiptValidityDays },
        newValue: { receiptValidityDays: after.receiptValidityDays },
        description: 'Receipt validity days',
        meta,
      });
    }
    return { receiptValidityDays: after.receiptValidityDays };
  }

  @HeadOfficeOnly()
  @Patch()
  @ApiBearerAuth()
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Update settings (super admin)' })
  async update(@Body() dto: UpdateSettingsDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    const { before, after } = await this.settings.update(dto, user.id);
    const diff = diffObjects(before, after);
    if (Object.keys(diff.newValue).length > 0) {
      await this.audit.log({
        userId: user.id,
        action: AuditAction.UPDATE,
        module: AUDIT_MODULES.SETTINGS,
        entity: 'SystemSetting',
        entityId: null,
        ...diff,
        description: `Settings updated: ${Object.keys(diff.newValue).join(', ')}`,
        meta,
      });
    }
    return after;
  }
}
