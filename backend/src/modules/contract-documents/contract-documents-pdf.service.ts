import { Injectable } from '@nestjs/common';
import { decoratePages, Doc, drawClinicHeader, drawImage, drawTable, PDF_COLOR } from '../../common/pdf/pdf-blocks';
import { createPdf, PDF_FONTS, pdfToBuffer } from '../../common/pdf/pdf.util';
import { formatMoney } from '../../common/utils/money.util';
import { moneyInUzWords } from '../../common/utils/number-words';
import { SettingsService } from '../settings/settings.service';
import { SystemSettings } from '../settings/settings.types';
import { ContractHead, MonthStatement, Reconciliation } from './contract-documents.service';
import { documentNumber, monthLabel, vatOf } from './domain/statement';

const MARGIN = 40;
const dots = (day: string): string => day.slice(0, 10).split('-').reverse().join('.');
const UNIT: Record<string, string> = { M2: 'm²', OCHKO: 'ochko' };
const unitLabel = (unit: string | null): string => (unit ? (UNIT[unit] ?? unit) : 'xizmat');
const qty = (n: number): string => Number(n.toFixed(3)).toString();
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Printable organization documents. Not e-invoices: the clinic signs, stamps and sends them itself. */
@Injectable()
export class ContractDocumentsPdfService {
  constructor(private readonly settings: SettingsService) {}

  private async begin(title: string): Promise<{ doc: Doc; s: SystemSettings; width: number }> {
    const s = await this.settings.getAll();
    const doc = createPdf({ size: 'A4', margin: MARGIN, autoFirstPage: false, info: { Title: title, Author: s.requisites.legalName || s.hospitalName } });
    return { doc, s, width: 595.28 - MARGIN * 2 };
  }

  private newPage(doc: Doc, s: SystemSettings, width: number): void {
    doc.addPage({ size: 'A4', margin: MARGIN });
    drawClinicHeader(doc, s, MARGIN, width, s.requisites.taxId ? `STIR: ${s.requisites.taxId}` : undefined);
  }

  private title(doc: Doc, width: number, text: string, sub: string): void {
    doc.font(PDF_FONTS.BOLD).fontSize(12.5).fillColor(PDF_COLOR.text).text(text, MARGIN, doc.y, { width, align: 'center' });
    doc.font(PDF_FONTS.REGULAR).fontSize(9.5).fillColor(PDF_COLOR.muted).text(sub, MARGIN, doc.y + 2, { width, align: 'center' });
    doc.fillColor(PDF_COLOR.text);
    doc.moveDown(0.8);
  }

  private clinicName(s: SystemSettings): string {
    return s.requisites.legalName || s.hospitalName;
  }

  private signatures(doc: Doc, s: SystemSettings, width: number, left: { heading: string; name: string; role: string }, right: { heading: string; name: string; role: string }, stamp: boolean): void {
    doc.moveDown(1.5);
    if (doc.y + 110 > doc.page.height - MARGIN) doc.addPage({ size: 'A4', margin: MARGIN });
    const top = doc.y;
    const col = (width - 20) / 2;
    let bottom = top;
    const block = (x: number, b: { heading: string; name: string; role: string }) => {
      doc.font(PDF_FONTS.BOLD).fontSize(9.5).fillColor(PDF_COLOR.text).text(b.heading, x, top, { width: col });
      doc.font(PDF_FONTS.REGULAR).fontSize(9).text(b.name, x, doc.y + 2, { width: col });
      const lineY = Math.max(doc.y + 30, top + 58);
      doc.text(`${b.role}: ____________________`, x, lineY, { width: col });
      doc.fontSize(8).fillColor(PDF_COLOR.muted).text('M.O‘.', x, doc.y + 4, { width: col });
      doc.fillColor(PDF_COLOR.text);
      bottom = Math.max(bottom, doc.y);
    };
    block(MARGIN, left);
    block(MARGIN + col + 20, right);
    if (stamp) drawImage(doc, s.stamp, MARGIN + 90, top + 26, [75, 75]);
    doc.y = Math.max(bottom + 10, top + 100);
    doc.x = MARGIN;
  }

  private partyLines(name: string, r: { taxId?: string | null; address?: string | null; bankName?: string | null; bankAccount?: string | null; bankMfo?: string | null } | null): string {
    return [
      name,
      r?.address ? `Manzil: ${r.address}` : null,
      r?.taxId ? `STIR: ${r.taxId}` : null,
      r?.bankAccount ? `H/r: ${r.bankAccount}` : null,
      r?.bankName ? `Bank: ${r.bankName}${r.bankMfo ? `, MFO: ${r.bankMfo}` : ''}` : null,
    ]
      .filter(Boolean)
      .join('\n');
  }

