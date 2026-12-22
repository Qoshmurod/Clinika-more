import { Injectable } from '@nestjs/common';
import * as QRCode from 'qrcode';
import { decoratePages, drawClinicHeader, drawImage, drawTable, PDF_COLOR } from '../../common/pdf/pdf-blocks';
import { createPdf, PDF_FONTS, pdfToBuffer } from '../../common/pdf/pdf.util';
import { fullName } from '../../common/utils/person.util';
import { formatDate, formatDateTime } from '../../common/utils/time.util';
import { groupVerifyCode, ResultStampService } from '../lab-results/result-stamp.service';
import { SettingsService } from '../settings/settings.service';
import { formatReference, ResultFlag } from './domain/reference-range';
import type { LabReportView, LabReportValueView } from './lab-reports.service';

const MARGIN = 42;
const isoToDots = (day: string): string => day.slice(0, 10).split('-').reverse().join('.');
const FLAG_MARK: Record<ResultFlag, string> = { N: '', L: '↓', H: '↑', LL: '↓↓', HH: '↑↑', A: '!' };
const GENDER = { MALE: 'Erkak', FEMALE: 'Ayol' } as const;

export const formatValue = (v: Pick<LabReportValueView, 'valueNumeric' | 'valueText' | 'decimals'>): string =>
  v.valueNumeric != null ? Number(v.valueNumeric.toFixed(v.decimals)).toString() : (v.valueText ?? '—');

/**
 * A4 result sheet: clinic header, patient, value table with reference ranges and ↑ ↓ marks, conclusion, who entered
 * and who approved, the stamp, and (approved only) the verification QR code. Unapproved previews carry a watermark.
 */
@Injectable()
export class LabReportPdfService {
  constructor(
    private readonly settings: SettingsService,
    private readonly stamper: ResultStampService,
  ) {}

