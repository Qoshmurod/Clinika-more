import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/constants/enums';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { BoardQueryDto, CancelTicketDto, CompleteTicketDto, MyQueueQueryDto, QueueQueryDto, TransferTicketDto } from './dto/queue.dto';
import { QueuesService } from './queues.service';

@ApiTags('Queues')
@ApiBearerAuth()
@Controller('queues')
export class QueuesController {
  constructor(private readonly queues: QueuesService) {}

  @Get()
  @Roles(Role.DOCTOR)
  @Permissions('APPOINTMENTS_VIEW', 'APPOINTMENTS_MANAGE')
  @ApiOperation({ summary: 'Tickets of a day (a doctor without APPOINTMENTS_VIEW / _MANAGE sees only their own)' })
  findAll(@Query() query: QueueQueryDto, @CurrentUser() user: AuthUser) {
    return this.queues.findAll(query, user);
  }

  @Get('my')
  @Roles(Role.DOCTOR)
  @ApiOperation({ summary: "Doctor's queue for the day" })
  my(@CurrentUser() user: AuthUser, @Query() query: MyQueueQueryDto) {
    return this.queues.my(user, query.date);
  }

  @Public()
  @Get('board')
  @ApiOperation({ summary: 'Public queue display data of a branch (no personal information); `branch` may be omitted while there is only one' })
  board(@Query() query: BoardQueryDto) {
    return this.queues.publicBoard(query);
  }

  @Get('leftover')
  @Permissions('APPOINTMENTS_MANAGE')
  @ApiOperation({ summary: 'Unfinished (paid, not seen) tickets of the previous days' })
  leftover() {
    return this.queues.leftovers();
  }

  @Get(':id')
  @Roles(Role.DOCTOR)
  @Permissions('APPOINTMENTS_VIEW', 'APPOINTMENTS_MANAGE')
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.queues.findOne(id, user);
  }

  @Post(':id/call')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.DOCTOR)
  @Permissions('APPOINTMENTS_MANAGE')
  @ApiOperation({ summary: '"Bemorni chaqirish" — shows ticket + room on the display and announces it' })
  call(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.queues.call(id, user, meta);
  }

  @Post(':id/start')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.DOCTOR, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Start the visit — the doctor of the ticket or the super admin only (not APPOINTMENTS_MANAGE)' })
  start(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.queues.start(id, user, meta);
  }

  @Post(':id/complete')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.DOCTOR, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Complete the visit — the doctor of the ticket or the super admin only (not APPOINTMENTS_MANAGE)' })
  complete(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CompleteTicketDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.queues.complete(id, user, meta, dto);
  }

  @Post(':id/skip')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.DOCTOR)
  @Permissions('APPOINTMENTS_MANAGE')
  skip(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.queues.skip(id, user, meta);
  }

  @Post(':id/requeue')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.DOCTOR)
  @Permissions('APPOINTMENTS_MANAGE')
  requeue(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.queues.requeue(id, user, meta);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @Permissions('APPOINTMENTS_MANAGE')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelTicketDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.queues.cancel(id, user, meta, dto.reason);
  }

  @Post(':id/restore')
  @HttpCode(HttpStatus.OK)
  @Permissions('QUEUE_RESTORE')
  @ApiOperation({ summary: 'Restore a cancelled ticket back to the waiting queue (QUEUE_RESTORE holders only)' })
  restore(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.queues.restore(id, user, meta);
  }

  @Post(':id/move-to-today')
  @HttpCode(HttpStatus.OK)
  @Permissions('APPOINTMENTS_MANAGE')
  @ApiOperation({ summary: "Move an unfinished ticket of a previous day to today's queue (payment stays on its day)" })
  moveToToday(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.queues.moveToToday(id, user, meta);
  }

  @Post(':id/transfer')
  @HttpCode(HttpStatus.OK)
  @Permissions('APPOINTMENTS_MANAGE')
  transfer(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransferTicketDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.queues.transfer(id, user, meta, dto.doctorId);
  }
}
