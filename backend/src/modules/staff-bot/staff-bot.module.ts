import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module';
import { LabRegistersModule } from '../lab-registers/lab-registers.module';
import { QueuesModule } from '../queues/queues.module';
import { ReagentsModule } from '../reagents/reagents.module';
import { ReportsCoreModule } from '../reports/reports-core.module';
import { StaffBotController } from './staff-bot.controller';
import { StaffBotService } from './staff-bot.service';
import { StaffLinkService } from './staff-link.service';
import { StaffSectionsService } from './staff-sections.service';

/** Telegram bot for employees (STAFF_BOT_TOKEN; off without it). */
@Module({
  imports: [QueuesModule, AppointmentsModule, ReportsCoreModule, LabRegistersModule, ReagentsModule],
  controllers: [StaffBotController],
  providers: [StaffBotService, StaffLinkService, StaffSectionsService],
})
export class StaffBotModule {}
