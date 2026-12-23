import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module';
import { DayCloseModule } from '../day-close/day-close.module';
import { OrganizationContractsModule } from '../organization-contracts/organization-contracts.module';
import { PatientsModule } from '../patients/patients.module';
import { PaymentsModule } from '../payments/payments.module';
import { QueuesModule } from '../queues/queues.module';
import { RegistrationsController } from './registrations.controller';
import { RegistrationsService } from './registrations.service';

@Module({
  imports: [PatientsModule, PaymentsModule, QueuesModule, OrganizationContractsModule, DayCloseModule, AppointmentsModule],
  controllers: [RegistrationsController],
  providers: [RegistrationsService],
})
export class RegistrationsModule {}
