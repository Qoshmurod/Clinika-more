import { Module } from '@nestjs/common';
import { LabSamplesModule } from '../lab-samples/lab-samples.module';
import { SamplingActPdfService } from './sampling-act-pdf.service';
import { SamplingActsController } from './sampling-acts.controller';
import { SamplingActsService } from './sampling-acts.service';

/** Samples taken at an organization's site: the act, its samples (barcodes and statuses come from lab-samples), the printout. */
@Module({
  imports: [LabSamplesModule],
  controllers: [SamplingActsController],
  providers: [SamplingActsService, SamplingActPdfService],
  exports: [SamplingActsService],
})
export class SamplingActsModule {}
