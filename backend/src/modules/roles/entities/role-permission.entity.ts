import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { CustomRole } from './role.entity';

/** One catalog code of a role. Unknown codes (catalog shrank) are ignored when permissions are resolved. */
@Entity('role_permissions')
export class RolePermission {
  @PrimaryColumn('uuid')
  roleId: string;

  @PrimaryColumn({ type: 'varchar', length: 64 })
  permission: string;

  /** Every holder of the role may grant this code to others (delegation, like `user_permissions.can_grant`). */
  @Column({ default: false })
  canGrant: boolean;

  @ManyToOne(() => CustomRole, (role) => role.permissions, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'role_id' })
  role?: CustomRole;
}
