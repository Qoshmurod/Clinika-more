import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as QRCode from 'qrcode';
import { PatientContractStatus } from '../../common/constants/enums';
import { createPdf, PDF_FONTS, pdfToBuffer } from '../../common/pdf/pdf.util';
import { formatMoney, roundMoney, sumMoney } from '../../common/utils/money.util';
import { fullName } from '../../common/utils/person.util';
import { formatDate } from '../../common/utils/time.util';
import { AppConfig } from '../../config/configuration';
import { SettingsService } from '../settings/settings.service';
import { SystemSettings } from '../settings/settings.types';
import { ContractView } from './contract.presenter';
import { PaymentScope } from '../../common/permissions/payment-scope';
import { PatientContractsService } from './patient-contracts.service';

type Doc = PDFKit.PDFDocument;

const MARGIN = 50;
const COLOR = { text: '#111827', muted: '#6b7280', line: '#d1d5db', head: '#f3f4f6', watermark: '#9ca3af' } as const;
const WATERMARK: Partial<Record<PatientContractStatus, string>> = {
  [PatientContractStatus.DRAFT]: 'QORALAMA',
  [PatientContractStatus.CANCELLED]: 'BEKOR QILINGAN',
};

const isoToDots = (day: string): string => day.slice(0, 10).split('-').reverse().join('.');
const shortUrl = (url: string): string => url.replace(/^https?:\/\//, '').replace(/(\/verify-contract\/.{6}).+(.{4})$/, '$1…$2');

/** Draws a data-URL image when PDFKit supports its format (PNG / JPEG); anything else (e.g. WebP) is skipped. */
const drawImage = (doc: Doc, dataUrl: string | null, x: number, y: number, fit: [number, number]): boolean => {
  if (!dataUrl) return false;
  try {
    doc.image(dataUrl, x, y, { fit, align: 'center', valign: 'center' });
    return true;
  } catch {
    return false;
  }
};

/** Official A4 contract. DRAFT: watermark, no QR. ACTIVE / COMPLETED / CANCELLED: QR to the public verification page. */
@Injectable()
export class ContractPdfService {
  constructor(
    private readonly contracts: PatientContractsService,
    private readonly settings: SettingsService,
    private readonly config: ConfigService,
  ) {}

  verificationUrl(token: string): string {
    const base = this.config.getOrThrow<AppConfig>('app').publicAppUrl.replace(/\/+$/, '');
    return `${base}/verify-contract/${token}`;
  }

  async render(id: string, scope: PaymentScope = null): Promise<{ buffer: Buffer; filename: string }> {
    await this.contracts.assertInScope(id, scope);
    const c = await this.contracts.findOne(id);
    const s = await this.settings.getAll();
    const url = this.verificationUrl(c.verificationToken);
    const qr =
      c.status === PatientContractStatus.DRAFT ? null : await QRCode.toBuffer(url, { errorCorrectionLevel: 'M', margin: 1, width: 300 });
    const doc = createPdf({ size: 'A4', margin: MARGIN, info: { Title: `Shartnoma ${c.contractNumber}`, Author: s.hospitalName } });
    const width = doc.page.width - MARGIN * 2;

    this.header(doc, s, width);
    this.title(doc, c, s, width);
    this.parties(doc, c, s.hospitalName, width);
    this.section(doc, '1. Tibbiy xulosa', width);
    doc.font(PDF_FONTS.REGULAR).fontSize(10).fillColor(COLOR.text).text(c.diagnosis, MARGIN, doc.y, { width, align: 'justify' });
    this.section(doc, '2. Xizmatlar', width);
    this.itemsTable(doc, c, s.currency, width);
    this.section(doc, '3. To‘lov shartlari', width);
    this.paymentTerms(doc, c, width);
    if (s.contractTerms.trim()) {
      this.section(doc, '4. Umumiy shartlar', width);
      doc
        .font(PDF_FONTS.REGULAR)
        .fontSize(9.5)
        .fillColor(COLOR.text)
        .text(s.contractTerms.trim(), MARGIN, doc.y, { width, align: 'justify', paragraphGap: 4 });
    }
    this.signatures(doc, c, s, qr, url, width);
    this.decoratePages(doc, c);
    return { buffer: await pdfToBuffer(doc), filename: `shartnoma-${c.contractNumber.replace(/\//g, '-')}.pdf` };
  }

  private ensureSpace(doc: Doc, height: number): void {
    if (doc.y + height > doc.page.height - MARGIN) doc.addPage();
  }

  private section(doc: Doc, title: string, width: number): void {
    doc.moveDown(0.8);
    this.ensureSpace(doc, 40);
    doc.font(PDF_FONTS.BOLD).fontSize(11).fillColor(COLOR.text).text(title, MARGIN, doc.y, { width });
    doc.moveDown(0.3);
  }

  private header(doc: Doc, s: SystemSettings, width: number): void {
    const top = doc.y;
    const x = drawImage(doc, s.logo, MARGIN, top, [48, 48]) ? MARGIN + 60 : MARGIN;
    const textWidth = width - (x - MARGIN);
    doc.font(PDF_FONTS.BOLD).fontSize(13).fillColor(COLOR.text).text(s.hospitalName, x, top + 4, { width: textWidth });
    doc
      .font(PDF_FONTS.REGULAR)
      .fontSize(8.5)
      .fillColor(COLOR.muted)
      .text([s.address, s.phone].filter(Boolean).join(' · '), x, doc.y, { width: textWidth });
    doc.y = Math.max(doc.y, top + 52);
    doc.moveTo(MARGIN, doc.y + 4).lineTo(MARGIN + width, doc.y + 4).lineWidth(0.8).strokeColor(COLOR.line).stroke();
    doc.y += 14;
  }

  private title(doc: Doc, c: ContractView, s: SystemSettings, width: number): void {
    doc.font(PDF_FONTS.BOLD).fontSize(15).fillColor(COLOR.text).text(`SHARTNOMA № ${c.contractNumber}`, MARGIN, doc.y, { width, align: 'center' });
    const city = s.address.split(',')[0]?.trim();
    const issued = formatDate(new Date(c.activatedAt ?? c.createdAt), s.timezone);
    doc
      .font(PDF_FONTS.REGULAR)
      .fontSize(9.5)
      .fillColor(COLOR.muted)
      .text([city, issued].filter(Boolean).join('   ·   '), MARGIN, doc.y + 2, { width, align: 'center' });
    doc.moveDown(0.8);
  }

  private parties(doc: Doc, c: ContractView, hospitalName: string, width: number): void {
    const p = c.patient;
    const rows: [string, string | null][] = [
      ['Klinika:', hospitalName],
      ['Bemor (F.I.Sh.):', fullName(p)],
      ['Tug‘ilgan sana:', p.birthDate ? isoToDots(p.birthDate) : null],
      ['Pasport:', p.passport],
      ['Telefon:', p.phone],
      ['Manzil:', p.address],
      ['To‘lovchi tashkilot:', c.payerContract ? [c.payerContract.organization, c.payerContract.contractNumber].filter(Boolean).join(' · ') : null],
    ];
    for (const [label, value] of rows) {
      if (!value) continue;
      const y = doc.y;
      doc.font(PDF_FONTS.REGULAR).fontSize(9.5).fillColor(COLOR.muted).text(label, MARGIN, y, { width: 130 });
      doc.font(PDF_FONTS.BOLD).fillColor(COLOR.text).text(value, MARGIN + 135, y, { width: width - 135 });
      doc.moveDown(0.15);
    }
  }

  private itemsTable(doc: Doc, c: ContractView, currency: string, width: number): void {
    const widths = [24, width - 24 - 40 - 80 - 80 - 85, 40, 80, 80, 85];
    const aligns: ('left' | 'right')[] = ['left', 'left', 'right', 'right', 'right', 'right'];
    const header = ['№', 'Xizmat', 'Soni', 'Katalog narxi', 'Narx', 'Summa'];
    const row = (cells: string[], bold: boolean, fill?: string): void => {
      doc.font(bold ? PDF_FONTS.BOLD : PDF_FONTS.REGULAR).fontSize(9);
      const height = Math.max(...cells.map((cell, i) => doc.heightOfString(cell, { width: widths[i] - 8 }))) + 8;
      if (doc.y + height > doc.page.height - MARGIN) {
        doc.addPage();
        if (cells !== header) row(header, true, COLOR.head);
      }
      const y = doc.y;
      if (fill) doc.rect(MARGIN, y, width, height).fill(fill);
      let x = MARGIN;
      cells.forEach((cell, i) => {
        doc
          .fillColor(COLOR.text)
          .font(bold ? PDF_FONTS.BOLD : PDF_FONTS.REGULAR)
          .fontSize(9)
          .text(cell, x + 4, y + 4, { width: widths[i] - 8, align: aligns[i] });
        x += widths[i];
      });
      doc.moveTo(MARGIN, y + height).lineTo(MARGIN + width, y + height).lineWidth(0.5).strokeColor(COLOR.line).stroke();
      doc.y = y + height;
    };

    row(header, true, COLOR.head);
    c.items.forEach((item, idx) =>
      row(
        [
          String(idx + 1),
          `${item.serviceName} (${item.serviceCode})`,
          String(item.quantity),
          formatMoney(item.catalogPrice),
          formatMoney(item.price),
          formatMoney(item.amount),
        ],
        false,
      ),
    );

    const catalogTotal = sumMoney(c.items.map((i) => roundMoney(i.catalogPrice * i.quantity)));
    const discount = roundMoney(catalogTotal - c.totalAmount);
    doc.moveDown(0.5);
    const total = (label: string, value: string, bold = false): void => {
      this.ensureSpace(doc, 18);
      const y = doc.y;
      doc.font(bold ? PDF_FONTS.BOLD : PDF_FONTS.REGULAR).fontSize(bold ? 10.5 : 9.5).fillColor(COLOR.text);
      doc.text(label, MARGIN, y, { width: width - 130, align: 'right' });
      doc.text(value, MARGIN + width - 125, y, { width: 125, align: 'right' });
      doc.moveDown(0.25);
    };
    if (discount > 0) {
      total('Katalog bo‘yicha jami:', `${formatMoney(catalogTotal)} ${currency}`);
      total('Chegirma:', `−${formatMoney(discount)} ${currency}`);
    }
    total('Shartnoma summasi:', `${formatMoney(c.totalAmount)} ${currency}`, true);
  }

  private paymentTerms(doc: Doc, c: ContractView, width: number): void {
    const lines = [
      c.paymentTerms?.trim() || 'To‘lov shartnoma summasi bo‘yicha klinika kassasiga amalga oshiriladi.',
      `Qarzga xizmat ko‘rsatish: ${c.allowCredit ? 'ruxsat etilgan' : 'ruxsat etilmagan — xizmatlar to‘langan summa doirasida ko‘rsatiladi'}.`,
      `Amal qilish muddati: ${c.validUntil ? `${isoToDots(c.validUntil)} gacha` : 'muddatsiz'}.`,
    ];
    doc.font(PDF_FONTS.REGULAR).fontSize(10).fillColor(COLOR.text);
    for (const line of lines) doc.text(line, MARGIN, doc.y, { width, align: 'justify', paragraphGap: 2 });
  }

  private signatures(doc: Doc, c: ContractView, s: SystemSettings, qr: Buffer | null, url: string, width: number): void {
    doc.moveDown(1.5);
    this.ensureSpace(doc, 140);
    const top = doc.y;
    const colWidth = (width - 115) / 2;
    const block = (x: number, heading: string, name: string): void => {
      doc.font(PDF_FONTS.BOLD).fontSize(10).fillColor(COLOR.text).text(heading, x, top, { width: colWidth });
      doc.font(PDF_FONTS.REGULAR).fontSize(9.5).text(name, x, top + 16, { width: colWidth });
      doc.text('Imzo: ____________________', x, top + 72, { width: colWidth });
    };
    block(MARGIN, 'KLINIKA', s.hospitalName);
    block(MARGIN + colWidth + 10, 'BEMOR', fullName(c.patient));
    drawImage(doc, s.stamp, MARGIN + 20, top + 30, [85, 85]);
    doc.font(PDF_FONTS.REGULAR).fontSize(8.5).fillColor(COLOR.muted).text('M.O‘.', MARGIN, top + 92, { width: colWidth });
    if (qr) {
      const x = MARGIN + width - 95;
      doc.image(qr, x, top, { width: 95, height: 95 });
      doc.font(PDF_FONTS.REGULAR).fontSize(7).fillColor(COLOR.muted).text('Haqiqiyligini tekshiring:', x - 15, top + 98, { width: 125, align: 'center' });
      doc.text(shortUrl(url), x - 15, top + 108, { width: 125, align: 'center' });
    }
    doc.fillColor(COLOR.text);
    doc.x = MARGIN;
    doc.y = top + 130;
  }

  /** Watermark (draft / cancelled) and "IS-2026/0001 · 1/2" footer on every buffered page. */
  private decoratePages(doc: Doc, c: ContractView): void {
    const range = doc.bufferedPageRange();
    const label = WATERMARK[c.status];
    for (let i = range.start; i < range.start + range.count; i += 1) {
      doc.switchToPage(i);
      const { width, height } = doc.page;
      const bottomMargin = doc.page.margins.bottom;
      doc.page.margins.bottom = 0; // writing inside the bottom margin must not trigger an automatic page break
      if (label) {
        doc.save();
        doc.rotate(-35, { origin: [width / 2, height / 2] });
        doc
          .font(PDF_FONTS.BOLD)
          .fontSize(label.length > 10 ? 56 : 72)
          .fillColor(COLOR.watermark)
          .fillOpacity(0.18)
          .text(label, 0, height / 2 - 36, { width, align: 'center', lineBreak: false });
        doc.restore();
      }
      doc
        .font(PDF_FONTS.REGULAR)
        .fontSize(8)
        .fillColor(COLOR.muted)
        .fillOpacity(1)
        .text(`${c.contractNumber} · ${i - range.start + 1}/${range.count}`, MARGIN, height - 32, {
          width: width - MARGIN * 2,
          align: 'center',
          lineBreak: false,
        });
      doc.page.margins.bottom = bottomMargin;
    }
  }
}