  private act(doc: Doc, s: SystemSettings, width: number, st: MonthStatement): void {
    this.newPage(doc, s, width);
    const c = st.contract;
    this.title(doc, width, 'BAJARILGAN ISHLAR (KO‘RSATILGAN XIZMATLAR) DALOLATNOMASI', `№ ${documentNumber('DA', c.contractNumber, st.month)} · ${dots(st.dateTo)}`);
    const director = s.requisites.directorName ? `direktor ${s.requisites.directorName}` : 'rahbar';
    const orgDirector = c.requisites?.directorName ? `rahbar ${c.requisites.directorName}` : 'vakil';
    doc
      .font(PDF_FONTS.REGULAR)
      .fontSize(9.5)
      .text(
        `Biz, quyida imzo chekuvchilar, «Ijrochi» – ${this.clinicName(s)} nomidan ${director} va «Buyurtmachi» – ${c.organization} nomidan ${orgDirector}, ` +
          `№ ${c.contractNumber} shartnoma asosida ${monthLabel(st.month)} oyida (${dots(st.dateFrom)} – ${dots(st.dateTo)}) quyidagi xizmatlar ko‘rsatilgani haqida ushbu dalolatnomani tuzdik:`,
        MARGIN,
        doc.y,
        { width, align: 'justify' },
      );
    doc.moveDown(0.6);
    const w = width;
    drawTable(
      doc,
      MARGIN,
      [
        { header: '№', width: w * 0.06, align: 'center' },
        { header: 'Xizmat nomi', width: w * 0.44 },
        { header: 'Birlik', width: w * 0.1, align: 'center' },
        { header: 'Miqdor', width: w * 0.1, align: 'right' },
        { header: 'Narx', width: w * 0.14, align: 'right' },
        { header: 'Summa', width: w * 0.16, align: 'right' },
      ],
      st.lines.map((l, i) => ({ cells: [String(i + 1), l.serviceName, unitLabel(l.unit), qty(l.quantity), formatMoney(l.price), formatMoney(l.amount)] })),
    );
    this.totals(doc, width, [
      ['Jami xizmatlar:', st.servicesTotal],
      ...(st.refunded ? ([['Qaytarilgan:', -st.refunded]] as [string, number][]) : []),
      ['To‘lanishi lozim:', st.total],
    ]);
    doc.font(PDF_FONTS.REGULAR).fontSize(9).text(`Summa so‘z bilan: ${capital(moneyInUzWords(st.total))}.`, MARGIN, doc.y + 4, { width });
    doc.text(`Bemorlar: ${st.patientsCount} nafar, cheklar: ${st.paymentsCount} ta. Bemorlar ro‘yxati ilova qilinadi.`, MARGIN, doc.y + 2, { width });
    doc.text('Xizmatlar to‘liq hajmda va o‘z vaqtida ko‘rsatildi. Buyurtmachining xizmatlar sifati va muddati bo‘yicha e’tirozi yo‘q.', MARGIN, doc.y + 2, { width });
    this.signatures(
      doc,
      s,
      width,
      { heading: 'IJROCHI', name: this.clinicName(s), role: s.requisites.directorName ? `Direktor ${s.requisites.directorName}` : 'Direktor' },
      { heading: 'BUYURTMACHI', name: c.organization, role: c.requisites?.directorName ? `Rahbar ${c.requisites.directorName}` : 'Rahbar' },
      true,
    );
  }

