import { Module } from '@nestjs/common';
import { LabControlModule } from '../lab-control/lab-control.module';
import { LabReferralsController } from './lab-referrals.controller';
import { LabReferralsService } from './lab-referrals.service';
import { ReferralUsageService } from './referral-usage.service';

/** Samples sent to another laboratory. */
@Module({
  imports: [LabControlModule],
  controllers: [LabReferralsController],
  providers: [LabReferralsService, ReferralUsageService],
})
export class LabReferralsModule {}
