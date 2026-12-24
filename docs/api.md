# API Contract — Shifoxona Management System

> This document is the **source of truth** between backend (NestJS) and frontend (Nuxt).
> Base URL: `/api/v1`. Swagger UI: `/api/docs` (off when `NODE_ENV=production` unless `SWAGGER_ENABLED=true`). WebSocket (Socket.IO): namespace `/realtime`, path `/socket.io`.

## 1. Conventions

### 1.1 Response envelope

Every successful response:

```ts
interface ApiSuccess<T> {
  success: true
  data: T
  meta?: PageMeta          // only for paginated lists
}
interface PageMeta { page: number; limit: number; total: number; totalPages: number }
```

Every error (global exception filter):

```ts
interface ApiError {
  success: false
  error: {
    statusCode: number
    code: string            // generic: 'VALIDATION_ERROR', 'UNAUTHORIZED', 'FORBIDDEN', 'NOT_FOUND', 'CONFLICT', 'BAD_REQUEST', 'TOO_MANY_REQUESTS', 'PAYLOAD_TOO_LARGE', 'INTERNAL_ERROR', 'PASSWORD_CHANGE_REQUIRED'; specific business codes: see 1.5
    message: string         // human readable (English; frontend maps `code` to i18n)
    details?: unknown       // validation errors: string[]
    path: string
    timestamp: string       // ISO
  }
}
```

Binary endpoints (PDF/XLSX export, file downloads) return the file directly (no envelope) with `Content-Disposition: attachment`.

### 1.2 Lists — pagination / search / sort

Query params common to every list endpoint:

| param | type | default |
|---|---|---|
| `page` | int ≥1 | 1 |
| `limit` | int 1..100 | 20 |
| `search` | string | – |
| `sortBy` | string (whitelisted per endpoint) | `createdAt` |
| `sortOrder` | `ASC` \| `DESC` | `DESC` |

Response `data` = array, `meta` = `PageMeta`.

### 1.3 Money & dates

