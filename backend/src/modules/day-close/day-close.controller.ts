import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Query, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { BranchRequired } from '../../common/branch-scope/branch.decorators';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { DayCloseService } from './day-close.service';
import { CloseDayDto, DayCloseExportDto, DayCloseQueryDto } from './dto/day-close.dto';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

@ApiTags('Day close')
@ApiBearerAuth()
@Permissions('DAY_CLOSE')
@BranchRequired()
@Controller('day-close')
export class DayCloseController {
  constructor(private readonly dayClose: DayCloseService) {}

  @Get()
  @Permissions('DAY_CLOSE', 'DAY_REOPEN')
  @ApiOperation({ summary: 'Payments of a clinic day (created or with money that day), its closure and the last 30 closures' })
  list(@Query() query: DayCloseQueryDto) {
    return this.dayClose.list(query);
  }

  @Post('export')
  @HttpCode(HttpStatus.OK)
  @ApiProduces(XLSX_MIME)
  @ApiOperation({ summary: 'Excel of the selected lines (kun-YYYY-MM-DD.xlsx)' })
  async export(@Body() dto: DayCloseExportDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta): Promise<StreamableFile> {
    const file = await this.dayClose.export(dto, user, meta);
    return new StreamableFile(file.buffer, { type: XLSX_MIME, disposition: `attachment; filename="${file.filename}"`, length: file.buffer.length });
  }

  @Post()
  @ApiOperation({ summary: 'Close the day with the confirmed lines; its payments are locked afterwards' })
  close(@Body() dto: CloseDayDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.dayClose.close(dto, user, meta);
  }

  @Delete(':date')
  @Permissions('DAY_REOPEN')
  @ApiOperation({ summary: 'Reopen a closed day (super admin or DAY_REOPEN holders)' })
  reopen(@Param('date') date: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.dayClose.reopen(date, user, meta);
  }
}
