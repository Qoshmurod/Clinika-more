import { Injectable } from '@nestjs/common';
import { decoratePages, drawClinicHeader, drawTable, PDF_COLOR } from '../../common/pdf/pdf-blocks';
import { createPdf, PDF_FONTS, pdfToBuffer } from '../../common/pdf/pdf.util';
import { formatDateTime } from '../../common/utils/time.util';
import { SettingsService } from '../settings/settings.service';
import { KIND_LABEL } from './domain/act-rules';
import type { SamplingActView } from './sampling-acts.service';

const MARGIN = 32;
const BOTTOM = 50;
const SIGNATURES_HEIGHT = 75;
const isoToDots = (day: string): string => day.slice(0, 10).split('-').reverse().join('.');
const joined = (...parts: (string | null)[]): string => parts.filter(Boolean).join(', ');

/** A4 landscape sampling act: site, times and conditions, the sample table, and two signature lines. */
@Injectable()
export class SamplingActPdfService {
  constructor(private readonly settings: SettingsService) {}

  async render(act: SamplingActView): Promise<Buffer> {
    const s = await this.settings.getAll();
    const doc = createPdf({ size: 'A4', layout: 'landscape', margin: MARGIN, info: { Title: `Namuna olish dalolatnomasi ${act.actNumber}`, Author: s.hospitalName } });
    const width = doc.page.width - MARGIN * 2;
    drawClinicHeader(doc, s, MARGIN, width);
    doc.font(PDF_FONTS.BOLD).fontSize(13).fillColor(PDF_COLOR.text).text(`NAMUNA OLISH DALOLATNOMASI № ${act.actNumber}`, MARGIN, doc.y, { width, align: 'center' });
    doc.moveDown(0.6);

    const info: [string, string | null][] = [
      ['Tashkilot:', joined(act.organization, act.contract ? `shartnoma № ${act.contract.contractNumber}` : null)],
      ['Obyekt nomi va manzili:', joined(act.objectName, act.address)],
      ['Namuna olingan vaqt:', formatDateTime(new Date(act.sampledAt), s.timezone)],
      ['Yetkazilgan vaqt:', formatDateTime(new Date(act.deliveredAt), s.timezone)],
      ['Tashish va saqlash sharoiti:', act.conditions],
      ['Namuna olish sababi:', act.reason],
      ['Qo‘shimcha ma’lumot:', act.note],
    ];
    for (const [label, value] of info) {
      const y = doc.y;
      doc.font(PDF_FONTS.REGULAR).fontSize(9).fillColor(PDF_COLOR.muted).text(label, MARGIN, y, { width: 150 });
      doc.font(PDF_FONTS.REGULAR).fillColor(PDF_COLOR.text).text(value || '—', MARGIN + 155, y, { width: width - 155 });
      doc.y += 2;
    }
    doc.y += 6;

    const columns: [string, number][] = [
      ['№', 0.03],
      ['Shtrix-kod', 0.085],
      ['Namuna nomi va turi', 0.14],
      ['Ishlab chiqaruvchi', 0.1],
      ['Ishlab chiqarilgan sana, smena', 0.09],
      ['Partiya hajmi va raqami', 0.09],
      ['Og‘irligi yoki hajmi', 0.07],
      ['Mahsulot hujjati №', 0.075],
      ['Idish va qadoq', 0.08],
      ['Me’yoriy hujjat', 0.09],
      ['Tekshirish maqsadi', 0.07],
      ['Izoh', 0.08],
    ];
    drawTable(
      doc,
      MARGIN,
      columns.map(([header, share]) => ({ header, width: width * share })),
      act.samples.map((x) => ({
        cells: [
          String(x.position),
          x.barcode,
          `${joined(x.name, x.samplingPoint)} (${KIND_LABEL[x.kind]})`,
          x.manufacturer ?? '',
          joined(x.producedOn ? isoToDots(x.producedOn) : null, x.productionShift),
          joined(x.batchSize, x.batchNumber),
          x.amount ?? '',
          x.documentNumber ?? '',
          x.packaging ?? '',
          x.normativeDocument ?? '',
          x.purpose ?? '',
          joined(x.note, x.status === 'REJECTED' ? `Rad etildi: ${x.rejectReason ?? ''}` : null),
        ],
      })),
      { fontSize: 7, bottom: BOTTOM },
    );

    if (doc.y + SIGNATURES_HEIGHT > doc.page.height - BOTTOM) doc.addPage();
    doc.y += 16;
    const signature = (role: string, name: string | null, position: string | null) => {
      const y = doc.y;
      doc.font(PDF_FONTS.REGULAR).fontSize(9).fillColor(PDF_COLOR.text).text(role, MARGIN, y, { width: 150 });
      doc.text(joined(position, name) || '________________________________', MARGIN + 155, y, { width: 360 });
      doc.text('Imzo: ____________________', MARGIN + 530, y, { width: width - 530 });
      doc.y = Math.max(doc.y, y + 12) + 12;
    };
    signature('Namuna oldi:', act.samplerName, act.samplerPosition);
    signature('Obyekt vakili:', act.representativeName, act.representativePosition);
    decoratePages(doc, MARGIN, `Dalolatnoma № ${act.actNumber}`, null);
    return pdfToBuffer(doc);
  }
}