- Money: integers in **UZS (so'm)**, JSON `number` (stored as `numeric(14,2)` in DB, serialized as number).
- Dates: ISO-8601 strings. Date-only fields (`birthDate`) are `YYYY-MM-DD`.
- Server timezone: `Asia/Tashkent` (configurable via `TIMEZONE`). "Today" is computed in that timezone.

### 1.4 Auth header

`Authorization: Bearer <accessToken>`. Access token TTL 15 min, refresh token TTL 7 days (rotated on every refresh, stored hashed in DB, revocable).
The refresh token is never in a response body: login, verify and refresh set it as the httpOnly cookie `shifoxona_rt` (`SameSite=Strict`, `Path=/api/v1/auth`, `Secure` on https), and refresh, activity and logout read it from there. A `refreshToken` in the body is accepted only when no cookie is sent (sessions from before the cookie). Browser clients send `credentials: 'include'`.

If the user has `mustChangePassword = true`, every endpoint except `GET /auth/me`, `POST /auth/change-password`, `POST /auth/logout`, `POST /auth/refresh` returns `403` with code `PASSWORD_CHANGE_REQUIRED`.

### 1.4a Branch — `X-Branch-Id`

Details: [branches.md](branches.md). Head office accounts (`branchId = null`) send the id of the branch they work in, or `all`. Without the header: the only open branch, or `all` when there are several. Employees of a branch send nothing (their own id is accepted). In the `all` scope requests that change branch data return `400 BRANCH_REQUIRED`. Records of a branch carry `branchId`.
If the user's account type or role must use two-factor sign-in and no app is connected, every endpoint except `/auth/two-factor*`, `GET /auth/me`, `POST /auth/change-password`, `POST /auth/logout`, `POST /auth/refresh` returns `403` with code `TWO_FACTOR_SETUP_REQUIRED`.

### 1.5 Business error codes

Returned as `error.code`; the frontend maps them to i18n. Extra data sits in `error.details`.

| Code | HTTP | When |
|---|---|---|
| `DAY_CLOSED` | 409 | Editing, deleting or cancelling a payment whose creation day or any money-movement day is closed (a super admin must reopen the day) |
| `DAY_ALREADY_CLOSED` | 409 | `POST /day-close` for a day that already has a closure |
| `PAYMENT_NOT_EDITABLE` | 409 | `PATCH /payments/:id` not allowed; `details.reason` = `DELETED`, `CANCELLED`, `REFUNDED`, `LATER_MOVEMENTS`, `MULTIPLE_MOVEMENTS` (see 4.10) |
| `ONLINE_PAYMENT_PENDING` | 409 | The payment is being paid through Payme / Click; top-up, refund, cancel, edit and delete wait until it ends or is released |
| `ONLINE_PAYMENT_LOCKED` | 409 | Changing the money of, or deleting, a payment that received money online (refund it instead) |
| `ONLINE_REFUND_AT_PROVIDER` | 409 | Refunding Payme money at the desk; it is refunded in the Payme Business cabinet and booked by the callback |
| `TICKETS_IN_PROGRESS` | 409 | Changing services of a payment whose ticket was already called/visited, or deleting a payment with an `IN_PROGRESS` ticket; also from the ticket side of the same rule |
| `CONTRACT_INACTIVE` | 400 | Organization contract not found, inactive or outside its start/end dates (checkout, payment edit, package contract payer) |
| `NOT_IN_CONTRACT_LIST` | 409 | The contract has a client list and the patient is not on it (also for a patient created in the same checkout) |
| `CONTRACT_HAS_PAYMENTS` | 409 | `DELETE /organization-contracts/:id` while payments or package contracts reference it (deactivate instead) |
| `PATIENT_HAS_HISTORY` | 409 | `DELETE /patients/:id` for a patient with a payment (deleted ones included), ticket, visit or package contract |
| `SLOT_TAKEN` | 409 | The time of an appointment is taken or is not a free slot of the doctor |
| `APPOINTMENT_CLOSED` | 409 | The appointment has already arrived, was missed or cancelled |
| `FILE_TOO_COMPLEX` | 400 | Uploaded table is too large or too heavy to read safely (more than 200 columns, 1 000 000 cells, over-long fields, memory/time limit of the parser, zip bomb) |
| `PARSER_BUSY` | 503 | Too many table files are being read right now (2 in parallel, 4 waiting); retry shortly |
| `UPDATE_AGENT_MISSING` | 409 | `POST /system/update` while the host update agent never published a status (not installed / dev machine) |
| `BRANCH_REQUIRED` | 400 | The action works inside one branch and none is chosen |
| `BRANCH_UNKNOWN` | 400 / 404 | `X-Branch-Id` (400) or the queue screen's `branch` (404) names no open branch |
| `BRANCH_FORBIDDEN` | 403 | A branch employee asked for another branch |
| `BRANCH_INACTIVE` | 403 | The branch is closed |
| `BRANCH_MISMATCH` | 409 | The records belong to different branches |
| `BRANCH_EXISTS` | 409 | The branch code or name is taken |
| `HEAD_OFFICE_ONLY` | 403 | A branch employee tried to change something shared by all branches |
| `DOCTOR_BRANCH_FIXED` | 409 | An account with a doctor profile cannot move to another branch |
| `NO_UPDATE` | 409 | `POST /system/update` while no newer version is available |
| `UPDATE_STATE_UNWRITABLE` | 409 | The "update now" request file could not be written (folder permissions) |

A table with more rows than allowed (patient import: 5 000; other lists: 20 000) is a plain `400 BAD_REQUEST` with a message, not a separate code. Package-contract codes are listed in the "Patient contracts" section. Upload errors (wrong type, empty file, content not matching the extension, `.doc`) are `400 BAD_REQUEST`; a file over 15 MB is `413 PAYLOAD_TOO_LARGE`.

## 2. Enums

```ts
type Role = 'SUPER_ADMIN' | 'STAFF' | 'DOCTOR' | 'KIOSK'   // account type; what STAFF/DOCTOR may do = permissions (docs/roles-permissions.md)
type PermissionCode = string   // one of the 66 codes of GET /permissions/catalog
type UserStatus = 'ACTIVE' | 'INACTIVE' | 'BLOCKED'
type Gender = 'MALE' | 'FEMALE'
type PaymentMethod = 'CASH' | 'CARD' | 'TRANSFER' | 'CONTRACT' // UI: NAQD / KARTA / O'TKAZMA / SHARTNOMA
type PaymentStatus = 'PAID' | 'PARTIALLY_PAID' | 'UNPAID' | 'REFUNDED' | 'CANCELLED'
type PaymentTransactionType = 'PAYMENT' | 'REFUND'
type QueueStatus = 'WAITING' | 'CALLED' | 'IN_PROGRESS' | 'COMPLETED' | 'SKIPPED' | 'CANCELLED'
type KioskRequestStatus = 'NEW' | 'IN_REVIEW' | 'PROCESSED' | 'CANCELLED'
type VisitStatus = 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'
type AuditAction = 'CREATE' | 'UPDATE' | 'DELETE' | 'LOGIN' | 'LOGOUT' | 'LOGIN_FAILED' | 'PASSWORD_CHANGE'
                 | 'PAYMENT' | 'REFUND' | 'CANCEL' | 'QUEUE_CALL' | 'QUEUE_STATUS' | 'PRICE_CHANGE' | 'EXPORT'
                 | 'GRANT' | 'REVOKE' | 'DAY_CLOSE' | 'DAY_REOPEN' | 'IMPORT' | 'UPLOAD' | 'SYSTEM_UPDATE' | 'BOT_ACCESS'
                 | 'VIEW' | 'SIGN'
type GuaranteeLetterKind = 'TEMPLATE' | 'LETTER'
type ReportPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly'
type ExportFormat = 'xlsx' | 'pdf'
type ReportType = 'payments' | 'patients' | 'services' | 'doctors' | 'queues' | 'audit' | 'login-history'
```

## 3. Models (JSON shapes)

```ts
interface User {
  id: string                 // uuid
  login: string
  role: Role
  status: UserStatus
  firstName: string
  lastName: string
  middleName: string | null
  birthDate: string | null
  gender: Gender | null
  phone: string | null
  email: string | null
  address: string | null
  profession: string | null
  avatar: string | null      // data URL "data:image/png;base64,..." (max 2 MB decoded, jpeg/png/webp)
  mustChangePassword: boolean
  roleId: string | null            // permission role (STAFF / DOCTOR only)
  roleName: string | null
  permissions: PermissionCode[]    // effective: SUPER_ADMIN all, KIOSK none, else role + direct grants
  grantable: PermissionCode[]      // codes this user may pass on to others (SUPER_ADMIN: all)
  lastLoginAt: string | null
  createdAt: string
  updatedAt: string
  doctor?: Doctor | null     // present when role = DOCTOR
}

interface Doctor {
  id: string
  userId: string
  specialty: string
  roomNumber: string
  workSchedule: WorkSchedule   // see below
  isAvailable: boolean         // doctor currently accepting patients
  user?: Pick<User, 'id'|'firstName'|'lastName'|'middleName'|'phone'|'status'|'avatar'>
  services?: Service[]
  createdAt: string
  updatedAt: string
}
// key = ISO weekday 1..7 (1 = Monday). Missing/null = day off.
type WorkSchedule = Partial<Record<'1'|'2'|'3'|'4'|'5'|'6'|'7', { start: string; end: string } | null>>  // "09:00"

interface Department {
  id: string
  name: string            // uz
  nameRu: string | null
  code: string            // unique, e.g. "CARD"
  queuePrefix: string     // 1-3 upper letters, unique, e.g. "A"
  description: string | null
  isActive: boolean
  sortOrder: number
  issuesResults: boolean  // its services end with a result file (lab, ultrasound): pending list, receipt bot QR
  servicesCount?: number
  createdAt: string
  updatedAt: string
}

interface Service {
  id: string
  departmentId: string
  department?: Department
  name: string
  nameRu: string | null
  code: string           // unique, e.g. "CARD-001"
  price: number
  durationMinutes: number
  description: string | null
  isActive: boolean
  doctors?: Doctor[]     // assigned doctors (with user)
  createdAt: string
  updatedAt: string
}

interface ServicePriceHistory {
  id: string; serviceId: string; oldPrice: number; newPrice: number
  changedBy: Pick<User,'id'|'firstName'|'lastName'> | null; changedAt: string
}

interface Patient {
  id: string
  patientCode: string        // human id, e.g. "P-000123" (unique, sequence based)
  firstName: string
  lastName: string
  middleName: string | null
  birthDate: string | null
  gender: Gender | null
  phone: string | null
  email: string | null
  address: string | null
  passport: string | null    // series+number / ID card / PINFL
  profession: string | null
  avatar: string | null
  orgContracts?: { id: string; contractNumber: string; organization: string | null }[]   // only in GET /patients: active organization contracts whose client list holds the patient
  createdBy?: Pick<User,'id'|'firstName'|'lastName'> | null
  createdAt: string
  updatedAt: string
}

interface KioskRequest {
  id: string
  number: number             // display "#1024" — global sequence
  status: KioskRequestStatus
  firstName: string
  lastName: string
  middleName: string | null
  phone: string
  birthDate: string | null
  gender: Gender | null
  items: KioskRequestItem[]
  totalAmount: number
  kioskUser?: Pick<User,'id'|'login'> | null
  processedBy?: Pick<User,'id'|'firstName'|'lastName'> | null
  processedAt: string | null
  paymentId: string | null
  matchedPatients?: Patient[]   // only in GET /kiosk-requests/:id — possible duplicates by phone / name+birthDate
  createdAt: string
}
interface KioskRequestItem { id: string; serviceId: string; service?: Service; serviceName: string; price: number }

interface Payment {
  id: string
  receiptNumber: string       // e.g. "R-20261001-0007"
  patientId: string
  patient?: Patient
  items: PaymentItem[]
  totalAmount: number
  paidAmount: number
  remainingAmount: number
  refundedAmount: number
  method: PaymentMethod
  status: PaymentStatus
  contract?: Contract | null
  transactions?: PaymentTransaction[]
  queueTickets?: QueueTicket[]
  note: string | null
  editedAt: string | null      // last correction (PATCH /payments/:id)
  editedBy?: Pick<User,'id'|'firstName'|'lastName'> | null
  editReason: string | null
  createdBy?: Pick<User,'id'|'firstName'|'lastName'> | null
  createdAt: string
  updatedAt: string
}   // deleted payments (soft delete) are never returned
interface PaymentItem {
  id: string; serviceId: string; serviceName: string; serviceCode: string
  departmentId: string; doctorId: string | null
  price: number; quantity: number; amount: number
  service?: Service; doctor?: Doctor
}
interface PaymentTransaction {
  id: string; type: PaymentTransactionType; method: PaymentMethod; amount: number
  note: string | null; createdBy?: Pick<User,'id'|'firstName'|'lastName'>; createdAt: string
}
interface Contract {            // organization contract (payer); full view: OrgContractView in 4.19
  id: string; contractNumber: string; organization: string | null; note: string | null; createdAt: string
}

interface QueueTicket {
  id: string
  ticketNumber: string       // "A19"
  prefix: string             // "A"
  sequence: number           // 19
  queueDate: string          // YYYY-MM-DD (tz Asia/Tashkent)
  status: QueueStatus
  patientId: string
  patient?: Pick<Patient,'id'|'patientCode'|'firstName'|'lastName'|'middleName'|'phone'|'birthDate'|'gender'>
  doctorId: string | null
  doctor?: Doctor
  departmentId: string
  department?: Department
  paymentId: string | null
  roomNumber: string | null  // room snapshot at creation, updated at call time
  services: { id: string; name: string }[]   // services on this ticket
  calledAt: string | null
  calledCount: number
  startedAt: string | null
  completedAt: string | null
  appointmentAt: string | null   // booked time (see appointments.md)
  createdAt: string
}

interface Visit {
  id: string; queueTicketId: string; patientId: string; doctorId: string
  status: VisitStatus; startedAt: string; endedAt: string | null   // texts: /medical-records
}

interface AuditLog {
  id: string
  user?: Pick<User,'id'|'login'|'firstName'|'lastName'|'role'> | null
  action: AuditAction
  module: string            // 'users' | 'patients' | 'services' | 'payments' | 'queues' | 'auth' | ...
  entity: string            // 'Service'
  entityId: string | null
  oldValue: Record<string, unknown> | null
  newValue: Record<string, unknown> | null
  description: string | null
  ip: string | null
  userAgent: string | null
  createdAt: string
}

interface LoginHistory {
  id: string
  user?: Pick<User,'id'|'login'|'firstName'|'lastName'|'role'> | null
  loginAttempt: string      // the login string used
  success: boolean
  failureReason: string | null
  ip: string | null
  userAgent: string | null
  browser: string | null    // "Chrome 128"
  os: string | null         // "Linux"
  device: string | null     // "desktop" | "mobile" | "tablet"
  loginAt: string
  logoutAt: string | null
}

interface SystemSettings {
  hospitalName: string
  phone: string
  address: string
  logo: string | null           // data URL
  receiptHeader: string
  receiptFooter: string
  currency: string              // "UZS"
  timezone: string              // "Asia/Tashkent"
  workingHours: { start: string; end: string }
  voiceAnnouncements: boolean
  announcementLanguage: 'uz' | 'ru' | 'en' | 'tr'
  stamp: string | null          // clinic stamp (data URL) for contract PDFs
  contractTerms: string         // general terms of package-contract PDFs, one clause per line
  contactPanel: ContactPanel    // strip shown at the top of every staff page
  telegramSearchEnabled: boolean // bot also looks up by typed name + birth year; a result still needs the chat's verified own number
}
interface ContactPanel { enabled: boolean; telegram: string; instagram: string; phone: string; text: string }   // each text <= 120 chars
```

## 4. Endpoints

Access column: who may call it — permission codes (any one of the listed is enough), account types (`SUPER_ADMIN`, `DOCTOR`, `KIOSK`) or `any` authenticated user. `public` = no token. A handler-level rule replaces the controller-level one; details and the full matrix: [roles-permissions.md](roles-permissions.md).

### 4.1 Auth — `/auth`

| Method | Path | Roles | Body / Query | Returns |
|---|---|---|---|---|
| POST | `/auth/login` | public (rate limited 10/min/IP) | `{ login, password }` | `{ accessToken, expiresIn: number(sec), user: User }` + `Set-Cookie: shifoxona_rt` |
| POST | `/auth/login/verify` | public (rate limited) | `{ challengeId, code }`: second step when `/auth/login` answered with a challenge instead of tokens; `code` is the app's 6 digits, a recovery code (`XXXX-XXXX-XXXX-XXXX`) or the Telegram code | same as login |
| POST | `/auth/login/telegram` | public (rate limited) | `{ challengeId }`: a super admin with an app asks for a Telegram code instead (only when the challenge says `telegramAvailable`) | new challenge |
| POST | `/auth/refresh` | public | cookie `shifoxona_rt` (legacy: `{ refreshToken }`) | same as login |
| POST | `/auth/logout` | any | cookie `shifoxona_rt` | `{ ok: true }`, cookie cleared |
| GET | `/auth/me` | any | – | `User` |
| POST | `/auth/change-password` | any | `{ oldPassword, newPassword }` (min 8, letter+digit) | `{ ok: true }` — also revokes other refresh tokens |
| GET | `/auth/two-factor` | any | – | own state: enabled, required, since, recovery codes left |
| POST | `/auth/two-factor/start` | any staff | `{ password, code? }` (`code` when an app is already connected) | secret and `otpauth://` address for the QR, drawn in the browser |
| POST | `/auth/two-factor/enable` | any staff | `{ code }`: first code of the new app; ends all other sessions | recovery codes (shown once) and new tokens |
| POST | `/auth/two-factor/recovery-codes` | any staff | `{ password, code }`: replaces the old recovery codes | `{ recoveryCodes }` |
| POST | `/auth/two-factor/disable` | any staff | `{ password, code }`; refused while the role must use it | `{ ok: true }` |
| GET / PUT | `/two-factor/policy` | SUPER_ADMIN | `{ accountTypes, roleIds }`: who must use it (empty by default, never `KIOSK`) | policy with counts |

### 4.2 Profile — `/profile`

| GET | `/profile` | any | – | `User` |
| PATCH | `/profile` | any | `{ firstName?, lastName?, middleName?, phone?, email?, address?, birthDate?, gender?, avatar? }` | `User` |
| GET | `/profile/login-history` | any | list params | `LoginHistory[]` paginated |

### 4.3 Users (staff) — `/users` (`STAFF_VIEW` to read, `STAFF_MANAGE` to write)

| GET | `/users` | STAFF_VIEW | list + `role?`, `status?` ; sortBy: `createdAt,lastName,login,role` | `User[]` |
| GET | `/users/:id` | STAFF_VIEW | | `User` |
| POST | `/users` | STAFF_MANAGE | `CreateUserDto` = User profile fields + `login`, `password`, `role`, `status?`, `roleId?` (permission role, STAFF/DOCTOR; **super admin only**, otherwise 403), `doctor?: { specialty, roomNumber, workSchedule?, serviceIds?: string[] }` (required when role=DOCTOR). Creating a `SUPER_ADMIN` needs a super admin | `User` |
| PATCH | `/users/:id` | STAFF_MANAGE | partial of profile fields + `role?`, `status?`, `roleId?` (super admin only) (no password). Only a super admin edits `SUPER_ADMIN` accounts; the last active super admin cannot be demoted/deactivated (409) | `User` |
| POST | `/users/:id/reset-password` | SUPER_ADMIN | `{ newPassword }` → sets `mustChangePassword=true`, revokes tokens | `{ ok: true }` |
| POST | `/users/:id/two-factor/reset` | SUPER_ADMIN | disconnects the person's app and recovery codes and ends their sessions; not for oneself | `{ ok: true }` |
| DELETE | `/users/:id` | STAFF_MANAGE | soft-deactivate (status=INACTIVE, revokes tokens). Cannot delete self. | `{ ok: true }` |
| GET | `/users/:id/login-history` | STAFF_VIEW | list params | `LoginHistory[]` — 404 for a super admin account when the caller is not a super admin |

Users have `branchId` (null = head office); create and update accept it. Only a super admin places people in the head office, `DOCTOR` and `KIOSK` always need a branch, and a branch employee can only use their own.

### 4.3a Branches and regions — `/branches`, `/geo`

| GET | `/branches` | any account | | `Branch[]` the caller may work in |
| GET | `/branches/manage` | SUPER_ADMIN | | `Branch[]` with `staffCount` |
| POST | `/branches` | SUPER_ADMIN | `code`, `name`, `regionId?`, `districtId?`, `address?`, `phone?` | `Branch` |
| PATCH | `/branches/:id` | SUPER_ADMIN | partial + `isActive?` (the main branch cannot be closed) | `Branch` |
| GET | `/geo/regions` | any account | | regions of Uzbekistan with their districts and cities (`units`) |

### 4.4 Doctors — `/doctors`

| GET | `/doctors` | DOCTORS_VIEW or PAYMENTS_CREATE or APPOINTMENTS_VIEW | list + `serviceId?`, `departmentId?`, `available?=true` ; includes `user`, `services` | `Doctor[]` |
| GET | `/doctors/me` | DOCTOR | | `Doctor` (with services) |
| GET | `/doctors/:id` | DOCTORS_VIEW or PAYMENTS_CREATE or APPOINTMENTS_VIEW | | `Doctor` |
| PATCH | `/doctors/:id` | DOCTORS_MANAGE | `{ specialty?, roomNumber?, workSchedule?, isAvailable? }` (room change is audited) | `Doctor` |
| PATCH | `/doctors/me/availability` | DOCTOR | `{ isAvailable: boolean }` | `Doctor` |
| PUT | `/doctors/:id/services` | DOCTORS_MANAGE | `{ serviceIds: string[] }` (replace set) | `Doctor` |

### 4.5 Departments — `/departments`

| GET | `/departments` | any authenticated | list + `isActive?` (no pagination if `all=true`) | `Department[]` |
| GET | `/departments/:id` | any | | `Department` |
| POST | `/departments` | SERVICES_MANAGE | `{ name, nameRu?, code, queuePrefix, description?, isActive?, sortOrder? }` | `Department` |
| PATCH | `/departments/:id` | SERVICES_MANAGE | partial | `Department` |
| DELETE | `/departments/:id` | SERVICES_MANAGE | deactivates (isActive=false); 409 if has active services? No — deactivates department only | `{ ok: true }` |

### 4.6 Services — `/services`

| GET | `/services` | any authenticated | list + `departmentId?`, `isActive?`, `all=true` (unpaginated) ; sortBy `createdAt,name,price,code` | `Service[]` (with department, doctors) |
| GET | `/services/:id` | any | | `Service` |
| POST | `/services` | SERVICES_MANAGE | `{ departmentId, name, nameRu?, code, price, durationMinutes, description?, isActive?, doctorIds?: string[] }` | `Service` |
| PATCH | `/services/:id` | SERVICES_MANAGE | partial; price change → `ServicePriceHistory` row + audit `PRICE_CHANGE` | `Service` |
| DELETE | `/services/:id` | SERVICES_MANAGE | deactivate | `{ ok: true }` |
| PUT | `/services/:id/doctors` | SERVICES_MANAGE | `{ doctorIds: string[] }` | `Service` |
| GET | `/services/:id/price-history` | SERVICES_MANAGE | | `ServicePriceHistory[]` |

### 4.7 Patients — `/patients`

| GET | `/patients` | PATIENTS_VIEW | list + `gender?`, `ageFrom?`, `ageTo?`, `dateFrom?`, `dateTo?` (createdAt). `search` matches name / phone / patientCode / passport / organization-contract number or organization name | `Patient[]` (each with `orgContracts`) |
| GET | `/patients/:id` | PATIENTS_VIEW or DOCTOR (own queue) | | `Patient` |
| GET | `/patients/:id/history` | PATIENTS_VIEW or DOCTOR (own queue) | | `{ payments: Payment[], tickets: QueueTicket[], visits: Visit[] }` — visits without texts; `payments` is empty without PAYMENTS_VIEW and limited to the caller's payment departments |
| GET | `/patients/check-duplicates` | PATIENTS_VIEW | `phone?`, `firstName?`, `lastName?`, `birthDate?`, `passport?` | `Patient[]` |
| POST | `/patients` | PATIENTS_CREATE | Patient fields (firstName, lastName required; phone required; `regionId?`, `districtId?` from `/geo/regions`) | `Patient` |
| PATCH | `/patients/:id` | PATIENTS_NAME_EDIT | partial | `Patient` |
| DELETE | `/patients/:id` | PATIENTS_DELETE | only a patient without history; the organization-contract list rows go with the patient. Audit `DELETE` | `{ ok: true }` — `409 PATIENT_HAS_HISTORY` if the patient has a payment (deleted ones too), ticket, visit or package contract |
| POST | `/patients/import?dryRun=true\|false` | PATIENTS_IMPORT | `multipart/form-data`, field `file`: `.xlsx`, `.xls` or `.csv`, ≤ 15 MB, ≤ 5 000 rows. `dryRun` defaults to `true` (preview only, nothing is written); `dryRun=false` writes all new patients in one transaction (audit `IMPORT`) | `PatientImportResult` (HTTP 200) |

```ts
interface PatientImportResult {
  total: number                  // data rows read
  toCreate: number               // new patients after de-duplication
  duplicatesInDb: number         // same person already exists (rule of /patients/check-duplicates) → skipped
  duplicatesInFile: number       // repeated inside the file → merged/skipped
  skipped: number                // rows without a usable name etc.
  columns: Record<string, string>      // detected field → header of the file
  preview: PersonDraft[]         // first 20 patients to be created
  errors: { row: number; message: string }[]   // at most 50
  created?: number               // only when dryRun=false
}
```

Columns are detected by header (Uzbek/Russian/English names): last name, first name, patronymic (or a full name column), phone (9 digits → `+998…`), birth date (`dd.mm.yyyy`, `yyyy-mm-dd`, Excel date; a year alone → `birthDate = null`, the year only helps duplicate matching), gender, address, passport. Errors: `400` (type/size/empty/over 5 000 rows), `FILE_TOO_COMPLEX`, `503 PARSER_BUSY`.

`errors` also lists duplicate rows (a row repeated in the file or already in the database, with the row number of the first occurrence) besides skipped rows. Matching is patronymic-aware: when both sides have a patronymic and the stems differ, it is a different person.

### 4.8 Kiosk — `/kiosk`, `/kiosk-requests`

| GET | `/kiosk/catalog` | KIOSK or PAYMENTS_CREATE or APPOINTMENTS_VIEW | – | `{ departments: (Department & { services: Service[] })[] }` — only active departments & active services that have ≥1 active doctor |
| POST | `/kiosk/requests` | KIOSK | `{ firstName, lastName, middleName?, phone, birthDate?, gender?, serviceIds: string[] (1..20, unique) }` | `KioskRequest` — emits WS `kiosk:new` to registrars |
| GET | `/kiosk-requests` | APPOINTMENTS_VIEW | list + `status?` (default: NEW,IN_REVIEW), `dateFrom?`, `dateTo?` | `KioskRequest[]` |
| GET | `/kiosk-requests/:id` | APPOINTMENTS_VIEW | includes `matchedPatients` | `KioskRequest` |
| POST | `/kiosk-requests/:id/claim` | APPOINTMENTS_MANAGE | – sets IN_REVIEW (409 if claimed by another registrar within last 10 min) | `KioskRequest` |
| POST | `/kiosk-requests/:id/cancel` | APPOINTMENTS_MANAGE | `{ reason? }` | `KioskRequest` |

### 4.9 Registration checkout (the core business transaction) — `/registrations`

| POST | `/registrations` | PAYMENTS_CREATE (+ PATIENTS_CREATE for a new patient) | `CheckoutDto` | `CheckoutResult` |

```ts
interface CheckoutDto {
  idempotencyKey: string          // uuid generated by client per checkout attempt → duplicate payment protection
  kioskRequestId?: string         // marks request PROCESSED
  appointmentId?: string          // today's appointment: becomes ARRIVED, its ticket gets appointmentAt (not with paymentDate)
  patientId?: string              // existing patient, OR
  patient?: CreatePatientDto      // new patient (one of patientId/patient required)
  items: { serviceId: string; doctorId: string }[]   // 1..20
  method: PaymentMethod           // CASH | CARD | TRANSFER | CONTRACT
  paidAmount: number              // 0..total ; CONTRACT may be 0 (status UNPAID) or full
  contractId?: string             // required when method = CONTRACT: an organization contract from GET /organization-contracts/options (contractNumber/contractOrganization were removed)
  note?: string
}
interface CheckoutResult {
  patient: Patient
  payment: Payment               // with items, contract
  tickets: QueueTicket[]         // one ticket per (doctor) — items grouped by doctor
  receipt: Receipt
}
interface Receipt {
  hospitalName: string; hospitalPhone: string; hospitalAddress: string; header: string; footer: string
  receiptNumber: string; date: string
  patientName: string; patientCode: string
  items: { name: string; price: number; quantity: number; amount: number }[]
  totalAmount: number; paidAmount: number; remainingAmount: number
  method: PaymentMethod; contractNumber: string | null; status: PaymentStatus
  cashier: string
  tickets: { ticketNumber: string; roomNumber: string | null; doctorName: string; departmentName: string; services: string[] }[]
  telegramBotUrl: string | null   // lab results bot link — set while the bot runs and an item's department issues results
  telegramQr: string | null       // PNG data URL of telegramBotUrl (also printed on the receipt PDF)
}
```

All in ONE DB transaction: patient (if new) → payment + items + contract + first transaction → queue tickets (row-locked counter) → kiosk request PROCESSED → audit logs. Validation: services active, doctors active+available (user ACTIVE) and assigned to that service; for `CONTRACT` the organization contract must exist, be active and within its dates (`400 CONTRACT_INACTIVE`) and, if it has a client list, contain the patient (`409 NOT_IN_CONTRACT_LIST`; a patient created in the same checkout is not on any list yet). A new patient needs `PATIENTS_CREATE` in addition to `PAYMENTS_CREATE`. Same `idempotencyKey` again → returns the original result (HTTP 200), never creates a second payment.
After commit: WS `queue:updated` and `kiosk:processed`.

### 4.10 Payments — `/payments`

| GET | `/payments` | PAYMENTS_VIEW | list + `status?`, `method?`, `dateFrom?`, `dateTo?`, `doctorId?`, `serviceId?`, `departmentId?`, `patientId?`, `contractId?` (organization contract) ; sortBy `createdAt,totalAmount,paidAmount` | `Payment[]` (with patient) |
| GET | `/payments/:id` | PAYMENTS_VIEW | | `Payment` (items, transactions, contract, queueTickets) |
| POST | `/payments/:id/pay` | PAYMENTS_CREATE | `{ amount, method, note? }` (partial payment top-up, ≤ remaining) | `Payment` |
| POST | `/payments/:id/refund` | PAYMENTS_EDIT | `{ amount?, reason }` (default full paid amount) → status REFUNDED if all refunded; cancels WAITING tickets on full refund | `Payment` |
| POST | `/payments/:id/cancel` | PAYMENTS_CREATE | `{ reason }` — only when paidAmount = 0 (else must refund); cancels its WAITING/CALLED tickets | `Payment` |
| PATCH | `/payments/:id` | PAYMENTS_EDIT | `EditPaymentDto` (below) | `Payment` |
| DELETE | `/payments/:id` | PAYMENTS_DELETE | `{ reason }` (3..500) — soft delete | `{ ok: true }` |
| GET | `/payments/:id/receipt` | PAYMENTS_VIEW | | `Receipt` |
| GET | `/payments/:id/receipt/pdf` | PAYMENTS_VIEW | `lang=uz|uz-cyrl|ru|en|tr` (default: `Accept-Language` → uz) | `application/pdf` (80mm thermal layout) |
| GET | `/payments/:id/online` | PAYMENTS_VIEW | | `OnlinePaymentView` — providers switched on, why it cannot be paid online (`blocked`), attempts |
| POST | `/payments/:id/online/links` | PAYMENTS_CREATE | – | `OnlineLink[]` — Payme / Click link and QR for the amount left; `409 ONLINE_PAYMENTS_OFF` / `ONLINE_NOT_PAYABLE` |
| POST | `/payments/:id/online/:onlineId/release` | PAYMENTS_CREATE | – | `OnlinePaymentView` — gives up an unfinished attempt; `409 ONLINE_ALREADY_FINISHED` |

Provider callbacks (public, authenticated by the provider's own key or signature, provider reply format): `POST /pay/payme`, `POST /pay/click/prepare`, `POST /pay/click/complete`. See [online-payments.md](online-payments.md).

**Edit — `PATCH /payments/:id`.** Corrects a payment of the same day, with a mandatory reason; the old values stay in the audit log and `editedAt/editedBy/editReason` are set on the payment.

```ts
interface EditPaymentDto {
  reason: string                                   // 3..500, required
  method?: PaymentMethod                           // CASH | CARD | TRANSFER | CONTRACT
  contractId?: string                              // required when the new method is CONTRACT (organization contract)
  paidAmount?: number                              // 0..new total; default min(current paid, new total)
  items?: { serviceId: string; doctorId: string }[]   // 1..20, replaces the services; tickets are re-issued with new numbers
}
```

Rules (violations → `409 PAYMENT_NOT_EDITABLE` with `details.reason`): not deleted (`DELETED`), not `CANCELLED`, not a package-contract payment (that is `409 CONTRACT_PAYMENT_LOCKED`), no refund yet (`REFUNDED`), every money movement on the day the payment was created (`LATER_MOVEMENTS`), and — when `method` or `paidAmount` changes — at most one `PAYMENT` movement (`MULTIPLE_MOVEMENTS`; that movement is corrected in place and keeps its date and author). Changing `items` needs all tickets `WAITING`/`CANCELLED` and no visit (else `409 TICKETS_IN_PROGRESS`). If the creation day or any movement day is closed → `409 DAY_CLOSED`. Contract checks of checkout apply (`CONTRACT_INACTIVE`, `NOT_IN_CONTRACT_LIST`). WS `queue:updated`, `payment:updated` after commit.

**Delete — `DELETE /payments/:id`.** Sets `deleted_at/by/reason`. The payment, its items and movements disappear from lists, `GET /payments/:id` (404), reports, dashboard, exports, patient history and day close. `WAITING`/`CALLED`/`SKIPPED` tickets are cancelled; finished visits stay. Blocked by `409 TICKETS_IN_PROGRESS` (an `IN_PROGRESS` ticket), `409 DAY_CLOSED`, and for package-contract payments (`409 CONTRACT_PAYMENT_LOCKED`). `POST /payments/:id/cancel` also returns `409 DAY_CLOSED` when the payment belongs to a closed day; `pay` and `refund` are new money movements and stay allowed after the close (the day shows them as `closedAfter`).

### 4.11 Queues — `/queues`

| GET | `/queues` | APPOINTMENTS_VIEW or APPOINTMENTS_MANAGE or DOCTOR (own tickets) | list + `status?` (comma separated), `date?` (default today), `doctorId?`, `departmentId?` ; sortBy `createdAt,sequence` | `QueueTicket[]` |
| GET | `/queues/my` | DOCTOR | `date?` — today's tickets for this doctor, ordered: CALLED/IN_PROGRESS first, then WAITING by sequence, then others | `QueueTicket[]` (with patient) |
| GET | `/queues/board` | **public** | `branch` (code; optional with one open branch), `departmentId?` | `QueueBoard` (no personal data) with `branch: { id, code, name }` |
| GET | `/queues/:id` | APPOINTMENTS_VIEW or APPOINTMENTS_MANAGE or DOCTOR (own) | | `QueueTicket` |
| POST | `/queues/:id/call` | APPOINTMENTS_MANAGE or DOCTOR (own) | – WAITING/SKIPPED/CALLED(re-call) → CALLED; sets calledAt, calledCount++, roomNumber from doctor | `QueueTicket` ; WS `queue:called` |
| POST | `/queues/:id/start` | DOCTOR (own ticket) or SUPER_ADMIN — not APPOINTMENTS_MANAGE | CALLED → IN_PROGRESS; creates `Visit` | `QueueTicket` |
| POST | `/queues/:id/complete` | DOCTOR (own ticket) or SUPER_ADMIN — not APPOINTMENTS_MANAGE | IN_PROGRESS → COMPLETED; body `{ complaint?, diagnosis?, notes? }` (older clients; the cabinet writes a visit note, see 4.20j) closes Visit | `QueueTicket` |
| POST | `/queues/:id/skip` | APPOINTMENTS_MANAGE or DOCTOR (own) | WAITING/CALLED → SKIPPED (patient did not come) | `QueueTicket` |
| POST | `/queues/:id/requeue` | APPOINTMENTS_MANAGE or DOCTOR (own) | SKIPPED → WAITING | `QueueTicket` |
| POST | `/queues/:id/cancel` | APPOINTMENTS_MANAGE | `{ reason? }` any non-final → CANCELLED | `QueueTicket` |
| POST | `/queues/:id/transfer` | APPOINTMENTS_MANAGE | `{ doctorId }` WAITING/SKIPPED only, doctor must provide the ticket's services | `QueueTicket` |

Invalid status transition → 409 `CONFLICT`. A doctor may have at most one ticket in `IN_PROGRESS` at a time (409).

```ts
interface QueueBoard {
  current: { ticketNumber: string; roomNumber: string | null; departmentName: string; doctorName: string; calledAt: string; status: 'CALLED'|'IN_PROGRESS' }[]  // latest first, max 12
  waiting: { ticketNumber: string; departmentName: string; roomNumber: string | null }[]   // next 20 by createdAt
  settings: { hospitalName: string; voiceAnnouncements: boolean; announcementLanguage: 'uz'|'ru' }
  serverTime: string
}
```

### 4.12 Reports — `/reports` (`REPORTS_DAILY` / `REPORTS_MONTHLY` / `REPORTS_YEARLY`)

| GET | `/reports/dashboard` | REPORTS_DAILY | – | `DashboardStats` |
| GET | `/reports/revenue` | REPORTS_DAILY / MONTHLY / YEARLY by `period` | `period`, `dateFrom?`, `dateTo?` | `RevenuePoint[]` — `daily`/`weekly` need `REPORTS_DAILY`, `monthly` `REPORTS_MONTHLY`, `yearly` `REPORTS_YEARLY` (else 403) |
| GET | `/reports/payments` | any REPORTS_* | same filters as `/payments` | `{ items: Payment[], summary: RevenueSummary }` paginated (`meta`) |
| GET | `/reports/services` | any REPORTS_* | `dateFrom?`, `dateTo?`, `departmentId?` | `ServiceStat[]` |
| GET | `/reports/doctors` | any REPORTS_* | `dateFrom?`, `dateTo?` | `DoctorStat[]` |
| GET | `/reports/departments` | any REPORTS_* | `dateFrom?`, `dateTo?` | `DepartmentStat[]` |
| GET | `/reports/month-compare` | REPORTS_MONTHLY | `month?` (`YYYY-MM`, default the current month) | `MonthComparison` — `400 MONTH_IN_FUTURE` |
| GET | `/reports/branches` | any REPORTS_*, head office | `dateFrom?`, `dateTo?` | revenue, new patients and completed visits per branch |
| GET | `/reports/queues` | any REPORTS_* | `dateFrom?`, `dateTo?`, `doctorId?`, `departmentId?`, `status?` | `{ items: QueueTicket[], summary: Record<QueueStatus, number> & { avgWaitMinutes: number | null; avgServiceMinutes: number | null } }` paginated |
| GET | `/reports/export/:type` | REPORTS_EXPORT (`audit`: SUPER_ADMIN only; + STAFF_VIEW / PATIENTS_VIEW for `login-history` / `patients`) | `format=xlsx|pdf`, `lang=uz|uz-cyrl|ru|en|tr` (default: `Accept-Language` → uz) + the filters of that report (`type`: ReportType) | file |

Month comparison: a finished month is compared with the whole previous month; the month in progress is compared day for day (1..today against 1..the same day of the previous month, capped at its last day, `partial: true`). Amounts, services and patients follow `/reports/departments` and `/reports/doctors` (billable payments, payment scope applies); for doctors `patients` is the completed queue tickets. A `*Change` is the change in percent with one decimal, `null` when the previous month had nothing. Rows with nothing in either month are left out.

```ts
interface CompareMetrics { amount: number; servicesCount: number; patients: number }
interface CompareRow { id: string; name: string; specialty?: string /* doctors */; current: CompareMetrics; previous: CompareMetrics; amountChange: number | null; servicesChange: number | null; patientsChange: number | null }
interface MonthComparison {
  month: string; previousMonth: string                 // YYYY-MM
  current: { dateFrom: string; dateTo: string }        // inclusive days
  previous: { dateFrom: string; dateTo: string }
  partial: boolean
  totals: Omit<CompareRow, 'id' | 'name' | 'specialty'> // patients = distinct patients over all departments
  departments: CompareRow[]; doctors: CompareRow[]     // by this month's amount, biggest first
}
```

```ts
interface RevenueSummary { cash: number; card: number; contract: number; total: number; refunded: number; count: number; debt: number }
interface DashboardStats {
  today: {
    patients: number          // distinct patients with payment today
    newPatients: number
    services: number          // payment items count today (non-cancelled)
    payments: number          // payments count today
    revenue: RevenueSummary   // by transactions (PAYMENT - REFUND) today
    waiting: number           // tickets WAITING today
    inProgress: number
    completed: number
    activeDoctors: number     // doctors isAvailable & user ACTIVE
    pendingKioskRequests: number
  }
  revenueLast30Days: RevenuePoint[]
  paymentMethods: { method: PaymentMethod; amount: number; count: number }[]   // current month
  topServices: ServiceStat[]      // current month, top 10
  doctors: DoctorStat[]           // current month
  departments: DepartmentStat[]   // current month
}
interface RevenuePoint { period: string /* '2026-10-01' | '2026-W40' | '2026-10' | '2026' */; cash: number; card: number; contract: number; total: number; count: number }
interface ServiceStat { serviceId: string; name: string; code: string; departmentName: string; count: number; amount: number }
interface DoctorStat { doctorId: string; name: string; specialty: string; roomNumber: string; servicesCount: number; patientsServed: number; amount: number }
interface DepartmentStat { departmentId: string; name: string; servicesCount: number; amount: number; patients: number }
```

Revenue is computed from `payment_transactions` (cash-flow basis: PAYMENT adds, REFUND subtracts) grouped by the transaction's method. Export headers show the filter period and totals, e.g. "01.09.2026 - 30.09.2026 · Jami bemorlar · Jami xizmatlar · Jami tushum".

### 4.13 Audit & login history (`SUPER_ADMIN`, `STAFF_VIEW`)

| GET | `/audit` | SUPER_ADMIN | list + `action?`, `module?`, `userId?`, `entityId?`, `dateFrom?`, `dateTo?` | `AuditLog[]` |
| GET | `/login-history` | STAFF_VIEW | list + `userId?`, `success?`, `dateFrom?`, `dateTo?` | `LoginHistory[]` |

### 4.14 Settings — `/settings`

| GET | `/settings` | any authenticated | | `SystemSettings` |
| GET | `/settings/public` | public | | `Pick<SystemSettings,'hospitalName'|'logo'|'phone'|'address'|'currency'|'timezone'|'voiceAnnouncements'|'announcementLanguage'>` |
| PATCH | `/settings` | SUPER_ADMIN | partial `SystemSettings`, incl. `contactPanel: { enabled, telegram, instagram, phone, text }` (all five required when the object is sent, each text ≤ 120 chars) | `SystemSettings` |

Queue prefixes are managed per department (`Department.queuePrefix`).

`contactPanel` is not part of `/settings/public`; the panel is shown to logged-in staff on every page from `GET /settings`. `announcementLanguage` accepts `uz`, `ru`, `en`, `tr`.

### 4.15 Health

| GET | `/health` | public | | `{ status: 'ok', db: 'up', redis: 'up'|'down', time }` |

### 4.16 Roles — `/roles` (SUPER_ADMIN)

| Method | Path | Access | Body / Query | Returns |
|---|---|---|---|---|
| GET | `/roles` | SUPER_ADMIN | – (all roles, ordered by name) | `Role[]` |
| POST | `/roles` | SUPER_ADMIN | `{ name (1..80, unique ignoring case), description? (≤ 300), permissions: PermissionCode[], grantable?: PermissionCode[] }` — `grantable` ⊆ `permissions` (else 400) | `Role` — 409 if the name is taken |
| PATCH | `/roles/:id` | SUPER_ADMIN | partial of the above; `permissions` / `grantable`, when sent, replace the whole set (omitted `grantable` keeps the flags of the codes the role still has) | `Role` |
| DELETE | `/roles/:id` | SUPER_ADMIN | users of the role keep their account but lose the role (`roleId = null`) | `{ ok: true }` |

```ts
interface Role {
  id: string; name: string; description: string | null
  isSystem: boolean            // seed preset (Administrator, Registrator) — UI hint only, still editable
  permissions: PermissionCode[]   // catalog order
  grantable: PermissionCode[]     // codes every holder of the role may grant to others (role-level delegation)
  userCount: number
  createdAt: string; updatedAt: string
}
```

Audit module `roles` (`CREATE`/`UPDATE`/`DELETE`).

### 4.17 Permissions — `/permissions`

| Method | Path | Access | Body / Query | Returns |
|---|---|---|---|---|
| GET | `/permissions/catalog` | any | – | `{ section, code, labelUz, labelRu }[]` — the 66 codes in catalog order; sections: `cashDesk, reports, dayClose, patients, medicalRecords, reception, servicesDoctors, staff, contracts, guaranteeLetters, system, labResults, reagents, equipment, control, hygieneTraining, website` |
| GET | `/permissions/users` | super admin or any user with a grantable code — from a `can_grant` grant or from their role (else 403) | list params (`search` by login / name) | `PermissionUserRow[]` paginated — only `STAFF` and `DOCTOR` accounts |
| PUT | `/permissions/users/:userId` | same | `{ permission, enabled, canGrant? }` | `PermissionUserRow` |
| GET | `/permissions/roles` | same | – | `{ id, name, description, permissions, grantable }[]` — roles the caller may assign: super admin all; a delegate the roles whose codes are all in its `grantable` and whose `grantable` is empty |
| PUT | `/permissions/users/:userId/role` | same | `{ roleId: uuid \| null }` | `PermissionUserRow` — 400 for SUPER_ADMIN / KIOSK targets; a delegate gets 403 for its own role or when the current or the new role is not assignable by it; 404 unknown role. Audited (`permissions`, `UPDATE`) |

```ts
interface PermissionUserRow {
  id: string; login: string; firstName: string; lastName: string
  role: Role; roleId: string | null; roleName: string | null
  rolePermissions: PermissionCode[]                       // from the role
  grants: { permission: PermissionCode; canGrant: boolean }[]   // direct grants
}
```

`enabled = true` grants, `false` revokes the direct grant (a role permission stays). `canGrant` (may pass the code on) can be set by a super admin only; omitted = unchanged. A delegate (holds the code with `can_grant`) may grant/revoke that code for others, never for themselves, never `canGrant = true`, and cannot touch a grant that already has `canGrant` (403). Target `SUPER_ADMIN`/`KIOSK` → 400; unknown user → 404. Audit `GRANT` / `REVOKE` (module `permissions`). Changes apply from the next request; realtime rooms from the next socket connection.

### 4.18 Day close — `/day-close` (`DAY_CLOSE`; reopen: `DAY_REOPEN`)

A "day" is a clinic-local calendar day (settings timezone). It contains every non-deleted payment **created** that day plus every payment with a **money movement** that day. Money is counted per movement method (`payment_transactions.method`), not per `payments.method`.

| Method | Path | Access | Body / Query | Returns |
|---|---|---|---|---|
| GET | `/day-close` | DAY_CLOSE | `date?` (`YYYY-MM-DD`, default today), `method?`, `departmentId?`, `contractId?` | `DayCloseView` |
| POST | `/day-close/export` | DAY_CLOSE | `{ date, items: ClosureLine[] }` | `.xlsx` file `kun-YYYY-MM-DD.xlsx` (HTTP 200, nothing is saved) |
| POST | `/day-close` | DAY_CLOSE | `{ date, items: ClosureLine[], note? (≤ 500) }` | 201 `DayClosure` |
| DELETE | `/day-close/:date` | DAY_REOPEN | – | `{ ok: true }` — reopens (404 if the day is not closed); audit `DAY_REOPEN` |

```ts
interface ClosureLine {
  paymentId: string
  method: PaymentMethod            // one of the payment's dayByMethod keys
  paymentItemId?: string | null    // a service line; only for a payment paid by a single method that day
  amount: number                   // money actually in the cash desk, signed like the (payment, method) day net: 0..net when positive, net..0 when negative (refund paid out today for an earlier payment), ≤ 2 decimals
}
interface DayCloseView {
  date: string
  closure: DayClosure | null       // with items when closed
  payments: DayClosePayment[]
  recent: DayClosure[]             // last 30 closures
}
interface DayClosure {
  id: string; date: string; total: number; paymentsCount: number
  byMethod: Record<'CASH'|'CARD'|'TRANSFER'|'CONTRACT', number>
  note: string | null; closedBy?: Pick<User,'id'|'firstName'|'lastName'>; closedAt: string
  items?: { id: string; paymentId: string; paymentItemId: string | null; label: string; method: PaymentMethod; amount: number }[]
}
interface DayClosePayment {
  paymentId: string; receiptNumber: string; createdAt: string
  createdOnDay: boolean            // false = created earlier, money arrived that day
  patient: { id: string; patientCode: string; fullName: string }
  paymentMethod: PaymentMethod     // checkout method — information only
  status: PaymentStatus; totalAmount: number
  dayByMethod: Partial<Record<PaymentMethod, number>>   // signed net (PAYMENT − REFUND) per method on that day; negative when a refund of an earlier payment was paid out that day
  contract: { id: string; contractNumber: string; organization: string | null } | null
  closedAfter: boolean             // created or got money after the day was closed
  items: { paymentItemId: string; serviceName: string; departmentId: string; departmentName: string; doctorName: string; amount: number }[]
}
```

Line validation (`400`): at least one line; the payment must be in that day's set; `method` must be in its `dayByMethod`; a service line only for a single-method payment and an item of that payment; the sum of one `(payment, method)` stays between 0 and `dayByMethod[method]` (negative net: between it and 0); a future date is refused; a malformed date is refused. Closing an already closed day → `409 DAY_ALREADY_CLOSED`.
Only CASH is listed and closed: `dayByMethod` holds the cash net, card / transfer / contract money is left out. On the Reports page confirmed cash is shown as CARD.
After closing, existing payments/movements of that day cannot be edited, deleted or cancelled (`409 DAY_CLOSED`). New money (checkout, top-up, refund, package-contract payment) is still accepted and shows as `closedAfter` until the day is reopened and closed again. Audit `DAY_CLOSE` / `EXPORT` (module `day-close`).

### 4.19 Organization contracts — `/organization-contracts`

Contracts with paying organizations (table `contracts`; "Tashkilot shartnomalari" — not the patient package contracts of `/patient-contracts`). A contract may have a document file and a **client list** (patients); a contract with a non-empty list admits only listed patients, one without a list admits everyone.

| Method | Path | Access | Body / Query | Returns |
|---|---|---|---|---|
| GET | `/organization-contracts` | CONTRACTS_VIEW | list + `search` (number, organization), `active?` (bool); sortBy `createdAt,contractNumber,organization,endDate` | `OrgContractView[]` |
| GET | `/organization-contracts/options` | PAYMENTS_CREATE or PAYMENTS_EDIT or CONTRACTS_VIEW | `patientId?` | `OrgContractOption[]` — active contracts within their dates only |
| GET | `/organization-contracts/:id` | CONTRACTS_VIEW | – | `OrgContractView` (file metadata, not the file) |
| GET | `/organization-contracts/:id/clients` | CONTRACTS_VIEW | list params; sortBy `createdAt,lastName,position` | `ContractClientView[]` |
| GET | `/organization-contracts/:id/file` | CONTRACTS_VIEW | – | the document, `Content-Disposition: attachment` (UTF-8 name); 404 without a file |
| POST | `/organization-contracts` | CONTRACTS_MANAGE | `multipart/form-data`: text fields `contractNumber` (1..100, unique), `organization` (1..255), `startDate?`, `endDate?` (`YYYY-MM-DD`, inclusive, start ≤ end), `note?` (≤ 2000), `isActive?` (default true), `amountLimit?` (UZS, ≥ 0, 2 decimals; empty = no limit), `alertPercent?` (1..99, default 80) + optional files `contract`, `clients` | `{ contract: OrgContractView, import: ImportResult \| null }` |
| PATCH | `/organization-contracts/:id` | CONTRACTS_MANAGE | JSON: the same text fields, all optional (`amountLimit: null` removes the limit) | `OrgContractView` |
| POST | `/organization-contracts/:id/files` | CONTRACTS_MANAGE | `multipart/form-data`: `contract?` replaces the document, `clients?` adds clients from a list (at least one file) | `{ contract, import }` (HTTP 200) |
| POST | `/organization-contracts/:id/clients` | CONTRACTS_MANAGE | `{ patientId, position? (≤ 150), note? (≤ 300) }` | `ContractClientView` — 409 if already on the list |
| DELETE | `/organization-contracts/:id/clients/:clientId` | CONTRACTS_MANAGE | – | `{ ok: true }` |
| DELETE | `/organization-contracts/:id` | CONTRACTS_MANAGE | – | `{ ok: true }` — `409 CONTRACT_HAS_PAYMENTS` if payments (also deleted) or package contracts reference it: deactivate (`isActive: false`) instead |

Files: `contract` ≤ 15 MB, `pdf, doc, docx, xls, xlsx, jpg, png, webp`; `clients` ≤ 15 MB, `xlsx, xls, csv, docx` (`.doc` → 400 "save as .docx or Excel"). The type is checked by extension, declared MIME and the first bytes. Client rows are matched to patients by normalized last+first name with a compatible phone (last 9 digits) and birth date/year; a matched patient is linked, an unmatched one is created, repeats in the file merge, a row that fits several patients is reported as skipped. Processed in batches of 500 in one transaction; audit `IMPORT` / `UPLOAD` (module `org-contracts`).

```ts
interface OrgContractView {
  id: string; contractNumber: string; organization: string | null
  startDate: string | null; endDate: string | null; isActive: boolean
  usable: boolean                  // active and within its dates today
  note: string | null
  hasFile: boolean; fileName: string | null; fileMime: string | null; fileSize: number | null
  clientsFileName: string | null
  clientsCount: number; paymentsCount: number
  balance: ContractBalance | null  // null when the contract has no amountLimit
  alertPercent: number
  createdBy: { id: string; firstName: string; lastName: string } | null
  createdAt: string; updatedAt: string
}
interface OrgContractOption { id: string; contractNumber: string; organization: string | null; clientsCount: number; balance: ContractBalance | null; isMember?: boolean }  // isMember only with patientId
interface ContractBalance {
  amountLimit: number; used: number; remaining: number  // used = live CONTRACT payments (total − refunded)
  usedPercent: number                                    // one decimal
  level: 0 | 1 | 2                                       // 0 ok, 1 used ≥ alertPercent, 2 nothing left
}
interface ContractClientView {
  id: string; patientId: string; patientCode: string
  firstName: string; lastName: string; middleName: string | null
  phone: string | null; birthDate: string | null; position: string | null; note: string | null; createdAt: string
}
interface ImportResult {
  total: number; created: number; linked: number; alreadyInList: number; skipped: number
  columns: Record<string, string>
  errors: { row: number; message: string }[]   // at most 50; also lists ignored Word tables (client lists)
}
```

Client-list matching is patronymic-aware: when both the row and the patient have a patronymic, different stems mean a different person (a new patient is created). In a Word file, tables without a full-name column header are skipped and listed in `errors` as ignored.

Balance alert: a contract with `amountLimit` is checked 90 s after start and every 5 minutes (and right after a PATCH). When its level rises (ok → past `alertPercent` → used up) and the contract is active, one Telegram message goes to the security chat (`SECURITY_TELEGRAM_*`); the level drops again when payments are refunded or deleted. Alerts never block a payment: the checkout contract picker only shows a warning.

Where the contract is used: `CheckoutDto.contractId`, `EditPaymentDto.contractId`, `CreateContractDto.payerContractId` and `GET /payments?contractId=` all refer to it, and share one rule: unknown/inactive/expired → `400 CONTRACT_INACTIVE`; a contract with a client list and a patient not on it → `409 NOT_IN_CONTRACT_LIST`.

### 4.20 Guarantee letters — `/guarantee-letters`

| Method | Path | Access | Body / Query | Returns |
|---|---|---|---|---|
| GET | `/guarantee-letters` | GUARANTEE_LETTERS_VIEW or GUARANTEE_LETTERS_UPLOAD | list + `kind?` (`TEMPLATE`/`LETTER`), `contractId?`, `search`; sortBy `createdAt,title` | `GuaranteeLetter[]` |
| GET | `/guarantee-letters/:id/file` | VIEW or UPLOAD | – | the file, `Content-Disposition: attachment` |
| POST | `/guarantee-letters` | GUARANTEE_LETTERS_UPLOAD | `multipart/form-data`: `file` (required; `pdf, doc, docx, xls, xlsx, jpg, png, webp`, ≤ 15 MB), `kind` (required), `title?` (1..200, default = file name without extension), `contractId?` (organization contract), `note?` (≤ 500) | `GuaranteeLetter` |
| DELETE | `/guarantee-letters/:id` | GUARANTEE_LETTERS_UPLOAD | – | `{ ok: true }` |

```ts
interface GuaranteeLetter {
  id: string; title: string; kind: GuaranteeLetterKind; note: string | null
  fileName: string; fileMime: string; fileSize: number
  contract: { id: string; contractNumber: string; organization: string | null } | null
  createdBy: { id: string; firstName: string; lastName: string } | null
  createdAt: string
}
```

Audit `UPLOAD` / `DELETE` (module `guarantee-letters`). Deleting an organization contract does not delete its letters (`contract` becomes `null`).

### 4.20a Lab results — `/lab-results`

| Method | Path | Access | Body / Query | Returns |
|---|---|---|---|---|
| GET | `/lab-results` | DOCTOR, LAB_RESULTS_VIEW or LAB_RESULTS_MANAGE | `patientId` (required) | `{ items: LabResult[], telegramLinked: boolean }` — newest first, no file bytes; `telegramLinked`: an active bot chat is verified with the patient's current phone |
| GET | `/lab-results/pending` | DOCTOR | – | `{ enabled, items: PendingResultTicket[] }` — the doctor's own tickets of the last 7 days, `IN_PROGRESS` / `COMPLETED`, department `issuesResults`, without a result (≤ 100); `enabled: false` when the doctor has no service of such a department |
| GET | `/lab-results/:id/file` | as GET list | – | the file, `Content-Disposition: attachment` |
| POST | `/lab-results` | DOCTOR (only to a ticket of their own queue) or LAB_RESULTS_MANAGE (any patient, ticket optional) | `multipart/form-data`: `file` (required; `pdf, jpg, png, webp`, ≤ 15 MB), `patientId`, `queueTicketId?` (must belong to the patient), `title?` (1..200, default = the ticket's service names, else the file name), `note?` (≤ 500, shown to the patient) | `LabResult` |
| DELETE | `/lab-results/:id` | LAB_RESULTS_MANAGE or the uploader | – | `{ ok: true }` — the bot deletes the sent message (or, after 48 h, tells the chat the result was withdrawn) |

```ts
interface LabResult {
  id: string; patientId: string; queueTicketId: string | null; ticketNumber: string | null
  title: string; note: string | null; fileName: string; fileMime: string; fileSize: number
  createdBy: { id: string; firstName: string; lastName: string } | null
  createdAt: string
  delivery: { sent: number; failed: number }   // Telegram chats reached / not reached
}
interface PendingResultTicket {
  ticketId: string; ticketNumber: string; queueDate: string; status: QueueStatus
  patient: { id: string; patientCode: string; firstName: string; lastName: string; middleName: string | null }
  services: string[]; startedAt: string | null; completedAt: string | null
}
```

Audit `UPLOAD` / `DELETE` (module `lab-results`). After the upload commits, the Telegram bot sends the file to every active chat verified with the patient's current phone (once per chat — `lab_result_deliveries`).

### 4.20b Telegram bot — `/telegram-bot`

| Method | Path | Access | Returns |
|---|---|---|---|
| GET | `/telegram-bot/status` | SUPER_ADMIN | `{ enabled, running, username }` — `enabled`: `TELEGRAM_BOT_TOKEN` is set; `running`: connected to Telegram |
| GET | `/sms/status` | SUPER_ADMIN | `{ state: OFF/TEST/ON, sent, delivered, failed, queued, lastError }`: messages of the last 7 days, see [sms.md](sms.md) |

The bot itself talks to Telegram by long polling (no inbound endpoint). Patients: `/start` → language (uz / ru) → the bot asks for *last name + first name + birth year* (when `telegramSearchEnabled` is on — the main way): exact match, Latin / Cyrillic, two namesakes → asks for the patronymic; the patients found stay openable for 30 minutes. A result opens only when the patient's phone number in the clinic is the chat's own number shared through Telegram; a typed phone number is rejected. "Share my number" (only their **own** contact is accepted) → results of every patient registered with that phone, new ones pushed as they are uploaded. Typed searches are limited to 5 per 10 minutes and 20 per day per Telegram user; every such access written to the audit log as `BOT_ACCESS` (module `telegram-bot`).

Two more buttons: "My queue" (today's tickets of the verified number, the room and how many people are ahead) and "Address and phone" (active branches). When a ticket is called, its patient's chats get a message.

### 4.20b-1 Staff bot — `/staff-bot`

| Method | Path | Access | Returns |
|---|---|---|---|
| GET | `/staff-bot` | any signed-in user | `{ enabled, running, username, link }` — `link`: the caller's own connection or `null` |
| POST | `/staff-bot/link` | any signed-in user | One-time `https://t.me/...` link, valid for 10 minutes. 409 `STAFF_BOT_OFF` while the bot is not running |
| DELETE | `/staff-bot/link` | any signed-in user | `{ ok: true }` |

Sections follow the user's current permissions, checked on every request. The connection is dropped when the user's sessions are revoked. No patient name, phone or result is sent. Audit module: `staff-bot`. See [telegram-bots.md](telegram-bots.md).

### 4.20c Reagent stock — `/reagents`

Reagents and other consumables with a running stock (`reagents`) and an append-only ledger (`reagent_movements`). The stock changes only through movements; a mistake is fixed by a new movement. Rights: `REAGENTS_VIEW` (read), `REAGENTS_STOCK` (record receipts and usage), `REAGENTS_MANAGE` (the list itself; also records movements). The Administrator preset role gets all three.

| Method | Path | Access | Body / Query | Returns |
|---|---|---|---|---|
| GET | `/reagents` | any REAGENTS_* | list + `search`, `departmentId?`, `status?` (`ok`/`low`/`out`), `active?`; sortBy `name,quantity,updatedAt,createdAt` (default `name` ASC) | `ReagentView[]` |
| GET | `/reagents/summary` | any REAGENTS_* | – | `{ total, low, out }` over active reagents |
| GET | `/reagents/:id` | any REAGENTS_* | – | `ReagentView` |
| GET | `/reagents/:id/movements` | any REAGENTS_* | list + `type?`; newest first | `ReagentMovementView[]` |
| POST | `/reagents` | REAGENTS_MANAGE | `{ name (1..200, unique ignoring case), unit (1..30), departmentId?, minQuantity? (≥ 0, 3 decimals), note?, isActive?, initialQuantity? }` — the opening stock is the first `IN` movement | `ReagentView` — `409 REAGENT_NAME_TAKEN` |
| PATCH | `/reagents/:id` | REAGENTS_MANAGE | the same fields except `initialQuantity`, all optional | `ReagentView` |
| POST | `/reagents/:id/movements` | REAGENTS_STOCK or REAGENTS_MANAGE | `{ type: 'IN' \| 'OUT' \| 'ADJUST', quantity, note? }` — IN/OUT: amount > 0; ADJUST: the counted stock (≥ 0) and `note` is required | `ReagentView` — `409 REAGENT_NOT_ENOUGH` (OUT above stock), `409 REAGENT_INACTIVE` |

```ts
interface ReagentView {
  id: string; name: string; unit: string
  department: { id: string; name: string; code: string } | null
  quantity: number; minQuantity: number
  level: 0 | 1 | 2                 // 0 ok, 1 quantity ≤ minQuantity (minQuantity > 0), 2 nothing left
  note: string | null; isActive: boolean
  createdBy: UserRef | null; createdAt: string; updatedAt: string
}
interface ReagentMovementView { id: string; type: 'IN' | 'OUT' | 'ADJUST'; change: number /* signed */; balanceAfter: number; note: string | null; createdBy: UserRef | null; createdAt: string }
```

Low-stock alert: when a movement or an edit raises an active reagent's level (ok → low → out), one Telegram message goes to the security chat (`SECURITY_TELEGRAM_*`); the level drops again after a receipt. Movements lock the reagent row, so two users cannot take the same stock twice. Audit module `reagents`.

### 4.20d Sampling acts — `/sampling-acts`

Samples taken at an organization's site (water, food, air, surface swabs, sterility). An act is registered together with its samples; each one is an ordinary lab sample (`/lab-samples`) with a barcode and the same statuses, but with `act` and `object` set and `patient: null`. `GET /lab-samples?source=PATIENT|ACT` filters by origin. See [sampling-acts.md](sampling-acts.md).

| Method | Path | Access | Body / Query | Returns |
|---|---|---|---|---|
| GET | `/sampling-acts` | SAMPLES_VIEW, SAMPLES_MANAGE, LAB_RESULTS_VIEW or LAB_RESULTS_MANAGE | list + `dateFrom?`, `dateTo?` (delivery day), `contractId?`, `search?` (number, organization, site) | `SamplingActListItem[]` with sample counts by status |
| GET | `/sampling-acts/organizations` | SAMPLES_MANAGE | – | `{ contractId, contractNumber, organization }[]` — contracts valid today |
| GET | `/sampling-acts/:id` | as the list | – | `SamplingActView` with its samples |
| GET | `/sampling-acts/:id/pdf` | as the list | – | the act, A4 landscape |
| POST | `/sampling-acts` | SAMPLES_MANAGE | `{ contractId?, organization? (required without a contract), objectName, address?, sampledAt, deliveredAt, conditions?, reason?, note?, samplerName, samplerPosition?, representativeName?, representativePosition?, samples: 1..50 of { kind, name, samplingPoint?, manufacturer?, producedOn?, productionShift?, batchSize?, batchNumber?, amount?, documentNumber?, packaging?, normativeDocument?, purpose?, note? } }` | `SamplingActView` — `400` when delivery is before sampling or in the future |

### 4.20e Test protocols — `/requirement-sets`, `/test-protocols`

Results of site samples. See [test-protocols.md](test-protocols.md).

| Method | Path | Access | Body / Query | Returns |
|---|---|---|---|---|
| GET | `/requirement-sets` | LAB_TESTS_MANAGE, LAB_REPORTS_ENTER or LAB_REPORTS_APPROVE | `kind?`, `active?` | `RequirementSetView[]` |
| GET | `/requirement-sets/services` | as above | – | services with reagent norms or an analyzer: `{ id, name, code, stages[] }[]` |
| POST / PUT | `/requirement-sets`, `/requirement-sets/:id` | LAB_TESTS_MANAGE | `{ kind, name, objectDocument?, methodDocument?, isActive?, items: 1..100 of { testId, low?, high?, text? }, services?: { serviceId, quantity }[] }` (services left out = unchanged) | `RequirementSetView` |
| GET | `/test-protocols` | LAB_REPORTS_ENTER, LAB_REPORTS_APPROVE, LAB_RESULTS_VIEW or LAB_RESULTS_MANAGE | list + `status?`, `dateFrom?`, `dateTo?`, `search?` | `TestProtocolListItem[]` |
| GET | `/test-protocols/waiting` | as the list | list + `search?` | accepted site samples without a protocol |
| GET | `/test-protocols/:id`, `/:id/pdf` | as the list | – | `TestProtocolView`; the issued PDF or a watermarked preview |
| POST | `/test-protocols` | LAB_REPORTS_ENTER | `{ sampleId, requirementSetId }` | `409 PROTOCOL_EXISTS`, `409 SAMPLE_STATUS` (rejected sample) |
| PUT | `/test-protocols/:id` | LAB_REPORTS_ENTER | `{ objectDocument?, methodDocument?, marking?, conditions?, testedFrom?, testedTo?, note?, values?: { testId, value }[] }` | draft only; `400 REPORT_VALUE` |
| PUT | `/test-protocols/:id/services` | LAB_REPORTS_ENTER | `{ services: { serviceId, quantity: 1..100, stage? }[], reason? }` (the whole list) | draft only; counted by the reagent norms. `400 REASON_REQUIRED` (day already written off), `TOO_OLD`, `NO_STAGES` |
| POST | `/test-protocols/:id/submit` | LAB_REPORTS_ENTER | – | `400 PROTOCOL_INCOMPLETE` |
| POST | `/test-protocols/:id/approve` | LAB_REPORTS_APPROVE | – | `403 SAME_PERSON` |
| POST | `/test-protocols/:id/return`, `/:id/revoke` | LAB_REPORTS_APPROVE | `{ reason }` | `TestProtocolView` |
| DELETE | `/test-protocols/:id` | LAB_REPORTS_ENTER | – | drafts that never had a number |
| GET | `/test-protocols/verify/:code` | public, 30 / min | – | number, date, organization, sample name, approver, clinic |

`PATCH /lab-samples/:id/status` answers `409 SAMPLE_HAS_PROTOCOL` when a protocol already decides the sample's status.

### 4.20f Bacteriology — `/lab-microbiology`, `/lab-reports`

See [microbiology.md](microbiology.md).

| Method | Path | Access | Body / Query | Returns |
|---|---|---|---|---|
| GET | `/lab-microbiology` | DOCTOR, LAB_TESTS_MANAGE, LAB_REPORTS_ENTER or LAB_REPORTS_APPROVE | – | `{ organisms: { id, name, isActive, antibioticIds }[], antibiotics: { id, name, isActive }[] }` |
| POST / PUT | `/lab-microbiology/organisms`, `/organisms/:id` | LAB_TESTS_MANAGE | `{ name, isActive?, antibioticIds? }` (left out = unchanged) | the whole catalog; `409 NAME_TAKEN` |
| POST / PUT | `/lab-microbiology/antibiotics`, `/antibiotics/:id` | LAB_TESTS_MANAGE | `{ name, isActive? }` | the whole catalog; `409 NAME_TAKEN` |
| PUT | `/lab-reports/:id` | as before | also `sensitivityStandard?`, `isolates?: 0..10 of { organismId, quantity?, note?, sensitivities: { antibioticId, zoneMm?, mic?, category?: S, I or R }[] }` (replaces the list) | `LabReportView` with `isolates`, `isPreliminary`, `preliminaries` |
| POST | `/lab-reports/:id/submit` | as before | `{ preliminary? }` | `400 REPORT_EMPTY`, `SENSITIVITY_INCOMPLETE` |
| POST | `/lab-reports/:id/approve` | LAB_REPORTS_APPROVE | – | a preliminary result is stored and the report is a draft again; nothing goes to the patient |
| GET | `/lab-reports/:id/preliminaries/:preliminaryId/pdf` | as the report | – | the PDF as issued; `409 RESULT_UNPAID` |

### 4.20g Hygiene training — `/hygiene-training`

See [hygiene-training.md](hygiene-training.md). Reading needs HYGIENE_TRAINING_MANAGE or HYGIENE_TRAINING_APPROVE.

| Method | Path | Access | Body / Query | Returns |
|---|---|---|---|---|
| GET | `/hygiene-training/programs` | either | – | `Program[]` |
| POST / PUT | `/hygiene-training/programs`, `/programs/:id` | HYGIENE_TRAINING_APPROVE | `{ name, audience?, hours?, passPercent?: 1..100, validityMonths?, certificateTitle?, certificateText?, isActive? }` | `Program`; `409 NAME_TAKEN` |
| GET | `/hygiene-training/organizations` | either | – | contracts valid today |
| GET | `/hygiene-training/groups` | either | list + `status?`, `dateFrom?`, `dateTo?` (first day), `search?` | `GroupListItem[]` |
| GET | `/hygiene-training/groups/:id` | either | – | `GroupView` with `participants` |
| POST / PUT | `/hygiene-training/groups`, `/groups/:id` | HYGIENE_TRAINING_MANAGE | `{ programId (POST only), contractId?, organization?, trainerName, startsOn, endsOn, note?, participants: 0..200 of { fullName, birthDate?, job?, attended?, correct?, total?, passed? } }` (replaces the list) | `GroupView`; `400 TRAINING_SCORE` |
| POST | `/hygiene-training/groups/:id/submit` | HYGIENE_TRAINING_MANAGE | – | `400 TRAINING_INCOMPLETE`, `TRAINING_NOT_FINISHED` |
| POST | `/hygiene-training/groups/:id/return`, `/approve` | HYGIENE_TRAINING_APPROVE | `{ reason }` for return | `403 SAME_PERSON`, `409 CERTIFICATE_FORM_MISSING` |
| DELETE | `/hygiene-training/groups/:id` | HYGIENE_TRAINING_MANAGE | – | drafts only |
| GET | `/hygiene-training/groups/:id/certificates[/:participantId]` | either | – | PDF, one A5 page each |
| GET | `/hygiene-training/certificates` | either | list + `state?` (VALID, EXPIRING, EXPIRED, REVOKED), `search?` | `Certificate[]` |
| POST | `/hygiene-training/certificates/:participantId/revoke` | HYGIENE_TRAINING_APPROVE | `{ reason }` | `GroupView` |

### 4.20h Appointments — `/appointments`

See [appointments.md](appointments.md).

| Method | Path | Access | Body / Query | Returns |
|---|---|---|---|---|
| GET | `/appointments` | APPOINTMENTS_VIEW, APPOINTMENTS_MANAGE or DOCTOR (own) | list + `dateFrom?`, `dateTo?`, `doctorId?`, `status?` (comma separated: BOOKED, ARRIVED, NO_SHOW, CANCELLED); by time | `Appointment[]` |
| GET | `/appointments/doctors` | APPOINTMENTS_VIEW or _MANAGE | – | doctors open for booking with their services |
| GET | `/appointments/slots` | APPOINTMENTS_MANAGE | `doctorId`, `date`, `serviceId?`, `exceptId?` (the appointment being moved) | `{ day, hours: { start, end } or null, lengthMinutes, slots: { time, startsAt }[] }` |
| GET | `/appointments/:id` | APPOINTMENTS_VIEW or _MANAGE | – | `Appointment` |
| POST | `/appointments` | APPOINTMENTS_MANAGE | `{ doctorId, startsAt, serviceId?, note?, patientId? or contactName + contactPhone }` | `Appointment`; `409 SLOT_TAKEN` |
| PATCH | `/appointments/:id` | APPOINTMENTS_MANAGE | `{ doctorId, startsAt, serviceId?, note? }` (left out = cleared) | `409 SLOT_TAKEN`, `APPOINTMENT_CLOSED` |
| POST | `/appointments/:id/cancel`, `/no-show` | APPOINTMENTS_MANAGE | `{ reason? }` / – | `409 APPOINTMENT_CLOSED` |
| GET / PUT | `/appointments/settings/:doctorId` | DOCTORS_MANAGE | `{ enabled, online, slotMinutes, breakStart?, breakEnd?, horizonDays }` | `{ settings, exceptions }` |
| PUT | `/appointments/settings/:doctorId/days` | DOCTORS_MANAGE | `{ day, startTime?, endTime?, note? }`, no hours = day off | also `affected`: bookings that no longer fit |
| DELETE | `/appointments/settings/:doctorId/days/:day` | DOCTORS_MANAGE | – | `{ settings, exceptions }` |

### 4.20i Laboratory registers — `/lab-findings`, `/lab-journals`

See [lab-registers.md](lab-registers.md).

| Method | Path | Permission | Request | Response |
|---|---|---|---|---|
| GET | `/lab-findings` | LAB_FINDINGS_MANAGE | list + `state?` (OPEN, NOTIFIED, NOT_REQUIRED, WITHDRAWN), `dateFrom?`, `dateTo?` (found), `search?` | `Finding[]` with `notifications` |
| GET | `/lab-findings/export` | LAB_FINDINGS_MANAGE | same filters | Excel, audit-logged; `400 PERIOD_TOO_LONG` above 5000 rows |
| POST | `/lab-findings/:id/notifications` | LAB_FINDINGS_MANAGE | `{ recipient, notifiedAt, channel?, reference?, note? }` | `Finding` |
| DELETE | `/lab-findings/:id/notifications/:notificationId` | LAB_FINDINGS_MANAGE | – | `Finding` |
| PUT / DELETE | `/lab-findings/:id/not-required` | LAB_FINDINGS_MANAGE | `{ reason }` for PUT | `Finding`; `409 FINDING_WITHDRAWN` |
| GET | `/lab-journals` | LAB_JOURNALS_VIEW | – | `Journal[]` |
| POST / PUT | `/lab-journals`, `/lab-journals/:id` | LAB_TESTS_MANAGE | `{ name, source: ALL/PATIENT/SITE, serviceIds, columns: 1..30 of { key, title }, isActive? }` | `Journal`; `409 NAME_TAKEN` |
| GET | `/lab-journals/:id/rows` | LAB_JOURNALS_VIEW | list + `dateFrom?`, `dateTo?` (received, default this month, at most a year) | `string[][]`, cells in column order |
| GET | `/lab-journals/:id/export` | LAB_JOURNALS_VIEW | same period | Excel, audit-logged; `400 PERIOD_TOO_LONG` |
| GET | `/lab-journals/statistics[/export]` | LAB_JOURNALS_VIEW | `year?` | approved results by month; Excel |

`PATCH /lab-tests/:id` also takes `positiveAnswers` and `PUT /lab-microbiology/organisms/:id` takes `isReportable`.

### 4.20j Medical records — `/medical-records`

See [medical-records.md](medical-records.md). `Note` = `{ version, complaint?, anamnesis?, findings?, diagnosis?, diagnosisCode?, recommendations? }`.

| Method | Path | Permission | Request | Response |
|---|---|---|---|---|
| GET | `/medical-records/patients/:patientId` | DOCTOR (own queue), MEDICAL_RECORDS_VIEW or _VIEW_ALL | – | `RecordEntry[]`, newest first; `readable: false` = other department, no text. Audit `VIEW` |
| GET | `/medical-records/visits/:visitId/summary` | as above, own department or _VIEW_ALL | – | PDF of a signed note; `409` for a draft. Audit `EXPORT` |
| GET | `/medical-records/templates` | DOCTOR or MEDICAL_TEMPLATES_MANAGE | `forNote?=true` (only those offered in the editor) | `NoteTemplate[]` |
| POST / PUT / DELETE | `/medical-records/templates`, `/medical-records/templates/:id` | MEDICAL_TEMPLATES_MANAGE | `{ name, departmentId?, ...texts of the note }` | `NoteTemplate` |
| GET | `/medical-records/drafts` | DOCTOR | – | own unsigned notes |
| GET | `/medical-records/tickets/:ticketId/note` | DOCTOR (own visit) | – | `MedicalNote` or `null` |
| PUT | `/medical-records/tickets/:ticketId/note` | DOCTOR (own visit) | `Note`, `version` 0 for a new one | `MedicalNote`; `409 NOTE_CHANGED`, `409 NOTE_SIGNED` |
| POST | `/medical-records/tickets/:ticketId/note/sign` | DOCTOR (own visit) | `Note` | saved and signed; same errors |
| POST | `/medical-records/notes/:id/addenda` | DOCTOR (author or doctor of the visit) | `{ text }` | `MedicalNote` with `addenda` |

### 4.20k ELISA and PCR runs — `/lab-runs`

See [lab-runs.md](lab-runs.md).

| Method | Path | Permission | Request | Response |
|---|---|---|---|---|
| GET | `/lab-runs/assays` | LAB_REPORTS_ENTER, LAB_REPORTS_APPROVE or LAB_TESTS_MANAGE | – | `Assay[]` with `rules` and kit `lots` in stock |
| POST / PUT | `/lab-runs/assays`, `/lab-runs/assays/:id` | LAB_TESTS_MANAGE | `{ name, testId, method: ELISA/PCR, controls: 1..10, positiveAnswer, negativeAnswer, greyAnswer?, cutoffControl?, cutoffFactor?, cutoffConstant?, positiveWhen?, greyFrom?, greyTo?, ctPositive?, ctGrey?, internalControlMax?, reagentId?, instruction?, isActive? }` | `400 ASSAY_RULES`, `400 REPORT_VALUE`, `409 NAME_TAKEN` |
| GET | `/lab-runs/options` | as assays | – | `{ tests, reagents, equipment }` to choose from |
| GET | `/lab-runs/samples` | LAB_REPORTS_ENTER or LAB_REPORTS_APPROVE | `assayId`, `barcode?` | samples waiting for the assay, or the one with the barcode |
| GET | `/lab-runs`, `/lab-runs/:id` | LAB_REPORTS_ENTER or LAB_REPORTS_APPROVE | list + `status?` (DRAFT, COMPLETED, CANCELLED), `assayId?`, `dateFrom?`, `dateTo?`, `search?` | `RunListItem[]`, `Run` with `wells` |
| POST / PUT | `/lab-runs`, `/lab-runs/:id` | LAB_REPORTS_ENTER | `{ assayId (POST), day, kitLot?, kitExpiresOn?, equipmentId?, note?, wells: { position, controlCode or sampleId, value?, noSignal?, internalControl? }[] }` (the whole plate) | `Run`, read again; `409 RUN_STATUS` |
| POST | `/lab-runs/:id/complete` | LAB_REPORTS_ENTER | – | `Run`; `400 RUN_INCOMPLETE` |
| POST | `/lab-runs/:id/cancel` | LAB_REPORTS_APPROVE | `{ reason }` | `Run`; `409 RUN_RESULTS_CLOSED` |
| DELETE | `/lab-runs/:id` | LAB_REPORTS_ENTER | – | drafts only |
| GET | `/lab-runs/:id/export` | LAB_REPORTS_ENTER or LAB_REPORTS_APPROVE | – | Excel, audit-logged |

`GET /lab-reports/:id` also returns `runs`: the runs its answers came from.

### 4.20l Critical results — `/lab-critical-alerts`

See [lab-critical.md](lab-critical.md). A doctor sees and acknowledges those of their own queue.

| Method | Path | Permission | Request | Response |
|---|---|---|---|---|
| GET | `/lab-critical-alerts` | DOCTOR, LAB_CRITICAL_ACKNOWLEDGE, LAB_REPORTS_ENTER or LAB_REPORTS_APPROVE | list + `state?` (OPEN, ACKNOWLEDGED, WITHDRAWN), `dateFrom?`, `dateTo?` (raised), `search?` | `CriticalAlert[]` with `items` and `events` |
| GET | `/lab-critical-alerts/open-count` | same | – | `{ count }` |
| GET | `/lab-critical-alerts/export` | same | same filters | Excel, audit-logged; `400 PERIOD_TOO_LONG` |
| POST | `/lab-critical-alerts/:id/informed` | same | `{ recipient, notifiedAt, channel?, note? }` | `CriticalAlert` |
| POST | `/lab-critical-alerts/:id/acknowledge` | DOCTOR or LAB_CRITICAL_ACKNOWLEDGE | `{ note? }` | `CriticalAlert`; `403 SAME_PERSON`, `409 CRITICAL_WITHDRAWN` |

`GET /lab-reports/:id` also returns `critical`: the alert of that result, or `null`.

### 4.20m Comparison with the previous result

See [lab-delta.md](lab-delta.md). `POST` / `PATCH /lab-tests` also take `deltaPercent?`, `deltaAbsolute?`, `deltaDays?`, `deltaAnswer?`. In `GET /lab-reports/:id` each value has `previous`: `{ reportId, date, valueNumeric, valueText, unit, limits: { percent, absolute, answer } or null }` or `null`.

### 4.20n Temperature log — `/temperature-log`

See [lab-temperature.md](lab-temperature.md). Reading needs TEMPERATURE_ENTER, EQUIPMENT_VIEW or EQUIPMENT_MANAGE.

| Method | Path | Permission | Request | Response |
|---|---|---|---|---|
| GET | `/temperature-log` | view | `day?` (today) | `{ day, today, points: (Point & { slots })[] }` |
| GET | `/temperature-log/problems` | view | `month` YYYY-MM | slots in state OUT, MISSED or NOT_MEASURED, each with `point` |
| GET | `/temperature-log/export` | view | `month` | Excel, a sheet per point, audit-logged |
| GET | `/temperature-log/points` | view | – | `Point[]`, closed ones too |
| POST / PUT | `/temperature-log/points`, `/temperature-log/points/:id` | EQUIPMENT_MANAGE | `{ equipmentId, name?, low?, high?, shifts: { name, until }[], weekdays: 1..7[], isActive? }` | `Point` |
| GET | `/temperature-log/points/:id/month`, `…/export` | view | `month` | `{ point, limits, days, totals }`, Excel |
| POST | `/temperature-log/points/:id/readings` | TEMPERATURE_ENTER | `{ day, shift, value?, note?, action? }`; `note` is required without a value | `Slot`; `409 READING_EXISTS` |
| PUT | `/temperature-log/readings/:id` | TEMPERATURE_ENTER | `{ value?, note?, action?, reason }` | `Slot` |
| PUT | `/temperature-log/readings/:id/action` | TEMPERATURE_ENTER or EQUIPMENT_MANAGE | `{ action }` | `Slot` |

### 4.20o Disposal log — `/lab-disposals`

See [lab-disposals.md](lab-disposals.md). Reading needs LAB_DISPOSALS_ENTER, SAMPLES_VIEW or SAMPLES_MANAGE.

| Method | Path | Permission | Request | Response |
|---|---|---|---|---|
| GET | `/lab-disposals` | view | list + `state?` (WAITING, DONE, CANCELLED), `dateFrom?`, `dateTo?`, `search?` | `Disposal[]` with `items` |
| GET | `/lab-disposals/export` | view | same filters | Excel, audit-logged; `400 PERIOD_TOO_LONG` |
| GET | `/lab-disposals/candidates` | LAB_DISPOSALS_ENTER | `olderThanDays?`, `search?` | finished samples not in the log, oldest first, at most 300 |
| GET | `/lab-disposals/options` | LAB_DISPOSALS_ENTER | – | `{ methods, equipment, needsConfirmation }` |
| POST | `/lab-disposals` | LAB_DISPOSALS_ENTER | `{ disposedAt, method, conditions?, equipmentId?, performedBy?, note?, items: { kind: SAMPLE, CULTURE or OTHER, sampleId?, name?, quantity? }[] }` | `Disposal`; `409 SAMPLE_STATUS`, `409 SAMPLE_DISPOSED` |
| POST | `/lab-disposals/:id/confirm` | LAB_DISPOSALS_ENTER | – | `Disposal`; `403 SAME_PERSON`, `409 DISPOSAL_STATE` |
| POST | `/lab-disposals/:id/cancel` | LAB_DISPOSALS_ENTER | `{ reason }` | `Disposal`; `409 DISPOSAL_STATE` |

A sample (`/lab-samples`) also returns `disposal`: `{ id, number, disposedAt }` or `null`.

### 4.20p Samples sent to another laboratory — `/lab-referrals`

See [lab-referrals.md](lab-referrals.md). Reading needs LAB_REFERRALS_MANAGE, SAMPLES_VIEW or SAMPLES_MANAGE.

| Method | Path | Permission | Request | Response |
|---|---|---|---|---|
| GET | `/lab-referrals` | view | list + `state?` (SENT, OVERDUE, RECEIVED, CANCELLED), `dateFrom?`, `dateTo?` (sent), `search?` | `Referral[]`, awaited ones first by due day |
| GET | `/lab-referrals/summary` | view | – | `{ sent, overdue }` |
| GET | `/lab-referrals/export` | view | same filters | Excel, audit-logged; `400 PERIOD_TOO_LONG` |
| GET | `/lab-referrals/samples`, `/lab-referrals/options` | LAB_REFERRALS_MANAGE | `search?` | samples that can be sent; `{ destinations, tests }` |
| POST | `/lab-referrals` | LAB_REFERRALS_MANAGE | `{ sampleIds, destination, testIds, request?, sentAt, dueOn, carriedBy?, doneHere? }` | `Referral[]`, one per sample; without `doneHere` a deducted day is re-counted; `409 SAMPLE_STATUS`, `SAMPLE_DISPOSED`, `ALREADY_SENT` |
| POST | `/lab-referrals/:id/receive` | LAB_REFERRALS_MANAGE | `{ receivedAt, documentNumber?, documentDate?, sampleReturned?, note? }` | `Referral`; `409 RESULT_APPROVED` |
| PATCH | `/lab-referrals/:id/due` | LAB_REFERRALS_MANAGE | `{ dueOn }` | `Referral`; `409 REFERRAL_STATE` |
| POST | `/lab-referrals/:id/cancel` | LAB_REFERRALS_MANAGE | `{ reason }` | `Referral`; `409 REFERRAL_STATE` |

`GET /lab-reports/:id` and `GET /test-protocols/:id` also return `external`: the tests sent to another laboratory, with `receivedAt: null` while the answer is awaited.

### 4.21 System update — `/system` (`SYSTEM_UPDATE`)

The backend does not update itself: it reads the status files published by the host agent `deploy/auto-update.sh` (read-only folder `UPDATE_STATE_DIR`) and writes an "update now" request into `UPDATE_REQUEST_DIR` (see [deployment.md](deployment.md)).

| Method | Path | Access | Body | Returns |
|---|---|---|---|---|
| GET | `/system/update` | SYSTEM_UPDATE | – | `UpdateState` |
| POST | `/system/update` | SYSTEM_UPDATE | – (HTTP 200) | `UpdateState` after the request was written; the agent installs within a minute. Audit `SYSTEM_UPDATE` |

```ts
interface UpdateState {
  supported: boolean         // false until the agent has published a status (not installed / dev machine)
  available: boolean         // a newer commit exists on UPDATE_BRANCH
  current: string | null     // short commit running
  remote: string | null      // short commit of origin/<branch>
  count: number              // commits behind
  checkedAt: string | null
  updateTime: string         // nightly time "HH:MM" (clinic timezone)
  commits: { hash: string; subject: string }[]   // up to 30
  requested: string | null   // content of a pending request (timestamp + login)
  lastUpdate: string | null  // result line of the last run
  lastFailed: boolean        // lastUpdate reports an error
}
```

`POST` errors: `409 UPDATE_AGENT_MISSING` (`supported = false`), `409 NO_UPDATE` (`available = false`), `409 UPDATE_STATE_UNWRITABLE` (request folder not writable).

## 5. Real-time (Socket.IO)

Connect: `io(API_ORIGIN + '/realtime', { path: '/socket.io', auth: { token?: accessToken, branch?: code } })`.
Rooms are per branch: `board` and `perm:<CODE>` below stand for `board:<branchId>` and `perm:<CODE>:<branchId>` (head office: `perm:<CODE>:all`), and every payload also has `branchId`.
Without a token the socket joins only the `board` room of `branch`. With a valid token it auto-joins rooms: `user:<userId>`, `doctor:<doctorId>` for doctors and one `perm:<CODE>` room per effective permission (super admin: all 27). Rooms are fixed at connect time — a permission change reaches the socket after it reconnects.

Server → client events:

| event | rooms | payload |
|---|---|---|
| `queue:updated` | `board`, `perm:APPOINTMENTS_VIEW`, `doctor:<id>` | `{ ticketId, ticketNumber, status, doctorId, departmentId }` — clients refetch |
| `queue:called` | `board`, `perm:APPOINTMENTS_VIEW`, `doctor:<id>` | `{ ticketId, ticketNumber, roomNumber, doctorName, departmentName, calledAt, calledCount }` — board shows + speaks |
| `kiosk:new` | `perm:APPOINTMENTS_VIEW` | `{ id, number, fullName, totalAmount, servicesCount }` |
| `kiosk:updated` | `perm:APPOINTMENTS_VIEW` | `{ id, status }` |
| `payment:updated` | `perm:PAYMENTS_VIEW` | `{ id, status }` |
| `lab:critical` | `perm:LAB_CRITICAL_ACKNOWLEDGE`, `doctor:<id>` of the visit | `{ id, raised }` — clients refetch; `raised` = a new critical value |

Multi-instance: Socket.IO Redis adapter (`REDIS_HOST`) so events reach clients on every backend replica.

## Patient contracts (paket shartnomalar)

Ruxsatlar: ko‘rish — `PAYMENTS_VIEW`; tuzish, tahrirlash, faollashtirish, to‘lash, talon berish va qoralamani bekor qilish — `PAYMENTS_CREATE`; faol shartnomani bekor qilish va qaytarish — `PAYMENTS_EDIT`. Xatolar `error.code`: `CONTRACT_INVALID_STATUS`,
`CONTRACT_NOT_ACTIVE`, `CONTRACT_EXPIRED`, `QUANTITY_EXHAUSTED`, `INSUFFICIENT_PREPAYMENT` (`details.shortfall`),
`CONTRACT_PAYMENT_LOCKED`, `CONTRACT_VISIT_IN_PROGRESS` — hammasi 409.

| So‘rov | Body / query | Javob |
|---|---|---|
| `GET /patient-contracts` | `page, limit, search, status[], paymentStatus[], patientId, dateFrom, dateTo, sortBy (createdAt, contractNumber, totalAmount), sortOrder` | `PatientContractListItem[]` + `meta` |
| `GET /patient-contracts/:id` | — | `PatientContract` (items, summary, payment + transactions, tickets; `scopedPartial` when lines of other departments are left out) |
| `POST /patient-contracts` | `{ patientId, diagnosis, items: [{ serviceId, quantity, price?, doctorId? }], allowCredit?, validUntil?, paymentTerms?, payerContractId? }` (`payerContractNumber`/`payerOrganization` olib tashlangan: to‘lovchi tashkilot `GET /organization-contracts/options?patientId=` dan tanlanadi; faol, muddati ichidagi va ro‘yxatida bemor bor shartnoma bo‘lishi shart, aks holda `400 CONTRACT_INACTIVE` / `409 NOT_IN_CONTRACT_LIST`) | 201 `PatientContract` (DRAFT) |
| `PATCH /patient-contracts/:id` | `CreateContractDto` dan `patientId` siz, hammasi ixtiyoriy (`items` — to‘liq almashtiradi) | `PatientContract` |
| `POST /patient-contracts/:id/activate` | `{ initialPayment?: { amount, method, note? } }` | `PatientContract` (ACTIVE + payment) |
| `POST /patient-contracts/:id/pay` | `{ amount, method, note? }` | `PatientContract` |
| `POST /patient-contracts/:id/use` | `{ idempotencyKey, items: [{ contractItemId, doctorId }] }` | 201 `{ contract, tickets }` |
| `POST /patient-contracts/:id/cancel` | `{ reason }` — ACTIVE uchun `PAYMENTS_EDIT` (qoralama uchun `PAYMENTS_CREATE`); faol ko‘rik bo‘lsa 409 `CONTRACT_VISIT_IN_PROGRESS` | `PatientContract` |
| `POST /patient-contracts/:id/refund` | `{ amount?, method, reason }` — `PAYMENTS_EDIT`, faqat CANCELLED | `PatientContract` |
| `GET /patient-contracts/:id/pdf` | — | `application/pdf` (A4, QR) |
| `GET /contracts/verify/:token` | ommaviy, 30/daqiqa/IP | `{ contractNumber, issuedAt, validUntil, status, patientInitials, clinic: { name, logo, stamp } }` |

Shartnoma faollashtirilganda bitta `Payment` (`method = CONTRACT`, `patientContractId`) yaratiladi; bo‘lib to‘lashlar va
qaytarishlar uning tranzaksiyalari bo‘ladi, shartnomadan berilgan talonlar ham shu to‘lovga bog‘lanadi. `/payments/:id/pay|refund|cancel`
bunday to‘lov uchun `409 CONTRACT_PAYMENT_LOCKED` qaytaradi.