  private invoice(doc: Doc, s: SystemSettings, width: number, st: MonthStatement): void {
    this.newPage(doc, s, width);
    const c = st.contract;
    const vatPercent = s.requisites.vatPercent;
    this.title(doc, width, 'HISOB-FAKTURA', `№ ${documentNumber('HF', c.contractNumber, st.month)} · ${dots(st.dateTo)} · shartnoma № ${c.contractNumber}`);
    const top = doc.y;
    const col = (width - 20) / 2;
    const party = (x: number, heading: string, text: string) => {
      doc.font(PDF_FONTS.BOLD).fontSize(9).text(heading, x, top, { width: col });
      doc.font(PDF_FONTS.REGULAR).fontSize(8.5).text(text, x, top + 13, { width: col });
    };
    party(MARGIN, 'Yetkazib beruvchi (ijrochi):', this.partyLines(this.clinicName(s), { ...s.requisites, address: s.address }));
    const leftBottom = doc.y;
    party(MARGIN + col + 20, 'Sotib oluvchi (buyurtmachi):', this.partyLines(c.organization, c.requisites));
    doc.y = Math.max(leftBottom, doc.y) + 10;
    doc.x = MARGIN;
    const w = width;
    const rows = st.lines.map((l, i) => {
      const vat = vatOf(l.amount, vatPercent);
      return { cells: [String(i + 1), l.serviceName, unitLabel(l.unit), qty(l.quantity), formatMoney(l.price), formatMoney(l.amount - vat), vatPercent ? `${vatPercent}%` : 'QQSsiz', formatMoney(vat), formatMoney(l.amount)] };
    });
    drawTable(
      doc,
      MARGIN,
      [
        { header: '№', width: w * 0.04, align: 'center' },
        { header: 'Xizmat nomi', width: w * 0.25 },
        { header: 'Birlik', width: w * 0.07, align: 'center' },
        { header: 'Miqdor', width: w * 0.09, align: 'right' },
        { header: 'Narx', width: w * 0.11, align: 'right' },
        { header: 'Summa (QQSsiz)', width: w * 0.12, align: 'right' },
        { header: 'QQS stavka', width: w * 0.08, align: 'center' },
        { header: 'QQS summa', width: w * 0.1, align: 'right' },
        { header: 'Jami', width: w * 0.14, align: 'right' },
      ],
      rows,
      { fontSize: 8 },
    );
    const vatTotal = vatOf(st.total, vatPercent);
    this.totals(doc, width, [
      ...(st.refunded ? ([['Qaytarilgan:', -st.refunded]] as [string, number][]) : []),
      ...(vatPercent ? ([['Shu jumladan QQS:', vatTotal]] as [string, number][]) : []),
      ['To‘lanishi lozim:', st.total],
    ]);
    doc.font(PDF_FONTS.REGULAR).fontSize(9).text(`Summa so‘z bilan: ${capital(moneyInUzWords(st.total))}${vatPercent ? '' : ', QQSsiz'}.`, MARGIN, doc.y + 4, { width });
    this.signatures(
      doc,
      s,
      width,
      { heading: 'Rahbar', name: s.requisites.directorName || '', role: 'Imzo' },
      { heading: 'Bosh hisobchi', name: s.requisites.accountantName || '', role: 'Imzo' },
      true,
    );
  }

  private register(doc: Doc, s: SystemSettings, width: number, st: MonthStatement): void {
    this.newPage(doc, s, width);
    const c = st.contract;
    this.title(doc, width, 'XIZMAT KO‘RSATILGAN BEMORLAR RO‘YXATI', `${c.organization} · shartnoma № ${c.contractNumber} · ${monthLabel(st.month)}`);
    const w = width;
    drawTable(
      doc,
      MARGIN,
      [
        { header: '№', width: w * 0.05, align: 'center' },
        { header: 'Sana', width: w * 0.11 },
        { header: 'Chek', width: w * 0.15 },
        { header: 'Bemor', width: w * 0.24 },
        { header: 'Xizmatlar', width: w * 0.29 },
        { header: 'Summa', width: w * 0.16, align: 'right' },
      ],
      st.register.map((r, i) => ({ cells: [String(i + 1), dots(r.day), r.receiptNumber, `${r.patientName}\n${r.patientCode}`, r.services, formatMoney(r.amount - r.refunded)] })),
      { fontSize: 8 },
    );
    this.totals(doc, width, [['Jami:', st.total]]);
  }

