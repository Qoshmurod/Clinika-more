import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/constants/enums';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { AppointmentsService } from './appointments.service';
import { BookingCalendarService } from './booking-calendar.service';
import { BookingSettingsService } from './booking-settings.service';
import {
  AppointmentQueryDto,
  BookingSettingsDto,
  CancelAppointmentDto,
  CreateAppointmentDto,
  MoveAppointmentDto,
  ScheduleExceptionDto,
  SlotQueryDto,
  SpecialDayParam,
} from './dto/appointment.dto';

@ApiTags('Appointments')
@ApiBearerAuth()
@Permissions('APPOINTMENTS_MANAGE')
@Controller('appointments')
export class AppointmentsController {
  constructor(
    private readonly appointments: AppointmentsService,
    private readonly calendar: BookingCalendarService,
    private readonly booking: BookingSettingsService,
  ) {}

  @Get()
  @Roles(Role.DOCTOR)
  @Permissions('APPOINTMENTS_VIEW', 'APPOINTMENTS_MANAGE')
  @ApiOperation({ summary: 'Bookings by time (a doctor without APPOINTMENTS_VIEW / _MANAGE sees only their own)' })
  findAll(@Query() query: AppointmentQueryDto, @CurrentUser() user: AuthUser) {
    return this.appointments.findAll(query, user);
  }

  @Get('doctors')
  @Permissions('APPOINTMENTS_VIEW', 'APPOINTMENTS_MANAGE')
  @ApiOperation({ summary: 'Doctors who can be booked, with their services' })
  doctors() {
    return this.calendar.doctors();
  }

  @Get('slots')
  @ApiOperation({ summary: "A doctor's free times on a day" })
  async slots(@Query() q: SlotQueryDto) {
    const [day] = await this.calendar.freeDays(q.doctorId, q.date, 1, { serviceId: q.serviceId, exceptId: q.exceptId });
    return day;
  }

  @Get('settings/:doctorId')
  @Permissions('DOCTORS_MANAGE')
  settings(@Param('doctorId', ParseUUIDPipe) doctorId: string) {
    return this.booking.get(doctorId);
  }

  @Put('settings/:doctorId')
  @Permissions('DOCTORS_MANAGE')
  saveSettings(@Param('doctorId', ParseUUIDPipe) doctorId: string, @Body() dto: BookingSettingsDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.booking.save(doctorId, dto, user, meta);
  }

  @Put('settings/:doctorId/days')
  @Permissions('DOCTORS_MANAGE')
  @ApiOperation({ summary: 'Day off (no hours) or a day with other hours; `affected` = bookings that no longer fit' })
  setDay(@Param('doctorId', ParseUUIDPipe) doctorId: string, @Body() dto: ScheduleExceptionDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.booking.setException(doctorId, dto, user, meta);
  }

  @Delete('settings/:doctorId/days/:day')
  @Permissions('DOCTORS_MANAGE')
  removeDay(@Param() { doctorId, day }: SpecialDayParam, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.booking.removeException(doctorId, day, user, meta);
  }

  @Get(':id')
  @Permissions('APPOINTMENTS_VIEW', 'APPOINTMENTS_MANAGE')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.appointments.findOne(id);
  }

  @Post()
  @ApiOperation({ summary: 'Book a free slot for a patient or a caller (409 SLOT_TAKEN)' })
  create(@Body() dto: CreateAppointmentDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.appointments.create(dto, user, meta);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Move to another time / doctor / service, or change the note' })
  move(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MoveAppointmentDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.appointments.move(id, dto, user, meta);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelAppointmentDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.appointments.cancel(id, dto.reason ?? null, user, meta);
  }

  @Post(':id/no-show')
  @HttpCode(HttpStatus.OK)
  noShow(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.appointments.noShow(id, user, meta);
  }
}
