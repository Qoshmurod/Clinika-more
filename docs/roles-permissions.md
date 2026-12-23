# Roles & permissions

Permissions say *what* an account may do; its branch says *whose data* it applies to. See [branches.md](branches.md).

Authorization is enforced **on the backend** by global guards (the frontend guards are only UX). They run in this order:

1. `ThrottlerGuard` — rate limiting (global + stricter on `/auth/login`, `/auth/refresh`)
2. `JwtAuthGuard` — every route requires a valid access token unless marked `@Public()`;
   the user is re-loaded from the DB on every request (with role permissions and direct grants), so a deactivated/blocked
   user, or a changed permission, takes effect on the very next request
3. `AccessGuard` — `@Roles(...)` and `@Permissions(...)` on controllers/handlers (see [Guard semantics](#guard-semantics))
4. `PasswordChangeGuard` — while `mustChangePassword = true` only `/auth/me`, `/auth/change-password`,
   `/auth/logout`, `/auth/refresh` work (403 `PASSWORD_CHANGE_REQUIRED`)

## Account types

`users.role` is the **account type**. It decides how an account behaves; what a `STAFF` or `DOCTOR` account may *do* is decided by permissions.

| Type | Meaning |
|---|---|
| `SUPER_ADMIN` | Owner of the system. Implicitly holds all 66 permissions and may grant all of them. Only a super admin manages other super admins, roles, direct grants (with "can grant"), password resets, reopening a closed day and settings. At least one active super admin must remain. Invisible to everyone else (see [Super admin visibility](#super-admin-visibility)). |
| `STAFF` | Office employee (registrar, cashier, manager …). Has **no** access by itself: permissions come from one custom role plus optional direct grants. |
| `DOCTOR` | Doctor cabinet (own profile, own queue, availability). Can *also* get a role and grants (for example report access). The ownership checks (own queue, own patients) are skipped when the doctor holds `PATIENTS_VIEW` (patients) or `APPOINTMENTS_VIEW` / `APPOINTMENTS_MANAGE` (queue). |
| `KIOSK` | Touchscreen device. Never has permissions and cannot be given a role or grants. |

Migration from the old model: `ADMIN` became `SUPER_ADMIN`, `REGISTRAR` became `STAFF` and was attached to the "Registrator" preset role.

## Custom roles and presets

A **role** (`roles`, managed by a super admin through `/roles`) is a named set of permission codes; each code of a role may be flagged **can grant** (`role_permissions.can_grant`, `Role.grantable`), see [Direct grants and delegation](#direct-grants-and-delegation). A `STAFF` or `DOCTOR` account has at most one role (`users.role_id`); deleting a role leaves its users without one (`role_id = NULL`), their direct grants stay.
Role names are unique case-insensitively. Presets are created by the `RolesPermissions` migration and (idempotently, by name) by the seed; they are ordinary roles — they can be edited and deleted (`is_system` is only a UI hint).

| Preset | Permissions |
|---|---|
| **Administrator** | all except `PAYMENT_VALIDITY_SET`, `PAYMENTS_BACKDATE`, `DAY_REOPEN` and `QUEUE_RESTORE`, which a super admin gives separately |
| **Registrator** | `PAYMENTS_VIEW`, `PAYMENTS_CREATE`, `PATIENTS_VIEW`, `PATIENTS_CREATE`, `PATIENTS_NAME_EDIT`, `APPOINTMENTS_VIEW`, `APPOINTMENTS_MANAGE`, `SERVICES_VIEW`, `DOCTORS_VIEW`, `CONTRACTS_VIEW`, `GUARANTEE_LETTERS_VIEW` |

**Effective permissions** of an account: `SUPER_ADMIN` → all; `KIOSK` → none; `STAFF`/`DOCTOR` → role permissions ∪ direct grants.
**Grantable codes** (`grantable`): `SUPER_ADMIN` → all; `KIOSK` → none; `STAFF`/`DOCTOR` → role codes flagged can grant ∪ direct grants with `can_grant`.
`/auth/me`, the login response and `/profile` return `permissions`, `grantable`, `roleId`, `roleName` for the logged-in user.

## Permission catalog

The 66 codes live in code (`backend/src/common/permissions/permissions.catalog.ts`); the database stores them as `varchar` and every read is filtered through the catalog. The frontend reads the catalog (with uz/ru labels) from `GET /permissions/catalog`.

| Section | Code | Meaning |
|---|---|---|
| Cash desk | `PAYMENTS_VIEW` | View payments, receipts, package contracts (lists, details, PDF) |
| Cash desk | `PAYMENTS_CREATE` | Checkout, top-up, cancel an unpaid payment, create/activate/pay/use package contracts; also needed to read doctors and the kiosk catalog for checkout |
| Cash desk | `PAYMENTS_EDIT` | Edit a payment, refund (payments and package contracts), cancel an active package contract |
| Cash desk | `PAYMENTS_DELETE` | Delete a payment (soft delete, with a reason) |
| Reports | `REPORTS_DAILY` | Dashboard, daily/weekly revenue, report pages |
| Reports | `REPORTS_MONTHLY` | Monthly revenue series, report pages |
| Reports | `REPORTS_YEARLY` | Yearly revenue series, report pages |
| Reports | `REPORTS_EXPORT` | Excel/PDF export of reports |
| Day close | `DAY_CLOSE` | View, export and close a day |
| Patients | `PATIENTS_VIEW` | Patient list, search, details, history, duplicate check |
| Patients | `PATIENTS_CREATE` | Create a patient (also required to register a new patient at checkout) |
| Patients | `PATIENTS_NAME_EDIT` | Edit patient data (`PATCH /patients/:id`) |
| Patients | `PATIENTS_DELETE` | Delete a patient without history |
| Patients | `PATIENTS_IMPORT` | Bulk import from Excel/CSV |
| Medical records | `MEDICAL_RECORDS_VIEW` | Signed visit notes of the departments of the role / account (see [medical-records.md](medical-records.md)) |
| Medical records | `MEDICAL_RECORDS_VIEW_ALL` | Signed visit notes of every department |
| Medical records | `MEDICAL_TEMPLATES_MANAGE` | Text templates of visit notes; gives no access to records |
| Reception | `APPOINTMENTS_VIEW` | Queue lists, appointments, kiosk inbox, realtime queue/kiosk events |
| Reception | `APPOINTMENTS_MANAGE` | Book, move and cancel appointments; claim/cancel kiosk requests; call/skip/requeue/cancel/transfer tickets (start/complete of a visit stay with the ticket's doctor or the super admin) |
| Services & doctors | `SERVICES_VIEW` | Show the services pages in the UI (reading services/departments is open to everyone in the API) |
| Services & doctors | `SERVICES_MANAGE` | Create/edit/deactivate departments and services, doctor assignment, price history |
| Services & doctors | `DOCTORS_VIEW` | View doctors |
| Services & doctors | `DOCTORS_MANAGE` | Edit doctor profile, assign services |
| Staff | `STAFF_VIEW` | View staff and login history |
| Staff | `STAFF_MANAGE` | Create/edit/deactivate staff (not super admins, not `roleId`) |
| Contracts | `CONTRACTS_VIEW` | View organization contracts, their files and client lists |
| Contracts | `CONTRACTS_MANAGE` | Create/edit/delete organization contracts, upload files, manage clients |
| Guarantee letters | `GUARANTEE_LETTERS_VIEW` | View and download guarantee letters and templates |
| Guarantee letters | `GUARANTEE_LETTERS_UPLOAD` | Upload and delete guarantee letters |
| Lab results | `LAB_RESULTS_VIEW` | A patient's lab result files (list, download) and whether the patient uses the Telegram bot. Doctors read them without a code |
| Lab results | `LAB_RESULTS_MANAGE` | Upload a result to any patient (with or without a visit) and delete any result. A doctor uploads to their own visits without a code and deletes their own uploads |
| Website | `WEBSITE_MANAGE` | Write, publish, hide and delete website news / articles (with video and time on the site); edit the website home page texts |
| Website | `WEBSITE_SETTINGS` | Turn the public website on/off, set its address, see the connection status (Veb-sayt → Sozlamalar) |
| System | `SYSTEM_UPDATE` | See update status, press "Update now" |

## Direct grants and delegation

A direct grant (`user_permissions`) gives one code to one `STAFF` or `DOCTOR` account on top of the role. Each grant has a `can_grant` flag.
`PUT /permissions/users/:userId` with `{ permission, enabled, canGrant? }`:

| Actor | May do |
|---|---|
| Super admin | Grant or revoke any code on any `STAFF`/`DOCTOR`; set `canGrant`. |
| Delegate (the code is in their `grantable` — a grant with `can_grant = true` or a role code flagged can grant) | Grant or revoke **that code** on someone else. |

A delegate **cannot**: send `canGrant = true`, change their own permissions, touch a grant whose `can_grant` is already true, or handle a code outside their `grantable` — all `403`.
Targets that are `SUPER_ADMIN` or `KIOSK` → `400`. Revoking removes only the direct grant (a role permission stays). Every change is audited (`GRANT` / `REVOKE`).
`GET /permissions/users` (account list with role codes and grants) and `PUT` return `403` when the caller is neither super admin nor has any grantable code.

**Role-level delegation.** A super admin flags codes of a role as *can grant* (`grantable` on `POST/PATCH /roles`, must be a subset of the role's `permissions`). Every holder of that role then has those codes in `grantable` and may pass them on exactly like a delegate with a `can_grant` grant — removing the flag or the role takes the right away on the next request.

**Role assignment.** `PUT /permissions/users/:userId/role` with `{ roleId }` (`null` = no role); `GET /permissions/roles` lists the roles the caller may assign.

| Actor | May do |
|---|---|
| Super admin | Assign or clear any role on any `STAFF`/`DOCTOR` (also through `PATCH /users/:id`). |
| Delegate | Assign or clear a role only when **both** the current role (taken away) and the new one (given) are *assignable* by it: every code of the role is in the delegate's `grantable`, and the role flags no code as can grant. |

A delegate **cannot** change their own role, give a role with a code outside their `grantable`, take away such a role, or hand out a role that lets its holders re-grant — all `403`. Targets that are `SUPER_ADMIN` or `KIOSK` → `400`. Every change is audited (`permissions`, `UPDATE`, old and new role).

## Super-admin-only actions

No permission code opens these (`@Roles(SUPER_ADMIN)` or a check in the service):

- Roles CRUD (`/roles`)
- Direct grants with `canGrant`; flagging role codes as can grant; assigning a role a delegate could not assign (see above)
- Creating, editing, deactivating or deleting `SUPER_ADMIN` accounts; making someone `SUPER_ADMIN`
- Resetting a staff password (`POST /users/:id/reset-password`)
- The audit log (`GET /audit`) and its export (`GET /reports/export/audit`) — `AUDIT_VIEW` was removed from the catalog (migration `AuditSuperAdminOnly` deleted it from roles and grants)
- Reopening a closed day (`DELETE /day-close/:date`)
- Updating settings (`PATCH /settings`, including the contact panel)

## Guard semantics

- No `@Roles`/`@Permissions` on the handler or the class → any authenticated user.
- Metadata on the **handler replaces** the class-level metadata (no OR across levels). Example: `/payments` routes inherit `PAYMENTS_VIEW` from the class, but `POST /payments/:id/pay` declares `PAYMENTS_CREATE` — `PAYMENTS_VIEW` alone is not enough there.
- With both on one level, access is granted if the account type is in `@Roles` **or** the user holds any listed `@Permissions` code (any-of).
- A super admin passes every `@Permissions` check, but **not** `@Roles(Role.DOCTOR)` / `@Roles(Role.KIOSK)`-only routes (for example `/queues/my`, `/doctors/me`, `/kiosk/requests`): they need a `doctorId` or a device account.
- Some rules cannot be expressed by the decorator and are checked in the service: the revenue period, extra export permissions, new patient at checkout, cancelling an active package contract, and the ownership of doctor routes.
- A rejected request is `403 FORBIDDEN`.

## Endpoint → permission matrix

"any" = any authenticated user. "A or B" = any of the listed codes. `DOCTOR` = the DOCTOR account type (own-data checks in the service; skipped for the permission noted).

| Endpoint | Rule |
|---|---|
| `POST /auth/login`, `POST /auth/refresh` | public (rate limited) |
| `POST /auth/logout`, `GET /auth/me`, `POST /auth/change-password`, `/profile*` | any |
| `GET /users`, `GET /users/:id`, `GET /users/:id/login-history` | `STAFF_VIEW` |
| `POST /users`, `PATCH /users/:id`, `DELETE /users/:id` | `STAFF_MANAGE` (+ super-admin rules above) |
| `POST /users/:id/reset-password` | `SUPER_ADMIN` |
| `GET/POST/PATCH/DELETE /roles` | `SUPER_ADMIN` |
| `GET /permissions/catalog` | any |
| `GET /permissions/users`, `PUT /permissions/users/:userId`, `GET /permissions/roles`, `PUT /permissions/users/:userId/role` | any; service: super admin or a user with a grantable code (direct `can_grant` grant or role) |
| `GET /audit` | `SUPER_ADMIN` (no permission code opens it) |
| `GET /login-history` | `STAFF_VIEW` |
| `GET /doctors`, `GET /doctors/:id` | `DOCTORS_VIEW` or `PAYMENTS_CREATE` or `APPOINTMENTS_VIEW` |
| `GET /doctors/me`, `PATCH /doctors/me/availability` | `DOCTOR` |
| `PATCH /doctors/:id`, `PUT /doctors/:id/services` | `DOCTORS_MANAGE` |
| `GET /departments*`, `GET /services*` (list, detail) | any |
| `POST/PATCH/DELETE /departments`, `POST/PATCH/DELETE /services`, `PUT /services/:id/doctors`, `GET /services/:id/price-history` | `SERVICES_MANAGE` |
| `GET /patients`, `GET /patients/check-duplicates` | `PATIENTS_VIEW` |
| `GET /patients/:id`, `GET /patients/:id/history` | `DOCTOR` (own-queue patients) or `PATIENTS_VIEW` |
| `GET /medical-records/patients/:id` | `DOCTOR` (own-queue patients) or `MEDICAL_RECORDS_VIEW` or `MEDICAL_RECORDS_VIEW_ALL` |
| `GET /medical-records/visits/:id/summary` | same, signed notes the user may read |
| `GET /medical-records/templates` | `DOCTOR` or `MEDICAL_TEMPLATES_MANAGE` |
| `POST/PUT/DELETE /medical-records/templates` | `MEDICAL_TEMPLATES_MANAGE` |
| other `/medical-records/*` | `DOCTOR` (own visits) |
| `POST /patients` | `PATIENTS_CREATE` |
| `PATCH /patients/:id` | `PATIENTS_NAME_EDIT` |
| `DELETE /patients/:id` | `PATIENTS_DELETE` |
| `POST /patients/import` | `PATIENTS_IMPORT` |
| `GET /kiosk/catalog` | `KIOSK` or `PAYMENTS_CREATE` or `APPOINTMENTS_VIEW` |
| `POST /kiosk/requests` | `KIOSK` |
| `GET /kiosk-requests`, `GET /kiosk-requests/:id` | `APPOINTMENTS_VIEW` |
| `POST /kiosk-requests/:id/claim`, `.../cancel` | `APPOINTMENTS_MANAGE` |
| `POST /registrations` | `PAYMENTS_CREATE`; a new patient also needs `PATIENTS_CREATE` (service) |
| `GET /payments`, `GET /payments/:id`, `.../receipt`, `.../receipt/pdf` | `PAYMENTS_VIEW` |
| `POST /payments/:id/pay`, `POST /payments/:id/cancel` | `PAYMENTS_CREATE` |
| `POST /payments/:id/refund`, `PATCH /payments/:id` | `PAYMENTS_EDIT` |
| `DELETE /payments/:id` | `PAYMENTS_DELETE` |
| `GET /patient-contracts`, `GET /patient-contracts/:id`, `.../pdf` | `PAYMENTS_VIEW` |
| `POST /patient-contracts`, `PATCH`, `.../activate`, `.../pay`, `.../use` | `PAYMENTS_CREATE` |
| `POST /patient-contracts/:id/refund` | `PAYMENTS_EDIT` |
| `POST /patient-contracts/:id/cancel` | `PAYMENTS_CREATE` or `PAYMENTS_EDIT`; service: a DRAFT needs `PAYMENTS_CREATE`, an ACTIVE one needs `PAYMENTS_EDIT` |
| `GET /contracts/verify/:token` | public (30/min/IP) |
| `GET /organization-contracts`, `/:id`, `/:id/clients`, `/:id/file` | `CONTRACTS_VIEW` |
| `GET /organization-contracts/options` | `PAYMENTS_CREATE` or `PAYMENTS_EDIT` or `CONTRACTS_VIEW` |
| `POST/PATCH/DELETE /organization-contracts*`, `POST .../files`, `POST .../clients`, `DELETE .../clients/:clientId` | `CONTRACTS_MANAGE` |
| `GET /guarantee-letters`, `GET /guarantee-letters/:id/file` | `GUARANTEE_LETTERS_VIEW` or `GUARANTEE_LETTERS_UPLOAD` |
| `POST /guarantee-letters`, `DELETE /guarantee-letters/:id` | `GUARANTEE_LETTERS_UPLOAD` |
| `GET /lab-results`, `GET /lab-results/:id/file` | `DOCTOR` or `LAB_RESULTS_VIEW` or `LAB_RESULTS_MANAGE` |
| `GET /lab-results/pending` | `DOCTOR` (own result-issuing visits of the last 7 days) |
| `POST /lab-results` | `LAB_RESULTS_MANAGE`, or `DOCTOR` to a ticket of their own queue |
| `DELETE /lab-results/:id` | `LAB_RESULTS_MANAGE`, or the uploader (`DOCTOR`) |
| `GET /telegram-bot/status` | `SUPER_ADMIN` |
| `GET /queues`, `GET /queues/:id` | `DOCTOR` (own tickets) or `APPOINTMENTS_VIEW` or `APPOINTMENTS_MANAGE` |
| `GET /queues/my` | `DOCTOR` |
| `GET /queues/board` | public |
| `POST /queues/:id/call`, `.../skip`, `.../requeue` | `DOCTOR` (own tickets) or `APPOINTMENTS_MANAGE` |
| `POST /queues/:id/start`, `.../complete` | `DOCTOR` (own tickets only) or `SUPER_ADMIN` — `APPOINTMENTS_MANAGE` is not enough |
| `POST /queues/:id/cancel`, `.../transfer` | `APPOINTMENTS_MANAGE` |
| `GET /reports/dashboard` | `REPORTS_DAILY` |
| `GET /reports/revenue` | any of `REPORTS_DAILY`/`MONTHLY`/`YEARLY`; service by `period`: `daily`, `weekly` → `REPORTS_DAILY`; `monthly` → `REPORTS_MONTHLY`; `yearly` → `REPORTS_YEARLY` |
| `GET /reports/payments`, `/services`, `/doctors`, `/departments`, `/queues` | `REPORTS_DAILY` or `REPORTS_MONTHLY` or `REPORTS_YEARLY` |
| `GET /reports/export/:type` | `REPORTS_EXPORT`; the `audit` type is super admin only; service adds `STAFF_VIEW` for `login-history`, `PATIENTS_VIEW` for `patients` |
| `GET /day-close`, `POST /day-close/export`, `POST /day-close` | `DAY_CLOSE` |
| `DELETE /day-close/:date` | `SUPER_ADMIN` |
| `GET /settings` | any; a super admin gets everything, others only what the staff pages show (clinic details, contact panel, working hours, receipt validity) |
| `GET /settings/public` | public |
| `PATCH /settings` | `SUPER_ADMIN` |
| `GET /system/update`, `POST /system/update` | `SYSTEM_UPDATE` |
| `GET /health` | public |

## Super admin visibility

**Accounts.** For anyone who is not a super admin, super admin accounts do not exist: `GET /users` leaves them out (also with `?role=SUPER_ADMIN`), and `GET /users/:id`, `PATCH /users/:id`, `DELETE /users/:id`, `GET /users/:id/login-history` answer `404` (not `403`, so the account's existence does not leak). `/permissions/users` lists `STAFF`/`DOCTOR` accounts only. Super admins see each other in the staff list — they manage each other (deactivation, password reset, the last-active-super-admin rule).

**Audit and login history.** Audit rows and login attempts of super admins **are written**, but flagged (`audit_logs.is_super_admin`, `login_history.is_super_admin`, filled from the actor's account type at write time). Flagged rows are shown **only to the super admin who wrote them** — other super admins do not see them either — in:
`GET /audit`, `GET /login-history`, `GET /users/:id/login-history` and the audit / login-history exports.
`GET /profile/login-history` (the user's own history) is never filtered. The migration flagged history of existing admins retroactively.

## Realtime rooms

On connect a socket joins `board` (public) and, with a valid token, `user:<id>`, `doctor:<doctorId>` (doctors) and one `perm:<CODE>` room per effective permission (super admin: all). When a role, a grant or the account changes, the server re-applies the rooms of the user's open sockets at once; deactivating or blocking an account and resetting its password close them.

| Event | Rooms |
|---|---|
| `queue:updated`, `queue:called` | `board`, `perm:APPOINTMENTS_VIEW`, `doctor:<id>` |
| `kiosk:new`, `kiosk:updated` | `perm:APPOINTMENTS_VIEW` |
| `payment:updated` | `perm:PAYMENTS_VIEW` |

## Payment departments

A user without `PAYMENTS_VIEW_ALL` sees only the money of the departments set on their role and their account. The rule
covers payments, receipts, package contracts, a patient's history, reports (the queue report too) and exports:

- nothing of their departments in it → `404` / left out of lists;
- some services are of other departments → only their own lines and the matching share of the money (`scopedPartial`),
  read-only: changing it or printing a package contract → `403`;
- a package contract can be drafted or edited only with services of their departments → otherwise `403`.

## Default accounts (seed)

| Login | Password | Type / role | Created |
|---|---|---|---|
| `admin01` | `admin01` | `SUPER_ADMIN` | always |
| `panel01` | `panel01` | `KIOSK` | always |
| `registrar01` | `registrar01` | `STAFF` + Registrator | only with `SEED_DEMO_DATA=true` |
| `manager01` | `manager01` | `STAFF` + Administrator, plus `PAYMENTS_EDIT` with `can_grant` (tests delegation without a super admin) | only with `SEED_DEMO_DATA=true` |
| `doctor01` … `doctor05` | same as login | `DOCTOR` | only with `SEED_DEMO_DATA=true` |

Passwords equal the login in development only (`SEED_ADMIN_PASSWORD`, `SEED_KIOSK_PASSWORD` override the two permanent ones). The seed only creates missing accounts — existing ones are never changed. A password equal to the login must never exist on a production server, so production uses `SEED_DEMO_DATA=false`, and `deploy/install.sh` generates random passwords for `admin01` and `panel01` (printed once, kept in `/root/clinika-admin.txt`).

With `NODE_ENV=production` the seeded accounts get `mustChangePassword = true`: the first login must set a new password (8–72 chars, letters + digits) before anything else works. A super admin's password reset (`POST /users/:id/reset-password`) also forces a change on the next login and revokes all sessions.

## Session security

* Access token: 15 min (HS256, `JWT_SECRET`). Refresh token: 7 days (`JWT_REFRESH_SECRET`), stored only as SHA-256.
* Refresh rotation on every use; re-using an already rotated refresh token revokes **all** sessions of that user.
* Password change / reset / deactivation revokes refresh tokens.
* Every login attempt (success and failure, with reason) is stored in `login_history`; logout stamps `logout_at`.

### Two-factor sign-in

* Every staff account can connect an authenticator app (TOTP, RFC 6238) in Profile → Security. Kiosk and TV are never asked.
* A super admin chooses in Settings which account types or roles **must** use it. Nothing is mandatory by default. A person who must but has not connected an app can only connect it, change the password or sign out; this is enforced by the API, not only by the pages.
* The super admin's Telegram code keeps working and counts as their second step.
* A code works once, one 30-second step of clock difference either way is accepted. Wrong codes count into the same lockout as wrong passwords; after 20 wrong app codes in 24 hours only recovery codes are accepted.
* Ten recovery codes are shown once and stored hashed; each works once.
* Connecting or resetting an app ends the person's other sessions, including access tokens already issued.
* A super admin resets another person's app on the Staff page. All of these actions are in the audit log.
* Secrets are encrypted with `TWO_FACTOR_ENCRYPTION_KEY`, or with a key derived from `JWT_REFRESH_SECRET` when it is empty.
