import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LabResultDelivery } from './entities/lab-result-delivery.entity';
import { LabResult } from './entities/lab-result.entity';
import { LabResultEvents } from './lab-result.events';
import { LabResultsController } from './lab-results.controller';
import { LabResultsService } from './lab-results.service';
import { ResultStampService } from './result-stamp.service';
import { ResultVerificationController } from './result-verification.controller';
import { LabSamplesModule } from '../lab-samples/lab-samples.module';

/** Lab / diagnostics result files given to patients (also delivered by the Telegram bot). */
@Module({
  imports: [TypeOrmModule.forFeature([LabResult, LabResultDelivery]), LabSamplesModule],
  controllers: [ResultVerificationController, LabResultsController],
  providers: [LabResultsService, LabResultEvents, ResultStampService],
  exports: [LabResultEvents, LabResultsService, ResultStampService],
})
export class LabResultsModule {}
