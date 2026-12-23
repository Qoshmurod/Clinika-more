import { Module } from '@nestjs/common';
import { LabCriticalService } from './lab-critical.service';
import { LabFindingsService } from './lab-findings.service';
import { LabJournalsService } from './lab-journals.service';
import { LabCriticalController, LabFindingsController, LabJournalsController } from './lab-registers.controller';
import { LabStatisticsService } from './lab-statistics.service';

/** Laboratory registers: critical results, positive findings with their notifications, registration journals, yearly statistics. */
@Module({
  controllers: [LabCriticalController, LabFindingsController, LabJournalsController],
  providers: [LabCriticalService, LabFindingsService, LabJournalsService, LabStatisticsService],
  exports: [LabCriticalService, LabFindingsService],
})
export class LabRegistersModule {}
