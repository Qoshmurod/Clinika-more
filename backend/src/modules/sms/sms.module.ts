import { Module } from '@nestjs/common';
import { LabResultsModule } from '../lab-results/lab-results.module';
import { EskizClient } from './eskiz.client';
import { SmsController } from './sms.controller';
import { SmsService } from './sms.service';

/** SMS to patients through Eskiz. Off until its settings are in the server environment (docs/sms.md). */
@Module({
  imports: [LabResultsModule],
  controllers: [SmsController],
  providers: [EskizClient, SmsService],
})
export class SmsModule {}
