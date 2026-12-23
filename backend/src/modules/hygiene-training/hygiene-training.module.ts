import { Module } from '@nestjs/common';
import { SamplingActsModule } from '../sampling-acts/sampling-acts.module';
import { CertificatePdfService } from './certificate-pdf.service';
import { HygieneGroupsService } from './hygiene-groups.service';
import { HygieneProgramsService } from './hygiene-programs.service';
import { HygieneTrainingController } from './hygiene-training.controller';

/** Hygiene training ("sanitary minimum"): programs, groups, test results and certificates. */
@Module({
  imports: [SamplingActsModule],
  controllers: [HygieneTrainingController],
  providers: [HygieneProgramsService, HygieneGroupsService, CertificatePdfService],
})
export class HygieneTrainingModule {}