  async render(r: LabReportView, opts: { verifyCode: string | null; samples: string[] }): Promise<Buffer> {
    const s = await this.settings.getAll();
    const doc = createPdf({ size: 'A4', margin: MARGIN, info: { Title: r.title, Author: s.hospitalName } });
    const width = doc.page.width - MARGIN * 2;
    drawClinicHeader(doc, s, MARGIN, width);

    doc.font(PDF_FONTS.BOLD).fontSize(14).fillColor(PDF_COLOR.text).text('TAHLIL NATIJASI', MARGIN, doc.y, { width, align: 'center' });
    doc.font(PDF_FONTS.REGULAR).fontSize(10).fillColor(PDF_COLOR.muted).text(r.title, MARGIN, doc.y + 2, { width, align: 'center' });
    doc.moveDown(0.8);

    const p = r.patient;
    const info: [string, string | null][] = [
      ['Bemor:', fullName(p)],
      ['Tug‘ilgan sana:', p.birthDate ? isoToDots(p.birthDate) : null],
      ['Jinsi:', p.gender ? GENDER[p.gender] : null],
      ['Bemor kodi:', p.patientCode],
      ['Namuna:', opts.samples.length ? opts.samples.join(', ') : null],
      ['Navbat:', r.queueTicket ? `${r.queueTicket.ticketNumber} · ${isoToDots(r.queueTicket.queueDate)}` : null],
    ];
    const half = width / 2;
    let row = 0;
    const top = doc.y;
    for (const [label, value] of info) {
      if (!value) continue;
      const x = MARGIN + (row % 2) * half;
      const y = top + Math.floor(row / 2) * 15;
      doc.font(PDF_FONTS.REGULAR).fontSize(9).fillColor(PDF_COLOR.muted).text(label, x, y, { width: 85 });
      doc.font(PDF_FONTS.BOLD).fillColor(PDF_COLOR.text).text(value, x + 88, y, { width: half - 95, lineBreak: false, ellipsis: true });
      row += 1;
    }
    doc.y = top + Math.ceil(row / 2) * 15 + 8;
    doc.x = MARGIN;

    const columns = [
      { header: 'Ko‘rsatkich', width: width * 0.38 },
      { header: 'Natija', width: width * 0.17, align: 'right' as const },
      { header: '', width: width * 0.05, align: 'center' as const },
      { header: 'Birlik', width: width * 0.14 },
      { header: 'Me’yor', width: width * 0.26 },
    ];
    drawTable(
      doc,
      MARGIN,
      columns,
      r.values.map((v) => {
        const abnormal = !!v.flag && v.flag !== 'N';
        const color = !abnormal ? null : v.flag === 'L' || v.flag === 'LL' ? PDF_COLOR.low : PDF_COLOR.high;
        return {
          cells: [`${v.testName}${v.testCode ? ` (${v.testCode})` : ''}`, formatValue(v), v.flag ? FLAG_MARK[v.flag] : '', v.unit ?? '', formatReference(v.refLow, v.refHigh, v.refText, v.decimals + 1)],
          bold: abnormal,
          colors: [null, color, color, null, null],
        };
      }),
      { fontSize: 9, bottom: 70 },
    );
    if (r.values.some((v) => v.flag && v.flag !== 'N')) {
      doc.moveDown(0.3);
      doc.font(PDF_FONTS.REGULAR).fontSize(7.5).fillColor(PDF_COLOR.muted).text('↑ / ↓ me’yordan yuqori / past, ↑↑ / ↓↓ xavfli darajada, ! me’yordagi javobdan farq qiladi', MARGIN, doc.y, { width });
    }
    if (r.conclusion) {
      doc.moveDown(0.8);
      doc.font(PDF_FONTS.BOLD).fontSize(10).fillColor(PDF_COLOR.text).text('Xulosa', MARGIN, doc.y, { width });
      doc.font(PDF_FONTS.REGULAR).fontSize(9.5).text(r.conclusion, MARGIN, doc.y + 2, { width, align: 'justify' });
    }

    // signatures, stamp, QR
    doc.moveDown(1.2);
    if (doc.y + 120 > doc.page.height - MARGIN) doc.addPage();
    const sigTop = doc.y;
    const person = (u: { firstName: string; lastName: string } | null) => (u ? `${u.lastName} ${u.firstName}`.trim() : '—');
    doc.font(PDF_FONTS.REGULAR).fontSize(9).fillColor(PDF_COLOR.text);
    doc.text(`Laborant: ${person(r.submittedBy ?? r.createdBy)}`, MARGIN, sigTop, { width: width - 120 });
    doc.text(`Tasdiqladi (laboratoriya mudiri): ${r.status === 'APPROVED' ? person(r.approvedBy) : '—'}`, MARGIN, doc.y + 4, { width: width - 120 });
    doc.text(`Sana: ${r.approvedAt ? formatDateTime(new Date(r.approvedAt), s.timezone) : formatDate(new Date(), s.timezone)}`, MARGIN, doc.y + 4, { width: width - 120 });
    if (r.status === 'APPROVED') drawImage(doc, s.stamp, MARGIN + 170, sigTop + 10, [80, 80]);
    if (opts.verifyCode) {
      const url = this.stamper.verifyUrl(opts.verifyCode);
      const qr = await QRCode.toBuffer(url, { errorCorrectionLevel: 'M', margin: 1, width: 300 });
      const x = MARGIN + width - 90;
      doc.image(qr, x, sigTop, { width: 90, height: 90 });
      doc.font(PDF_FONTS.REGULAR).fontSize(6.5).fillColor(PDF_COLOR.muted).text('Haqiqiyligini tekshiring', x - 20, sigTop + 92, { width: 130, align: 'center' });
      doc.text(groupVerifyCode(opts.verifyCode), x - 20, doc.y, { width: 130, align: 'center' });
    }
    doc.y = Math.max(doc.y, sigTop + 115);
    decoratePages(doc, MARGIN, `${p.patientCode} · ${r.title.slice(0, 60)}`, r.status === 'APPROVED' ? null : 'TASDIQLANMAGAN');
    return pdfToBuffer(doc);
  }
}
