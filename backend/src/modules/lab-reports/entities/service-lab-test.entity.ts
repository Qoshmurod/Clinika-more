import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { MedicalService } from '../../services/entities/service.entity';
import { LabTest } from './lab-test.entity';

/** The analytes a paid service includes ("Umumiy qon tahlili" → HGB, RBC, WBC...). */
@Entity('service_lab_tests')
@Index('idx_service_lab_tests_test', ['testId'])
export class ServiceLabTest {
  @PrimaryColumn('uuid')
  serviceId: string;

  @PrimaryColumn('uuid')
  testId: string;

  @ManyToOne(() => MedicalService, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'service_id' })
  service?: MedicalService;

  @ManyToOne(() => LabTest, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'test_id' })
  test?: LabTest;

  @Column({ type: 'int', default: 0 })
  sortOrder: number;
}
