import { Column, Entity, JoinColumn, ManyToOne, OneToMany, PrimaryColumn } from 'typeorm';

/** Region of Uzbekistan. Read only: filled by migrations from database/reference/uz-regions.ts. */
@Entity('geo_regions')
export class GeoRegion {
  @PrimaryColumn({ type: 'smallint' })
  id: number;

  @Column({ length: 16 })
  kind: 'REPUBLIC' | 'REGION' | 'CAPITAL';

  @Column({ length: 100 })
  nameUz: string;

  @Column({ length: 100 })
  nameUzCyrl: string;

  @Column({ length: 100 })
  nameRu: string;

  @OneToMany(() => GeoUnit, (u) => u.region)
  units?: GeoUnit[];
}

/** District, or city of regional subordination. */
@Entity('geo_units')
export class GeoUnit {
  @PrimaryColumn({ type: 'int' })
  id: number;

  @Column({ type: 'smallint' })
  regionId: number;

  @ManyToOne(() => GeoRegion, (r) => r.units, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'region_id' })
  region?: GeoRegion;

  @Column({ length: 16 })
  kind: 'DISTRICT' | 'CITY';

  @Column({ length: 100 })
  nameUz: string;

  @Column({ length: 100 })
  nameUzCyrl: string;

  @Column({ length: 100 })
  nameRu: string;

  /** False for an abolished unit: kept for old addresses. */
  @Column({ default: true })
  isActive: boolean;
}
