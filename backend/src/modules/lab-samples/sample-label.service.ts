import { Injectable } from '@nestjs/common';
import { code128ModuleCount, code128Widths } from '../../common/barcode/code128';
import { createPdf, PDF_FONTS, pdfToBuffer } from '../../common/pdf/pdf.util';
import { formatDateTime } from '../../common/utils/time.util';
import { SettingsService } from '../settings/settings.service';
import { LabSampleView } from './lab-samples.service';

const MM = 72 / 25.4;
const SIZES = { '58x40': { w: 58, h: 40 }, '40x30': { w: 40, h: 30 } } as const;
export type LabelSize = keyof typeof SIZES;

/** Code 128 needs a quiet zone of 10 modules on each side to scan reliably. */
const QUIET_MODULES = 10;

/** A patient label names the person; a site label names what was sampled and its act. */
export const labelText = ({ patient, object, act, sampleType }: LabSampleView): { title: string; details: string } => {
  if (patient) {
    const birthYear = patient.birthDate ? ` · ${patient.birthDate.slice(0, 4)}` : '';
    return { title: `${patient.lastName} ${patient.firstName}`.trim(), details: `${patient.patientCode}${birthYear} · ${sampleType}` };
  }
  return { title: object?.name ?? sampleType, details: [act && `№ ${act.actNumber}`, sampleType, act?.organization].filter(Boolean).join(' · ') };
};

/** Thermal-printer labels, one per page, sized to the label roll. */
@Injectable()
export class SampleLabelService {
  constructor(private readonly settings: SettingsService) {}

  async render(samples: LabSampleView[], size: LabelSize = '58x40'): Promise<Buffer> {
    const s = await this.settings.getAll();
    const dims = SIZES[size];
    const width = dims.w * MM;
    const height = dims.h * MM;
    const pad = 1.5 * MM;
    const small = size === '40x30';
    const doc = createPdf({ size: [width, height], margin: 0, autoFirstPage: false, info: { Title: 'Namuna yorliqlari', Author: s.hospitalName } });
    for (const sample of samples) {
      doc.addPage({ size: [width, height], margin: 0 });
      const inner = width - pad * 2;
      let y = pad;
      const line = (text: string, font: string, fontSize: number) => {
        doc.font(font).fontSize(fontSize).text(text, pad, y, { width: inner, height: fontSize + 2, lineBreak: false, ellipsis: true });
        y += fontSize + 1.5;
      };
      if (!small) line(s.hospitalName, PDF_FONTS.REGULAR, 5.5);
      const { title, details } = labelText(sample);
      line(title, PDF_FONTS.BOLD, small ? 7 : 8);
      line(details, PDF_FONTS.REGULAR, small ? 5.5 : 6.5);
      line(formatDateTime(new Date(sample.receivedAt), s.timezone), PDF_FONTS.REGULAR, small ? 5.5 : 6);

      // barcode: fill the remaining height above the human-readable text
      const textSize = small ? 6.5 : 8;
      const barHeight = Math.max(6 * MM, height - y - pad - textSize - 2);
      const modules = code128ModuleCount(sample.barcode) + QUIET_MODULES * 2;
      const module = width / modules;
      let x = module * QUIET_MODULES;
      code128Widths(sample.barcode).forEach((w, i) => {
        if (i % 2 === 0) doc.rect(x, y + 1, module * w, barHeight).fill('#000000');
        x += module * w;
      });
      doc.fillColor('#000000').font(PDF_FONTS.BOLD).fontSize(textSize).text(sample.barcode, 0, y + 1 + barHeight + 1, { width, align: 'center', lineBreak: false });
    }
    return pdfToBuffer(doc);
  }
}
