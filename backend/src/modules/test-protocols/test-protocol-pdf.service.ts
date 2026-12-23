import { Injectable } from '@nestjs/common';
import * as QRCode from 'qrcode';
import { decoratePages, drawClinicHeader, drawImage, drawTable, PDF_COLOR } from '../../common/pdf/pdf-blocks';
import { createPdf, PDF_FONTS, pdfToBuffer } from '../../common/pdf/pdf.util';
import { formatDate, formatDateTime } from '../../common/utils/time.util';
import { groupVerifyCode, ResultStampService } from '../lab-results/result-stamp.service';
import { KIND_LABEL } from '../sampling-acts/domain/act-rules';
import { SettingsService } from '../settings/settings.service';
import { formatRequirement } from './domain/conformity';
import { externalLines } from '../lab-referrals/domain/referral';
import type { ProtocolValueView, TestProtocolView } from './test-protocols.service';

const MARGIN = 42;
const BOTTOM = 60;
const SIGNATURES_HEIGHT = 125;
const isoToDots = (day: string): string => day.slice(0, 10).split('-').reverse().join('.');
const joined = (...parts: (string | null | undefined)[]): string => parts.filter(Boolean).join(', ');
const person = (u: { firstName: string; lastName: string } | null): string => (u ? `${u.lastName} ${u.firstName}`.trim() : '');
const conformity = (v: ProtocolValueView): string => (v.conforms == null ? '—' : v.conforms ? 'Mos' : 'Mos emas');

/** A4 test protocol: approval block, laboratory, sample, documents and conditions, results against requirements, signatures, QR code. */
@Injectable()
export class TestProtocolPdfService {
  constructor(
    private readonly settings: SettingsService,
    private readonly stamper: ResultStampService,
  ) {}

