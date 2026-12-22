import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PatientFeedback } from './entities/patient-feedback.entity';
import { PatientFeedbackController } from './patient-feedback.controller';
import { PatientFeedbackService } from './patient-feedback.service';

/** Patient ratings (collected by the lab results bot): staff list and summary. */
@Module({
  imports: [TypeOrmModule.forFeature([PatientFeedback])],
  controllers: [PatientFeedbackController],
  providers: [PatientFeedbackService],
})
export class PatientFeedbackModule {}
