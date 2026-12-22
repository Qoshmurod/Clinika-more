import { Check, Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { numericTransformer } from '../../../common/transformers/numeric.transformer';
import { Doctor } from '../../doctors/entities/doctor.entity';
import { PaymentItem } from '../../payments/entities/payment-item.entity';
import { MedicalService } from '../../services/entities/service.entity';
import { PatientContract } from './patient-contract.entity';

const money = { type: 'numeric' as const, precision: 14, scale: 2, transformer: numericTransformer };

@Check(
  'chk_patient_contract_items',
  `"quantity" >= 1 AND "used_quantity" >= 0 AND "used_quantity" <= "quantity" AND "price_at_moment" >= 0 AND "price_at_moment" <= "catalog_price"`,
)
@Entity('patient_contract_items')
@Index('uq_patient_contract_items_service', ['contractId', 'serviceId'], { unique: true })
export class PatientContractItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  contractId: string;

  @ManyToOne(() => PatientContract, (contract) => contract.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contract_id' })
  contract?: PatientContract;

  @Column('uuid')
  serviceId: string;

  @ManyToOne(() => MedicalService, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'service_id' })
  service?: MedicalService;

  /** Default doctor (optional) — the registrar may pick another one when issuing a ticket. */
  @Column({ type: 'uuid', nullable: true })
  doctorId: string | null;

  @ManyToOne(() => Doctor, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'doctor_id' })
  doctor?: Doctor | null;

  /** Snapshots — the contract keeps its wording and prices after catalogue changes. */
  @Column({ length: 200 })
  serviceName: string;

  @Column({ length: 30 })
  serviceCode: string;

  @Column({ type: 'int' })
  quantity: number;

  @Column(money)
  catalogPrice: number;

  @Column(money)
  priceAtMoment: number;

  /** Units with an issued (not cancelled) ticket. */
  @Column({ type: 'int', default: 0 })
  usedQuantity: number;

  @Column({ type: 'uuid', nullable: true })
  paymentItemId: string | null;

  @ManyToOne(() => PaymentItem, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'payment_item_id' })
  paymentItem?: PaymentItem | null;
}
