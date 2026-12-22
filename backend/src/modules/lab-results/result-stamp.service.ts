import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'crypto';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import * as QRCode from 'qrcode';
import { AppConfig } from '../../config/configuration';
import { createPdf, PDF_FONTS, pdfToBuffer } from '../../common/pdf/pdf.util';

/** 16 hex characters (64 bits): unguessable, short enough to type from the paper. */
export const newVerifyCode = (): string => randomBytes(8).toString('hex').toUpperCase();

/** "ABCD-EF01-2345-6789" for print; the check accepts it with or without the dashes, any case. */
export const groupVerifyCode = (code: string): string => code.match(/.{1,4}/g)?.join('-') ?? code;
export const normalizeVerifyCode = (raw: string): string | null => {
  const code = raw.replace(/[\s-]/g, '').toUpperCase();
  return /^[0-9A-F]{16}$/.test(code) ? code : null;
};

export interface ResultFileData {
  name: string;
  mime: string;
  data: Buffer;
}

const QR_PT = 54;
const A4 = { width: 595.28, height: 841.89 };

/**
 * Puts the verification QR code on a result file when it is handed out (staff download, Telegram bot). The stored
 * file stays as uploaded. PDFs get the code in the bottom-right corner of every page; JPEG / PNG photos are placed on an
 * A4 PDF page with the code under them (WebP photos go out unchanged). A file that cannot be read is handed out unchanged (and logged).
 */
@Injectable()
export class ResultStampService {
  private readonly logger = new Logger(ResultStampService.name);

  constructor(private readonly config: ConfigService) {}

  verifyUrl(code: string, page: 'verify-result' | 'verify-protocol' = 'verify-result'): string {
    const base = this.config.getOrThrow<AppConfig>('app').publicAppUrl.replace(/\/+$/, '');
    return `${base}/${page}/${code}`;
  }

  async stamp(file: ResultFileData, code: string): Promise<ResultFileData> {
    const url = this.verifyUrl(code);
    try {
      const qr = await QRCode.toBuffer(url, { errorCorrectionLevel: 'M', margin: 1, width: 240 });
      if (file.mime === 'application/pdf') return { ...file, data: await this.stampPdf(file.data, qr, code) };
      if (file.mime === 'image/jpeg' || file.mime === 'image/png') {
        const name = file.name.replace(/\.[^.]+$/, '') + '.pdf';
        return { name, mime: 'application/pdf', data: await this.imageToPdf(file, qr, code, url) };
      }
    } catch (e) {
      this.logger.warn(`Result file not stamped (${file.mime}): ${(e as Error).message}`);
    }
    return file;
  }

  private async stampPdf(data: Buffer, qr: Buffer, code: string): Promise<Buffer> {
    const pdf = await PDFDocument.load(data, { ignoreEncryption: true, updateMetadata: false });
    const image = await pdf.embedPng(qr);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const label = `Tekshirish kodi: ${groupVerifyCode(code)}`;
    for (const page of pdf.getPages()) {
      const { width, height } = page.getSize();
      // small pages (labels, receipts) get a proportionally smaller code
      const qrSize = Math.min(QR_PT, width * 0.2, height * 0.2);
      const margin = Math.min(14, width * 0.04);
      const textSize = Math.max(3.5, qrSize / 10);
      const textWidth = font.widthOfTextAtSize(label, textSize);
      const boxWidth = Math.max(qrSize, textWidth) + 6;
      const x = width - margin - boxWidth;
      const y = margin;
      page.drawRectangle({ x, y, width: boxWidth, height: qrSize + textSize + 8, color: rgb(1, 1, 1), opacity: 0.92 });
      page.drawImage(image, { x: x + (boxWidth - qrSize) / 2, y: y + textSize + 5, width: qrSize, height: qrSize });
      page.drawText(label, { x: x + (boxWidth - textWidth) / 2, y: y + 3, size: textSize, font, color: rgb(0.15, 0.15, 0.15) });
    }
    return Buffer.from(await pdf.save());
  }

  private async imageToPdf(file: ResultFileData, qr: Buffer, code: string, url: string): Promise<Buffer> {
    const margin = 28;
    const doc = createPdf({ size: 'A4', margin, info: { Title: file.name } });
    const footer = QR_PT + 10;
    doc.image(file.data, margin, margin, { fit: [A4.width - margin * 2, A4.height - margin * 2 - footer], align: 'center', valign: 'center' });
    const y = A4.height - margin - QR_PT;
    doc.image(qr, A4.width - margin - QR_PT, y, { width: QR_PT, height: QR_PT });
    doc
      .font(PDF_FONTS.REGULAR)
      .fontSize(7.5)
      .fillColor('#333333')
      .text(`Natijani tekshirish: ${url}`, margin, y + 14, { width: A4.width - margin * 2 - QR_PT - 10, lineBreak: true })
      .text(`Tekshirish kodi: ${groupVerifyCode(code)}`, margin, y + 34, { width: A4.width - margin * 2 - QR_PT - 10 });
    return pdfToBuffer(doc);
  }
}
