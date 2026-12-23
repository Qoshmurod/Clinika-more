import { Injectable } from '@nestjs/common';
import { drawClinicHeader, drawImage, PDF_COLOR } from '../../common/pdf/pdf-blocks';
import { createPdf, PDF_FONTS, pdfToBuffer } from '../../common/pdf/pdf.util';
import { SettingsService } from '../settings/settings.service';
import type { GroupView, ParticipantView } from './hygiene-groups.service';

const MARGIN = 40;
const isoToDots = (day: string): string => day.split('-').reverse().join('.');

/** Certificates, one A5 landscape page per person. Title and wording come from the program: no official form is assumed. */
@Injectable()
export class CertificatePdfService {
  constructor(private readonly settings: SettingsService) {}

  async render(group: GroupView, people: ParticipantView[]): Promise<Buffer> {
    const s = await this.settings.getAll();
    const doc = createPdf({ size: 'A5', layout: 'landscape', margin: MARGIN, info: { Title: group.certificateTitle!, Author: s.hospitalName } });
    const width = doc.page.width - MARGIN * 2;
    const approver = group.approvedBy ? `${group.approvedBy.lastName} ${group.approvedBy.firstName}`.trim() : '';
    for (const [i, p] of people.entries()) {
      if (i) doc.addPage();
      drawClinicHeader(doc, s, MARGIN, width);
      doc.font(PDF_FONTS.BOLD).fontSize(15).fillColor(PDF_COLOR.text).text(group.certificateTitle!, MARGIN, doc.y + 2, { width, align: 'center' });
      doc.fontSize(11).text(`№ ${p.certificateNumber}`, MARGIN, doc.y + 2, { width, align: 'center' });
      doc.fontSize(14).text(p.fullName, MARGIN, doc.y + 8, { width, align: 'center' });
      doc.y += 8;
      const rows: [string, string | null][] = [
        ['Tug‘ilgan sana:', p.birthDate && isoToDots(p.birthDate)],
        ['Lavozimi:', p.job],
        ['Ish joyi:', group.organization],
        ['O‘quv dasturi:', [group.programName, group.hours ? `${group.hours} soat` : null].filter(Boolean).join(', ')],
        ['O‘qish sanasi:', [...new Set([group.startsOn, group.endsOn])].map(isoToDots).join(' – ')],
        ['Berilgan sana:', isoToDots(p.issuedOn!)],
        ['Amal qilish muddati:', p.validUntil && `${isoToDots(p.validUntil)} gacha`],
      ];
      for (const [label, value] of rows) {
        if (!value) continue;
        const y = doc.y;
        doc.font(PDF_FONTS.REGULAR).fontSize(9).fillColor(PDF_COLOR.muted).text(label, MARGIN, y, { width: 130 });
        doc.fillColor(PDF_COLOR.text).text(value, MARGIN + 135, y, { width: width - 135 });
        doc.y += 2;
      }
      const y = doc.page.height - MARGIN - 30;
      if (group.certificateText) {
        const height = y - 12 - (doc.y + 5);
        let size = 9;
        doc.font(PDF_FONTS.REGULAR).fontSize(size);
        while (size > 5 && doc.heightOfString(group.certificateText, { width }) > height) doc.fontSize((size -= 0.5));
        doc.text(group.certificateText, MARGIN, doc.y + 5, { width });
      }
      drawImage(doc, s.stamp, MARGIN + width / 2 - 32, y - 38, [65, 65]);
      doc.font(PDF_FONTS.REGULAR).fontSize(9).fillColor(PDF_COLOR.text).text(`O‘qituvchi: ${group.trainerName}`, MARGIN, y, { width: width / 2 - 40 });
      doc.text(`Tasdiqladi: ${approver}`, MARGIN + width / 2 + 40, y, { width: width / 2 - 40, align: 'right' });
    }
    return pdfToBuffer(doc);
  }
}
