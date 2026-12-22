import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ReagentsModule } from '../reagents/reagents.module';
import { AnalyzerReconService } from './analyzer-recon.service';
import { AnalyzerCount, ServiceAnalyzer } from './entities/analyzer.entities';
import { ReagentControlRun, ReagentInventory, ReagentInventoryLine, LabStageStop, ReagentNorm, ReagentNormRun, ReagentNormStage, ReagentWriteoff } from './entities/reagent-control.entities';
import { LabControlController } from './lab-control.controller';
import { NormImportService } from './norm-import.service';
import { NormWatchService } from './norm-watch.service';
import { ControlRunsService } from './control-runs.service';
import { ReagentBalanceService } from './reagent-balance.service';
import { ReagentControlService } from './reagent-control.service';
import { StaffUsageService } from './staff-usage.service';
import { StageStopsService } from './stage-stops.service';

/**
 * Anti-theft controls for the lab: analyzer counters vs registered tests, reagent norms with daily deduction, the
 * usage report, two-person stock counts and approved write-offs.
 */
@Module({
  imports: [TypeOrmModule.forFeature([ServiceAnalyzer, AnalyzerCount, ReagentNorm, ReagentNormRun, ReagentInventory, ReagentInventoryLine, ReagentWriteoff, ReagentControlRun, ReagentNormStage, LabStageStop]), ReagentsModule],
  controllers: [LabControlController],
  providers: [AnalyzerReconService, ReagentControlService, ControlRunsService, ReagentBalanceService, NormWatchService, NormImportService, StaffUsageService, StageStopsService],
  exports: [ReagentControlService],
})
export class LabControlModule {}
