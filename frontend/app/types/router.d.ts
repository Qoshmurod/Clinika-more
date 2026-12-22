import type { PermissionCode, Role } from './api'

declare module '#app' {
  interface PageMeta {
    /** Roles allowed to open the page. Undefined = any authenticated user. */
    roles?: Role[]
    /** Any-of permission codes. With `roles` set, either match grants access (backend OR semantics). */
    permissions?: PermissionCode[]
    /** Super admin only. */
    superAdmin?: boolean
    /** Super admin or a delegate (non-empty `grantable`). */
    grantor?: boolean
    /** Page reachable without authentication. */
    public?: boolean
    /** The page works inside one branch: BranchGate asks for it while all branches are shown. */
    branchRequired?: boolean
    /** Shared by all branches: `permissions` count for head office staff only. */
    shared?: boolean
    /** i18n key for the page title (document title + navbar). */
    titleKey?: string
  }
}

export {}