  private reconciliationPage(doc: Doc, s: SystemSettings, width: number, r: Reconciliation): void {
    this.newPage(doc, s, width);
    const c = r.contract;
    this.title(doc, width, 'O‘ZARO HISOB-KITOBLARNI SOLISHTIRISH DALOLATNOMASI', `${dots(r.dateFrom)} – ${dots(r.dateTo)} · shartnoma № ${c.contractNumber}`);
    doc
      .font(PDF_FONTS.REGULAR)
      .fontSize(9.5)
      .text(`${this.clinicName(s)} va ${c.organization} o‘rtasidagi o‘zaro hisob-kitoblar ${dots(r.dateFrom)} – ${dots(r.dateTo)} davri uchun solishtirildi:`, MARGIN, doc.y, { width, align: 'justify' });
    doc.moveDown(0.5);
    const w = width;
    const money = (n: number) => (n ? formatMoney(n) : '');
    drawTable(
      doc,
      MARGIN,
      [
        { header: 'Sana', width: w * 0.14 },
        { header: 'Mazmuni', width: w * 0.5 },
        { header: 'Debet', width: w * 0.18, align: 'right' },
        { header: 'Kredit', width: w * 0.18, align: 'right' },
      ],
      [
        { cells: [dots(r.dateFrom), 'Davr boshidagi qoldiq', r.opening > 0 ? formatMoney(r.opening) : '', r.opening < 0 ? formatMoney(-r.opening) : ''], bold: true },
        ...r.entries.map((e) => ({ cells: [dots(e.day), e.text, money(e.debit), money(e.credit)] })),
        { cells: ['', 'Davr aylanmasi', formatMoney(r.debitTotal), formatMoney(r.creditTotal)], bold: true },
        { cells: [dots(r.dateTo), 'Davr oxiridagi qoldiq', r.closing > 0 ? formatMoney(r.closing) : '', r.closing < 0 ? formatMoney(-r.closing) : ''], bold: true },
      ],
      { fontSize: 8.5 },
    );
    doc.moveDown(0.6);
    const verdict =
      r.closing > 0
        ? `${dots(r.dateTo)} holatiga ${c.organization} ning ${this.clinicName(s)} oldidagi qarzi: ${formatMoney(r.closing)} so‘m (${moneyInUzWords(r.closing)}).`
        : r.closing < 0
          ? `${dots(r.dateTo)} holatiga ${c.organization} tomonidan oldindan to‘langan summa: ${formatMoney(-r.closing)} so‘m (${moneyInUzWords(-r.closing)}).`
          : `${dots(r.dateTo)} holatiga tomonlar o‘rtasida qarzdorlik yo‘q.`;
    doc.font(PDF_FONTS.BOLD).fontSize(9.5).text(verdict, MARGIN, doc.y, { width });
    this.signatures(
      doc,
      s,
      width,
      { heading: this.clinicName(s), name: s.requisites.accountantName ? `Bosh hisobchi ${s.requisites.accountantName}` : 'Bosh hisobchi', role: 'Imzo' },
      { heading: c.organization, name: c.requisites?.accountantName ? `Bosh hisobchi ${c.requisites.accountantName}` : 'Bosh hisobchi', role: 'Imzo' },
      true,
    );
  }

  private totals(doc: Doc, width: number, rows: [string, number][]): void {
    doc.moveDown(0.3);
    for (const [label, value] of rows) {
      const y = doc.y;
      doc.font(PDF_FONTS.BOLD).fontSize(9.5).fillColor(PDF_COLOR.text).text(label, MARGIN, y, { width: width - 130, align: 'right' });
      doc.text(`${formatMoney(value)} so‘m`, MARGIN + width - 125, y, { width: 125, align: 'right' });
      doc.y = y + 14;
    }
    doc.x = MARGIN;
  }

  /** One kind of document for one or more contracts (several → one file, a section per contract). */
  async render(kind: 'act' | 'invoice' | 'register', statements: MonthStatement[]): Promise<Buffer>;
  async render(kind: 'reconciliation', statements: Reconciliation[]): Promise<Buffer>;
  async render(kind: 'act' | 'invoice' | 'register' | 'reconciliation', items: (MonthStatement | Reconciliation)[]): Promise<Buffer> {
    const { doc, s, width } = await this.begin(kind);
    for (const item of items) {
      if (kind === 'reconciliation') this.reconciliationPage(doc, s, width, item as Reconciliation);
      if (kind === 'act') this.act(doc, s, width, item as MonthStatement);
      if (kind === 'invoice') this.invoice(doc, s, width, item as MonthStatement);
      if (kind === 'register') this.register(doc, s, width, item as MonthStatement);
    }
    if (!items.length) {
      doc.addPage({ size: 'A4', margin: MARGIN });
      doc.font(PDF_FONTS.REGULAR).fontSize(11).text('Bu davrda hujjat chiqadigan shartnoma yo‘q.', MARGIN, MARGIN);
    }
    decoratePages(doc, MARGIN, this.footer(kind, items[0]?.contract ?? null), null);
    return pdfToBuffer(doc);
  }

  private footer(kind: string, c: ContractHead | null): string {
    const names: Record<string, string> = { act: 'Dalolatnoma', invoice: 'Hisob-faktura', register: 'Bemorlar ro‘yxati', reconciliation: 'Solishtirma dalolatnoma' };
    return [names[kind], c?.contractNumber].filter(Boolean).join(' · ');
  }
}
