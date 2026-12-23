import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { BranchRequired } from '../../common/branch-scope/branch.decorators';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { sendFile } from '../../common/files/file-response.util';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { AddReadingDto, CorrectReadingDto, ReadingActionDto, SaveTemperaturePointDto, TemperatureDayQueryDto, TemperatureMonthQueryDto } from './dto/temperature.dto';
import { TemperatureLogService } from './temperature-log.service';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

@ApiTags('Temperature log')
@ApiBearerAuth()
@Permissions('TEMPERATURE_ENTER', 'EQUIPMENT_VIEW', 'EQUIPMENT_MANAGE')
@BranchRequired()
@Controller('temperature-log')
export class TemperatureLogController {
  constructor(private readonly log: TemperatureLogService) {}

  @Get()
  @ApiOperation({ summary: 'Readings expected on a day (default today) with their state: OK, OUT, NOT_MEASURED, WAITING, MISSED' })
  day(@Query() query: TemperatureDayQueryDto) {
    return this.log.day(query.day);
  }

  @Get('problems')
  @ApiOperation({ summary: 'Missed, unmeasured and out-of-range readings of a month' })
  problems(@Query() query: TemperatureMonthQueryDto) {
    return this.log.problems(query.month);
  }

  @Get('export')
  @ApiProduces(XLSX_MIME)
  @ApiOperation({ summary: 'The month of every point as Excel, one sheet each; audit-logged' })
  async exportAll(@Query() query: TemperatureMonthQueryDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    return sendFile(res, { ...(await this.log.exportXlsx(query.month, null, user, meta)), mime: XLSX_MIME });
  }

  @Get('points')
  points() {
    return this.log.list();
  }

  @Post('points')
  @Permissions('EQUIPMENT_MANAGE')
  @ApiOperation({ summary: 'Allowed range, reading times and working days of a device' })
  create(@Body() dto: SaveTemperaturePointDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.log.savePoint(null, dto, user, meta);
  }

  @Put('points/:id')
  @Permissions('EQUIPMENT_MANAGE')
  @ApiOperation({ summary: 'New rules apply from today, or from tomorrow when today already has readings' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveTemperaturePointDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.log.savePoint(id, dto, user, meta);
  }

  @Get('points/:id/month')
  month(@Param('id', ParseUUIDPipe) id: string, @Query() query: TemperatureMonthQueryDto) {
    return this.log.month(id, query.month);
  }

  @Get('points/:id/export')
  @ApiProduces(XLSX_MIME)
  async exportOne(@Param('id', ParseUUIDPipe) id: string, @Query() query: TemperatureMonthQueryDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    return sendFile(res, { ...(await this.log.exportXlsx(query.month, id, user, meta)), mime: XLSX_MIME });
  }

  @Post('points/:id/readings')
  @Permissions('TEMPERATURE_ENTER')
  @ApiOperation({ summary: 'Enter a reading, also for an earlier day (marked late). 409 READING_EXISTS' })
  add(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AddReadingDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.log.addReading(id, dto, user, meta);
  }

  @Put('readings/:id')
  @Permissions('TEMPERATURE_ENTER')
  @ApiOperation({ summary: 'Correct a reading, with the reason' })
  correct(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CorrectReadingDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.log.correct(id, dto, user, meta);
  }

  @Put('readings/:id/action')
  @Permissions('TEMPERATURE_ENTER', 'EQUIPMENT_MANAGE')
  @ApiOperation({ summary: 'What was done about a reading out of the range' })
  action(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReadingActionDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.log.setAction(id, dto.action, user, meta);
  }
}
