import { Controller, ForbiddenException, Get, Param, ParseEnumPipe, Query, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { HeadOfficeOnly } from '../../common/branch-scope/branch.decorators';
import { ReportPeriod, ReportType } from '../../common/constants/enums';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import type { Lang as LangCode } from '../../common/i18n/i18n.types';
import { Lang } from '../../common/i18n/lang.decorator';
import { hasAnyPermission } from '../../common/permissions/effective-permissions';
import { paymentScopeOf } from '../../common/permissions/payment-scope';
import { PermissionCode } from '../../common/permissions/permissions.catalog';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { ExportQueryDto } from '../exports/dto/export-query.dto';
import { ExportsService } from '../exports/exports.service';
import { PaymentQueryDto } from '../payments/dto/payment.dto';
import { MonthCompareQueryDto, QueueReportQueryDto, RevenueQueryDto, StatsQueryDto } from './dto/report.dto';
import { ReportsService } from './reports.service';

/** Any report permission opens the report endpoints; the revenue series also checks its period. */
const REPORT_READERS = ['REPORTS_DAILY', 'REPORTS_MONTHLY', 'REPORTS_YEARLY'] as const;

const PERIOD_PERMISSION: Record<ReportPeriod, PermissionCode> = {
  [ReportPeriod.DAILY]: 'REPORTS_DAILY',
  [ReportPeriod.WEEKLY]: 'REPORTS_DAILY',
  [ReportPeriod.MONTHLY]: 'REPORTS_MONTHLY',
  [ReportPeriod.YEARLY]: 'REPORTS_YEARLY',
};

/** Exports of these types also need the permission of the page they come from (patients: personal data). */
const EXPORT_EXTRA_PERMISSION: Partial<Record<ReportType, PermissionCode>> = {
  [ReportType.LOGIN_HISTORY]: 'STAFF_VIEW',
  [ReportType.PATIENTS]: 'PATIENTS_VIEW',
};

@ApiTags('Reports')
@ApiBearerAuth()
@Permissions(...REPORT_READERS)
@Controller('reports')
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly exportsService: ExportsService,
  ) {}

  @Get('dashboard')
  @Permissions('REPORTS_DAILY')
  @ApiOperation({ summary: 'Admin dashboard KPIs & charts' })
  dashboard(@CurrentUser() user: AuthUser) {
    return this.reports.dashboard(paymentScopeOf(user));
  }

  @Get('revenue')
  @ApiOperation({ summary: 'Revenue series by period (cash-flow basis, net of refunds)' })
  revenue(@Query() query: RevenueQueryDto, @CurrentUser() user: AuthUser) {
    if (!hasAnyPermission(user, [PERIOD_PERMISSION[query.period]])) {
      throw new ForbiddenException(`The ${query.period} revenue report needs ${PERIOD_PERMISSION[query.period]}`);
    }
    return this.reports.revenueSeries(query, true, paymentScopeOf(user));
  }

  @Get('payments')
  payments(@Query() query: PaymentQueryDto, @CurrentUser() user: AuthUser) {
    return this.reports.paymentsReport(query, paymentScopeOf(user));
  }

  @Get('services')
  services(@Query() query: StatsQueryDto, @CurrentUser() user: AuthUser) {
    return this.reports.serviceStats(query, undefined, paymentScopeOf(user));
  }

  @Get('doctors')
  doctors(@Query() query: StatsQueryDto, @CurrentUser() user: AuthUser) {
    return this.reports.doctorStats(query, paymentScopeOf(user));
  }

  @Get('departments')
  departments(@Query() query: StatsQueryDto, @CurrentUser() user: AuthUser) {
    return this.reports.departmentStats(query, paymentScopeOf(user));
  }

  @HeadOfficeOnly()
  @Get('branches')
  @ApiOperation({ summary: 'Branches side by side for a period (head office only)' })
  branches(@Query() query: StatsQueryDto, @CurrentUser() user: AuthUser) {
    return this.reports.branchStats(query, paymentScopeOf(user));
  }

  @Get('month-compare')
  @Permissions('REPORTS_MONTHLY')
  @ApiOperation({ summary: 'Departments and doctors of a month against the previous month' })
  monthCompare(@Query() query: MonthCompareQueryDto, @CurrentUser() user: AuthUser) {
    return this.reports.monthComparison(query, paymentScopeOf(user));
  }

  @Get('queues')
  queues(@Query() query: QueueReportQueryDto, @CurrentUser() user: AuthUser) {
    return this.reports.queueReport(query, paymentScopeOf(user));
  }

  @Get('export/:type')
  @Permissions('REPORTS_EXPORT')
  @ApiOperation({ summary: 'Download a report as .xlsx or .pdf (honours the same filters)' })
  async export(
    @Param('type', new ParseEnumPipe(ReportType)) type: ReportType,
    @Query() query: ExportQueryDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
    @Lang() lang: LangCode,
  ): Promise<StreamableFile> {
    // The audit log, like its page, is a super admin's only
    if (type === ReportType.AUDIT && !user.isSuperAdmin) throw new ForbiddenException('Exporting audit is for super admins only');
    const extra = EXPORT_EXTRA_PERMISSION[type];
    if (extra && !hasAnyPermission(user, [extra])) throw new ForbiddenException(`Exporting ${type} needs ${extra}`);
    const file = await this.exportsService.export(type, query, user, meta, lang);
    return new StreamableFile(file.buffer, {
      type: file.mime,
      disposition: `attachment; filename="${file.filename}"`,
      length: file.buffer.length,
    });
  }
}
