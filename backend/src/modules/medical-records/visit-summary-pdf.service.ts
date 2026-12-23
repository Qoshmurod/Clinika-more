import { Injectable } from '@nestjs/common';
import { decoratePages, drawClinicHeader, PDF_COLOR } from '../../common/pdf/pdf-blocks';
import { createPdf, PDF_FONTS, pdfToBuffer } from '../../common/pdf/pdf.util';
import { fullName } from '../../common/utils/person.util';
import { formatDateTime } from '../../common/utils/time.util';
import { Patient } from '../patients/entities/patient.entity';
import { SettingsService } from '../settings/settings.service';
import type { NoteView } from './medical-notes.service';
import type { RecordEntry } from './patient-record.service';

const MARGIN = 48;
const LABEL_WIDTH = 120;
const isoToDots = (day: string): string => day.slice(0, 10).split('-').reverse().join('.');

/** A signed visit note for the patient to take along. The clinic's own layout: it follows no official form. */
@Injectable()
export class VisitSummaryPdfService {
  constructor(private readonly settings: SettingsService) {}

  async render(patient: Patient, entry: RecordEntry, note: NoteView): Promise<Buffer> {
    const s = await this.settings.getAll();
    const tz = await this.settings.getTimezone();
    const doc = createPdf({ size: 'A4', margins: { top: MARGIN, left: MARGIN, right: MARGIN, bottom: 60 }, info: { Title: 'Shifokor ko‘rigi xulosasi', Author: s.hospitalName } });
    const width = doc.page.width - MARGIN * 2;
    drawClinicHeader(doc, s, MARGIN, width);
    doc.font(PDF_FONTS.BOLD).fontSize(14).fillColor(PDF_COLOR.text).text('Shifokor ko‘rigi xulosasi', MARGIN, doc.y + 2, { width, align: 'center' });
    doc.y += 10;
    const rows: [string, string | null][] = [
      ['Bemor:', `${fullName(patient)} (${patient.patientCode})`],
      ['Tug‘ilgan sana:', patient.birthDate ? isoToDots(patient.birthDate) : null],
      ['Ko‘rik vaqti:', formatDateTime(entry.startedAt, tz)],
      ['Shifokor:', [entry.doctor.name, entry.doctor.specialty].filter(Boolean).join(', ')],
      ['Bo‘lim:', entry.department?.name ?? null],
    ];
    for (const [label, value] of rows) {
      if (!value) continue;
      const y = doc.y;
      doc.font(PDF_FONTS.REGULAR).fontSize(9.5).fillColor(PDF_COLOR.muted).text(label, MARGIN, y, { width: LABEL_WIDTH });
      doc.fillColor(PDF_COLOR.text).text(value, MARGIN + LABEL_WIDTH, y, { width: width - LABEL_WIDTH });
      doc.y += 3;
    }
    const sections: [string, string | null][] = [
      ['Shikoyat', note.complaint],
      ['Kasallik tarixi', note.anamnesis],
      ['Ko‘rik natijasi', note.findings],
      ['Tashxis', [note.diagnosisCode, note.diagnosis].filter(Boolean).join(' — ')],
      ['Tavsiyalar', note.recommendations],
      ...note.addenda.map((a): [string, string] => [`Qo‘shimcha (${a.author}, ${formatDateTime(a.createdAt, tz)})`, a.text]),
    ];
    for (const [title, text] of sections) {
      if (!text) continue;
      // A heading must not stay alone at the foot of a page.
      if (doc.y + 48 > doc.page.height - 60) doc.addPage();
      doc.font(PDF_FONTS.BOLD).fontSize(10.5).fillColor(PDF_COLOR.text).text(title, MARGIN, doc.y + 10, { width });
      doc.font(PDF_FONTS.REGULAR).fontSize(10).text(text, MARGIN, doc.y + 2, { width });
    }
    if (doc.y + 70 > doc.page.height - 60) doc.addPage();
    const y = doc.y + 30;
    doc.fontSize(9.5).text(`Shifokor: ${note.signedBy ?? entry.doctor.name}`, MARGIN, y, { width: width * 0.6 });
    doc.text('Imzo: ____________________', MARGIN + width * 0.6, y, { width: width * 0.4, align: 'right' });
    doc.fontSize(8).fillColor(PDF_COLOR.muted).text(`Dasturda tasdiqlangan: ${formatDateTime(note.signedAt!, tz)}`, MARGIN, doc.y + 6, { width });
    decoratePages(doc, MARGIN, patient.patientCode, null);
    return pdfToBuffer(doc);
  }
}
