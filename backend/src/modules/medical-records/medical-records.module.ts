import { Module } from '@nestjs/common';
import { MedicalNotesService } from './medical-notes.service';
import { MedicalRecordsController } from './medical-records.controller';
import { NoteTemplatesService } from './note-templates.service';
import { PatientRecordService } from './patient-record.service';
import { VisitSummaryPdfService } from './visit-summary-pdf.service';

/** Medical record: the doctor's signed visit notes and the patient's history built from them. */
@Module({
  controllers: [MedicalRecordsController],
  providers: [MedicalNotesService, PatientRecordService, NoteTemplatesService, VisitSummaryPdfService],
})
export class MedicalRecordsModule {}
