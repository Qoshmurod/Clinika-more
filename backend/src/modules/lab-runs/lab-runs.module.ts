import { Module } from '@nestjs/common';
import { LabReportsModule } from '../lab-reports/lab-reports.module';
import { LabAssaysService } from './lab-assays.service';
import { LabRunsController } from './lab-runs.controller';
import { LabRunsService } from './lab-runs.service';

/** Virology: ELISA and PCR runs with kit batch, controls and cut-off; their answers fill the patients' draft results. */
@Module({
  imports: [LabReportsModule],
  controllers: [LabRunsController],
  providers: [LabRunsService, LabAssaysService],
})
export class LabRunsModule {}