  async render(p: TestProtocolView, verifyCode: string | null): Promise<Buffer> {
    const s = await this.settings.getAll();
    const approved = p.status === 'APPROVED';
    const title = `Sinov bayonnomasi${p.protocolNumber ? ` № ${p.protocolNumber}` : ''}`;
    const doc = createPdf({ size: 'A4', margin: MARGIN, info: { Title: title, Author: s.hospitalName } });
    const width = doc.page.width - MARGIN * 2;
    drawClinicHeader(doc, s, MARGIN, width, s.labAccreditation ? `Akkreditatsiya guvohnomasi: ${s.labAccreditation}` : undefined);

    const right = MARGIN + width / 2;
    doc.font(PDF_FONTS.BOLD).fontSize(9.5).fillColor(PDF_COLOR.text).text('TASDIQLAYMAN', right, doc.y, { width: width / 2, align: 'right' });
    doc.font(PDF_FONTS.REGULAR).fontSize(9).text(`Laboratoriya mudiri ${approved ? person(p.approvedBy) : '____________________'}`, right, doc.y + 2, { width: width / 2, align: 'right' });
    doc.text(`Imzo ______________  ${p.approvedAt ? formatDate(new Date(p.approvedAt), s.timezone) : '____.____.______'}`, right, doc.y + 6, { width: width / 2, align: 'right' });

    doc.moveDown(1);
    doc.font(PDF_FONTS.BOLD).fontSize(13).text(`SINOV BAYONNOMASI${p.protocolNumber ? ` № ${p.protocolNumber}` : ''}`, MARGIN, doc.y, { width, align: 'center' });
    if (p.revision > 1) doc.font(PDF_FONTS.REGULAR).fontSize(9).fillColor(PDF_COLOR.muted).text(`${p.revision}-tahrir, avvalgi nusxalar bekor qilingan`, MARGIN, doc.y + 1, { width, align: 'center' });
    doc.moveDown(0.6);

    const { object, act } = p.sample;
    const info: [string, string | null][] = [
      ['Buyurtmachi:', act.organization],
      ['Namuna olingan joy:', joined(act.objectName, act.address, object.samplingPoint)],
      ['Sinov obyekti:', `${object.name} (${KIND_LABEL[object.kind]})`],
      ['Namuna kodi, dalolatnoma:', `${p.sample.barcode}, № ${act.actNumber}`],
      ['Namuna olingan va qabul qilingan:', `${formatDateTime(new Date(act.sampledAt), s.timezone)}; ${formatDateTime(new Date(p.sample.receivedAt), s.timezone)}`],
      ['Ishlab chiqaruvchi:', object.manufacturer],
      ['Ishlab chiqarilgan sana, partiya:', joined(object.producedOn ? isoToDots(object.producedOn) : null, object.productionShift, object.batchNumber, object.batchSize)],
      ['Markirovka:', p.marking],
      ['Sinov obyekti bo‘yicha me’yoriy hujjat:', p.objectDocument],
      ['Sinov usullari bo‘yicha me’yoriy hujjat:', p.methodDocument],
      ['Sinov sharoiti:', p.conditions],
      ['Sinov o‘tkazilgan sana:', p.testedFrom ? [p.testedFrom, p.testedTo].filter((d, i, all) => d && all.indexOf(d) === i).map((d) => isoToDots(d!)).join(' – ') : null],
    ];
    for (const [label, value] of info) {
      if (!value) continue;
      const y = doc.y;
      doc.font(PDF_FONTS.REGULAR).fontSize(9).fillColor(PDF_COLOR.muted).text(label, MARGIN, y, { width: 190 });
      const afterLabel = doc.y;
      doc.fillColor(PDF_COLOR.text).text(value, MARGIN + 195, y, { width: width - 195 });
      doc.y = Math.max(doc.y, afterLabel) + 2;
    }
    doc.y += 6;

    drawTable(
      doc,
      MARGIN,
      [
        { header: '№', width: width * 0.06 },
        { header: 'Ko‘rsatkich nomi', width: width * 0.34 },
        { header: 'Birlik', width: width * 0.13 },
        { header: 'Me’yoriy hujjat talabi', width: width * 0.19 },
        { header: 'Natija', width: width * 0.14 },
        { header: 'Muvofiqligi', width: width * 0.14 },
      ],
      p.values.map((v, i) => ({
        cells: [String(i + 1), v.testName, v.unit ?? '', formatRequirement(v) || '—', v.value ?? '—', conformity(v)],
        bold: v.conforms === false,
      })),
      { fontSize: 9, bottom: BOTTOM },
    );
    for (const line of externalLines(p.external, new Set(p.values.filter((v) => v.value).map((v) => v.testId)))) {
      doc.y += 6;
      doc.font(PDF_FONTS.REGULAR).fontSize(9).fillColor(PDF_COLOR.text).text(line, MARGIN, doc.y, { width });
    }
    if (p.note) {
      doc.y += 8;
      doc.font(PDF_FONTS.REGULAR).fontSize(9).fillColor(PDF_COLOR.text).text(`Izoh: ${p.note}`, MARGIN, doc.y, { width });
    }
    doc.y += 6;
    doc.font(PDF_FONTS.REGULAR).fontSize(8).fillColor(PDF_COLOR.muted).text('Natijalar faqat sinovdan o‘tkazilgan namunaga tegishli.', MARGIN, doc.y, { width });

    if (doc.y + SIGNATURES_HEIGHT > doc.page.height - BOTTOM) doc.addPage();
    doc.y += 14;
    const top = doc.y;
    const signature = (role: string, name: string, at: Date | null) => {
      const y = doc.y;
      doc.font(PDF_FONTS.REGULAR).fontSize(9).fillColor(PDF_COLOR.text).text(role, MARGIN, y, { width: 125 });
      doc.text(name || '____________________', MARGIN + 130, y, { width: 125 });
      doc.text(`Imzo ____________  ${at ? formatDate(new Date(at), s.timezone) : ''}`, MARGIN + 260, y, { width: 155 });
      doc.y = Math.max(doc.y, y + 12) + 16;
    };
    signature('Laboratoriya mutaxassisi:', person(p.submittedBy ?? p.createdBy), p.submittedAt);
    signature('Laboratoriya mudiri:', approved ? person(p.approvedBy) : '', p.approvedAt);
    if (approved) drawImage(doc, s.stamp, MARGIN + 130, top + 30, [75, 75]);
    if (verifyCode) {
      const qr = await QRCode.toBuffer(this.stamper.verifyUrl(verifyCode, 'verify-protocol'), { errorCorrectionLevel: 'M', margin: 1, width: 300 });
      const x = MARGIN + width - 85;
      doc.image(qr, x, top - 6, { width: 80, height: 80 });
      doc.font(PDF_FONTS.REGULAR).fontSize(6.5).fillColor(PDF_COLOR.muted).text(groupVerifyCode(verifyCode), x - 20, top + 76, { width: 120, align: 'center' });
    }
    decoratePages(doc, MARGIN, title, approved ? null : 'TASDIQLANMAGAN');
    return pdfToBuffer(doc);
  }
}
