import { Module } from '@nestjs/common';
import { LabDisposalsController } from './lab-disposals.controller';
import { LabDisposalsService } from './lab-disposals.service';

/** Log of samples and cultures made harmless. */
@Module({
  controllers: [LabDisposalsController],
  providers: [LabDisposalsService],
})
export class LabDisposalsModule {}
