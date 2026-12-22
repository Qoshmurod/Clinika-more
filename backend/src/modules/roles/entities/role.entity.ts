import { Column, CreateDateColumn, Entity, Index, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { RolePermission } from './role-permission.entity';

/**
 * A named permission set assigned to STAFF / DOCTOR accounts (`users.role_id`). Called `CustomRole` in code
 * so it never clashes with the `Role` account-type enum.
 */
@Entity('roles')
// UNIQUE (lower(name)) — expression index, created by the migration only
@Index('uq_roles_name', { synchronize: false })
export class CustomRole {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 80 })
  name: string;

  @Column({ type: 'varchar', length: 300, nullable: true })
  description: string | null;

  /** Seed presets ("Administrator", "Registrator"). Still editable and deletable — the flag is for the UI only. */
  @Column({ default: false })
  isSystem: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @OneToMany(() => RolePermission, (rp) => rp.role)
  permissions?: RolePermission[];
}
