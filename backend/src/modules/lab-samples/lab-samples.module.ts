import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LabSample } from './entities/lab-sample.entity';
import { LabSamplesController } from './lab-samples.controller';
import { LabSamplesService } from './lab-samples.service';
import { SampleEvents } from './sample.events';
import { SampleLabelService } from './sample-label.service';

/** Lab samples: barcode labels, status flow, turnaround, rejection log (the bot asks the patient for a new sample). */
@Module({
  imports: [TypeOrmModule.forFeature([LabSample])],
  controllers: [LabSamplesController],
  providers: [LabSamplesService, SampleLabelService, SampleEvents],
  exports: [LabSamplesService, SampleEvents],
})
export class LabSamplesModule {}
