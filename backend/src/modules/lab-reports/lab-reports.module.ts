import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LabResultsModule } from '../lab-results/lab-results.module';
import { LabReportValue } from './entities/lab-report-value.entity';
import { LabReport } from './entities/lab-report.entity';
import { LabTestRange } from './entities/lab-test-range.entity';
import { LabTest } from './entities/lab-test.entity';
import { ServiceLabTest } from './entities/service-lab-test.entity';
import { LabReportPdfService } from './lab-report-pdf.service';
import { LabReportsController } from './lab-reports.controller';
import { LabReportsService } from './lab-reports.service';
import { LabTestsController } from './lab-tests.controller';
import { LabTestsService } from './lab-tests.service';
import { LabWorkloadService } from './lab-workload.service';

/** Structured lab results: indicator catalog with reference ranges, entry, two-step approval, PDF with QR, dynamics. */
@Module({
  imports: [TypeOrmModule.forFeature([LabTest, LabTestRange, ServiceLabTest, LabReport, LabReportValue]), LabResultsModule],
  controllers: [LabTestsController, LabReportsController],
  providers: [LabTestsService, LabReportsService, LabReportPdfService, LabWorkloadService],
  exports: [LabTestsService],
})
export class LabReportsModule {}
