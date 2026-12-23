import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { BranchColumn } from '../../../common/branch-scope/branch-column';
import { OnlinePayment } from './online-payment.entity';

/** PERFORM = the sale, CANCEL = the return. */
export type FiscalReceiptType = 'PERFORM' | 'CANCEL';

/** The fiscal receipt a provider issued for its transaction, as reported by Payme's SetFiscalData. */
@Entity('online_fiscal_receipts')
export class OnlineFiscalReceipt {
  @BranchColumn()
  branchId: string;

  @PrimaryColumn('uuid')
  onlinePaymentId: string;

  @PrimaryColumn({ type: 'varchar', length: 10 })
  type: FiscalReceiptType;

  @ManyToOne(() => OnlinePayment, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'online_payment_id' })
  onlinePayment?: OnlinePayment;

  @Column({ type: 'int', nullable: true })
  statusCode: number | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  message: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  receiptId: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  terminalId: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  fiscalSign: string | null;

  /** The tax authority's page of the receipt (the content of its QR code). */
  @Column({ type: 'varchar', length: 1000, nullable: true })
  url: string | null;

  /** As sent by the provider. */
  @Column({ type: 'varchar', length: 32, nullable: true })
  fiscalDate: string | null;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  receivedAt: Date;
}
