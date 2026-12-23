import { Module } from '@nestjs/common';
import { AppointmentEvents } from './appointment.events';
import { AppointmentsWatchService } from './appointments-watch.service';
import { AppointmentsController } from './appointments.controller';
import { AppointmentsService } from './appointments.service';
import { BookingCalendarService } from './booking-calendar.service';
import { BookingSettingsService } from './booking-settings.service';
import { PatientBookingService } from './patient-booking.service';

/** Advance booking of doctors. A booking turns into a queue ticket at checkout (registrations module). */
@Module({
  controllers: [AppointmentsController],
  providers: [AppointmentsService, BookingCalendarService, BookingSettingsService, PatientBookingService, AppointmentEvents, AppointmentsWatchService],
  exports: [AppointmentsService, PatientBookingService, BookingCalendarService, AppointmentEvents],
})
export class AppointmentsModule {}
