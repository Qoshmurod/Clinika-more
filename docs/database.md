# Database design

PostgreSQL 16 · TypeORM 0.3 · `synchronize: false` — the schema is owned by migrations
(`backend/src/database/migrations`). Naming: snake_case tables/columns (custom `SnakeNamingStrategy`),
UUID primary keys (`gen_random_uuid()` from `pgcrypto`), money as `numeric(14,2)` (exposed as JSON numbers),
timestamps as `timestamptz` (all "today" logic uses the configured timezone, default `Asia/Tashkent`).

## ER diagram

```mermaid
erDiagram
  users ||--o| doctors : "has profile (role=DOCTOR)"
  users ||--o{ refresh_tokens : sessions
  users ||--o{ login_history : "login attempts"
  users ||--o{ audit_logs : "performed"
  roles ||--o{ role_permissions : "permission codes"
  roles |o--o{ users : "role_id (STAFF / DOCTOR)"
  users ||--o{ user_permissions : "direct grants"
  day_closures ||--|{ day_closure_items : "confirmed lines"
  payments ||--o{ day_closure_items : ""
  contracts ||--o{ contract_clients : "client list"
  patients ||--o{ contract_clients : "listed on"
  contracts |o--o{ guarantee_letters : "optional link"
  doctors ||--o{ doctor_services : provides
  services ||--o{ doctor_services : "provided by"
  departments ||--o{ services : contains
  services ||--o{ service_price_history : "price changes"
  patients ||--o{ payments : pays
  payments ||--|{ payment_items : "line items"
  payments ||--o{ payment_transactions : "money movements"
  contracts ||--o{ payments : "SHARTNOMA"
  services ||--o{ payment_items : ""
  doctors ||--o{ payment_items : "assigned doctor"
  payments ||--o{ queue_tickets : "creates"
  patients ||--o{ queue_tickets : ""
  doctors ||--o{ queue_tickets : ""
  departments ||--o{ queue_tickets : "prefix source"
  queue_tickets ||--|{ queue_ticket_services : ""
  payment_items ||--o| queue_ticket_services : ""
  queue_tickets ||--o| visits : "clinical encounter"
  kiosk_requests ||--|{ kiosk_request_items : ""
  kiosk_requests }o--o| payments : "processed into"
  queue_counters }o..o{ queue_tickets : "number allocation (date, prefix)"
```

## Tables

| Table | Purpose | Key columns / constraints |
|---|---|---|
| `users` | Staff & kiosk accounts | `login` UNIQUE, `role` enum = account type (SUPER_ADMIN/STAFF/DOCTOR/KIOSK), `role_id` → `roles` (ON DELETE SET NULL, STAFF/DOCTOR only), `status` enum, `password_hash` (bcrypt), `must_change_password`, `avatar` (base64 data URL) |
| `roles` | Custom permission roles | `name` varchar(80), UNIQUE on `lower(name)` (`uq_roles_name`), `description`, `is_system` (seed presets Administrator / Registrator; UI hint only), `created_at`, `updated_at` |
| `role_permissions` | Permission codes of a role | PK (`role_id`, `permission`), `role_id` FK CASCADE, `permission` varchar(64) — a code of the in-code catalog (no `permissions` table) |
| `user_permissions` | Direct grants to one account | PK (`user_id`, `permission`), `can_grant` (may pass the code on; set by a super admin only), `granted_by_id` FK SET NULL, `created_at`; `user_id` FK CASCADE |
| `refresh_tokens` | Refresh-token sessions (rotation) | PK = JWT `jti`, `token_hash` (SHA-256), `revoked_at`, `replaced_by_id`, `login_history_id` |
| `user_two_factor` | Authenticator app of an account | PK = `user_id`, `secret` and `pending_secret` (AES-256-GCM), `enabled_at`, `last_used_step` (replay protection), `sessions_ended_at` (older access tokens are refused) |
| `user_recovery_codes` | One-time recovery codes | `code_hash`, `used_at` |
| `two_factor_requirements` | Who must use an app | exactly one of `account_type` / `role_id`; `KIOSK` refused by CHECK |
| `staff_telegram_links` | An employee's Telegram account in the staff bot | PK = `user_id` FK CASCADE, `telegram_user_id` bigint UNIQUE, `chat_id`, `username`, `language` (uz/ru), `notify`, `last_report_on` (the evening report goes once a day), `linked_at` |
| `staff_telegram_codes` | One-time code of the connect link | PK = `user_id` FK CASCADE, `code_hash` UNIQUE (SHA-256, the code itself is not stored), `expires_at` (10 minutes) |
| `doctors` | Doctor profile 1:1 with user | `user_id` UNIQUE FK RESTRICT, `specialty`, `room_number`, `work_schedule` jsonb, `is_available` |
| `doctor_services` | Doctor ⇄ service (M:N) | UNIQUE(`doctor_id`,`service_id`), CASCADE on both sides |
| `departments` | Service groups | `code` UNIQUE, `queue_prefix` UNIQUE (1–3 letters), `is_active`, `sort_order`, `issues_results` (its services end with a result file: laborant's pending list, bot QR on the receipt; LAB and UZI by default) |
| `services` | Billable services | `code` UNIQUE, `department_id` FK RESTRICT, `price` CHECK ≥ 0, `is_active` |
| `service_price_history` | Every price change | old/new price, `changed_by_id`, `changed_at` |
| `patients` | Patients | `patient_code` UNIQUE default `'P-' ‖ lpad(nextval('patient_code_seq'))`, trigram indexes on names/phone |
| `kiosk_requests` / `kiosk_request_items` | Self-registration from the touchscreen | `number` from `kiosk_request_number_seq` (starts at 1001), status NEW → IN_REVIEW → PROCESSED/CANCELLED, price snapshot per item |
| `contracts` | Organization contracts (payers of CONTRACT payments) | `contract_number` UNIQUE, `organization`, `start_date`/`end_date` (inclusive, CHECK end ≥ start, NULL = unbounded), `is_active` default true, contract file in the row: `file_name`, `file_mime`, `file_size`, `file_data` bytea (`select: false`), `clients_file_name`, `created_by_id` FK SET NULL, `updated_at`; `idx_payments_contract` on `payments(contract_id)` |
| `contract_clients` | Client list of an organization contract | `contract_id` FK CASCADE, `patient_id` FK CASCADE, `position` varchar(150), `note` varchar(300); UNIQUE (`contract_id`, `patient_id`), index on `patient_id`. A contract with no rows admits every patient |
| `guarantee_letters` | Guarantee letters and templates | `title`, `kind` enum `guarantee_letter_kind` (TEMPLATE/LETTER), `contract_id` FK SET NULL, `note`, `file_name`, `file_mime`, `file_size`, `file_data` bytea NOT NULL (`select: false`), `created_by_id` FK SET NULL; index (`kind`, `created_at`) and `contract_id` |
| `day_closures` | One row per closed clinic day | `date` UNIQUE (`uq_day_closures_date`), `total`, `payments_count`, `by_method` jsonb (`{CASH, CARD, TRANSFER, CONTRACT}`), `note`, `closed_by_id` FK RESTRICT, `closed_at`, `snapshot_payment_ids` / `snapshot_tx_ids` uuid[] (`select: false`: what the close saw — anything newer is `closedAfter`) |
| `day_closure_items` | Confirmed lines of a closure | `closure_id` FK CASCADE, `payment_id` FK RESTRICT, `payment_item_id` FK RESTRICT (null = payment-level line), `label`, `method` (`payment_method`), `amount` numeric(14,2) |
| `payments` | One checkout | `receipt_number` UNIQUE, `idempotency_key` UNIQUE, totals, `method` enum (CASH/CARD/TRANSFER/CONTRACT), `status` enum, CHECK amounts ≥ 0 and refunded ≤ paid. Edit trail: `edited_at`, `edited_by_id` (FK SET NULL), `edit_reason`. Soft delete: `deleted_at` (indexed `idx_payments_deleted_at`), `deleted_by_id` (FK SET NULL), `delete_reason` — every read of payments, items and movements filters `deleted_at IS NULL` |
| `payment_items` | Services on a payment | snapshots of `service_name`, `service_code`, `price`; `department_id`, `doctor_id` |
| `payment_transactions` | Every money movement | `type` PAYMENT/REFUND, `method`, `amount` CHECK > 0 — **revenue reports are computed from here** |
| `queue_counters` | Ticket number allocator | PK (`queue_date`, `prefix`), `last_number` |
| `queue_tickets` | Queue entries | UNIQUE(`queue_date`, `ticket_number`), status enum, `room_number` snapshot, `called_at`, `called_count`, `started_at`, `completed_at`, `appointment_at` (booked time, null = walk-in) |
| `appointments` | Advance bookings | `doctor_id` FK, `service_id`, `patient_id` (null: a caller, see `contact_name` / `contact_phone`), `starts_at` < `ends_at`, `status` BOOKED/ARRIVED/NO_SHOW/CANCELLED, `payment_id` once arrived. EXCLUDE constraint `ex_appointments_doctor_time`: BOOKED rows of a doctor never overlap (extension `btree_gist`) |
| `appointment_reminders` | Telegram reminders done; `sent_at` null = not needed or not delivered | PK (`appointment_id`, `kind` DAY/HOURS, `starts_at`), FK CASCADE |
| `doctor_booking_settings` / `doctor_schedule_exceptions` | How a doctor is booked; days off and days with other hours | PK `doctor_id`; PK (`doctor_id`, `day`) |
| `queue_ticket_services` | Services served under a ticket | links to `payment_items` |
| `visits` | Clinical encounter | `queue_ticket_id` UNIQUE, complaint / diagnosis / notes (texts from before `medical_notes`) |
| `medical_notes` | Doctor's note of a visit | `visit_id` UNIQUE, `status` DRAFT/SIGNED, `version`; a trigger refuses UPDATE and DELETE once signed |
| `medical_note_templates` | Ready texts for visit notes | `department_id` NULL = every department |
| `medical_note_addenda` | Additions to a signed note | a trigger refuses UPDATE and DELETE |
| `audit_logs` | Change journal | `action` enum (adds GRANT, REVOKE, DAY_CLOSE, DAY_REOPEN, IMPORT, UPLOAD, SYSTEM_UPDATE, BOT_ACCESS — a result found / sent by the Telegram bot without a verified phone, `user_id` NULL, VIEW — a medical record was opened, SIGN — a visit note was signed), `is_super_admin` (actor was a super admin → visible to super admins only), `module`, `entity`, `entity_id`, `old_value`/`new_value` jsonb (secrets stripped, images replaced by `[image]`), IP, UA |
| `login_history` | Login attempts | `is_super_admin` (same visibility flag), success/failure reason, IP, UA, parsed browser/OS/device, `logout_at` |
| `system_settings` | Key/value settings | `key` PK, `value` jsonb |
| `sampling_acts` | Samples taken at an organization's site | `act_number` UNIQUE (`0007/2026`, from `sampling_act_counters` per year), `contract_id` FK SET NULL, `organization` (snapshot), `object_name`, `sampled_at`, `delivered_at` CHECK ≥ `sampled_at`, sampler and site representative |
| `lab_samples` | One physical sample with a barcode | `barcode` UNIQUE, exactly one of `patient_id` / `sampling_act_id` (`chk_lab_samples_source`), `status`, times of each step, `reject_reason` |
| `lab_sample_objects` | What a site sample is | PK `sample_id` FK CASCADE, `position` in the act, `kind` (WATER/FOOD/AIR/SWAB/STERILITY/OTHER), name, sampling point, product and batch details |
| `requirement_sets` / `requirement_set_items` | Indicators and limits per kind of site sample, entered by the laboratory | `kind`, `name`, documents; items PK (`set_id`, `test_id`), `low` ≤ `high` CHECK, `text` (expected answer) |
| `test_protocols` | Result document of a site sample | `sample_id` UNIQUE FK RESTRICT, `protocol_number` UNIQUE (from `test_protocol_counters` per year), `revision`, `status` DRAFT/SUBMITTED/APPROVED, `verify_code` UNIQUE, `pdf` bytea (`select: false`); CHECK: approved rows have number, code, PDF and time |
| `test_protocol_values` | One indicator of a protocol | PK (`protocol_id`, `test_id`), snapshots of name, unit and limits, `value` as printed, `conforms` (null = not decided) |
| `requirement_set_services` / `test_protocol_services` | Lab services done per site sample, for reagent norms and the analyzer check | PK (`set_id` or `protocol_id`, `service_id`), `quantity` 1..100; protocol rows also `day` (indexed with `service_id`) and `stage` (last stage done, null = all) |
| `lab_organisms`, `lab_antibiotics`, `lab_organism_antibiotics` | The laboratory's bacteriology catalogs and the antibiotics tested per microorganism | names UNIQUE regardless of case, `is_active` |
| `lab_report_isolates` / `lab_isolate_sensitivities` | Microorganisms found in a lab report and their antibiotic sensitivity | name snapshots, `quantity` as written; `zone_mm`, `mic`, `category` S/I/R (chosen by the laboratory) |
| `lab_report_preliminaries` | Preliminary results as issued | `report_id` FK RESTRICT, `issued_at`, submitter and approver, `pdf` bytea (`select: false`) |
| `hygiene_programs` | Hygiene training programs with the organization's own rules | name UNIQUE regardless of case; `pass_percent`, `validity_months`, `certificate_title` nullable |
| `hygiene_groups` | One training of a group | `group_number` UNIQUE, copies of the program, `status` DRAFT/SUBMITTED/APPROVED |
| `hygiene_participants` | Participants, score, outcome and certificate | `certificate_number` UNIQUE, `valid_until`, `revoked_at` |
| `hygiene_counters` | Last group and certificate number per year | PK (`kind`, `year`) |
| `lab_findings` | Positive patient results and site samples that do not meet the requirement | `lab_report_id` / `test_protocol_id` UNIQUE FK SET NULL; exactly one of `patient_id`, `sample_id`; `items` jsonb, `changed_at`, `not_required_*`, `withdrawn_at` |
| `lab_finding_notifications` | Who was told about a finding | `finding_id` FK CASCADE, `recipient`, `channel`, `reference`, `notified_at`; one with `created_at` before the finding's `changed_at` is out of date |
| `lab_journals` | Layouts of registration journals | name UNIQUE regardless of case, `source`, `service_ids`, `columns` jsonb (`key`, `title`) |
| `lab_assays` | ELISA / PCR setups of the laboratory | name UNIQUE regardless of case, `test_id` FK RESTRICT, `reagent_id` FK SET NULL, `rules` jsonb (controls, cut-off, answers) |
| `lab_critical_alerts` | Critical values of a patient result | `lab_report_id` UNIQUE FK SET NULL; `items` jsonb (value and the limit it passed), `changed_at`, `withdrawn_at`; never deleted |
| `lab_critical_events` | What was done about a critical result | `kind` TELEGRAM / INFORMED / ACKNOWLEDGED, `recipient`, `happened_at`, `created_by_id` |
| `temperature_points` | Where the temperature is measured | `equipment_id` FK RESTRICT, `name` (chamber), `closed_on` |
| `temperature_schedules` | Range and expected readings from a day on | UNIQUE (`point_id`, `valid_from`); `low`, `high`, `shifts` and `weekdays` jsonb; empty `weekdays` = a pause |
| `temperature_readings` | One reading | UNIQUE (`point_id`, `day`, `shift`); `value` or `note` is required; `low`, `high` copied; `is_out`, `is_late`, `action`, `correct_reason` |
| `lab_disposals` | Entry of the disposal log | `number` serial UNIQUE; `method`, `conditions`, `needs_confirmation`, `confirmed_by_id`, `cancelled_at`; never deleted |
| `lab_disposal_items` | What was disposed of | `kind` SAMPLE / CULTURE / OTHER; `sample_id` FK RESTRICT; partial UNIQUE (`sample_id`) for an active SAMPLE |
| `lab_referrals` | Sample sent to another laboratory | `number` serial UNIQUE; `sample_id` FK RESTRICT; `due_on`, `received_at`, `document_number`, `cancelled_at`; `done_here` = reagents counted here too; partial index on `due_on` for awaited ones |
| `lab_referral_tests` | Indicators asked for | PK (`referral_id`, `test_id`) |
| `lab_runs` | One plate or amplification | `run_number` UNIQUE (`lab_run_counters`, per year), `rules` copied from the assay, `status`, `is_valid` set on completion, `kit_lot`, `cutoff`, `problems` jsonb |
| `lab_run_wells` | Wells of a run | UNIQUE (`run_id`, `position`) and (`run_id`, `sample_id`); exactly one of `control_code`, `sample_id`; `report_id` = the result the answer went to, or `transfer_skip` |
| `lab_results` | Lab / diagnostics result files given to a patient | `patient_id` FK RESTRICT, `queue_ticket_id` FK RESTRICT (null: a result from elsewhere; else the ticket's patient), `title` (default: the ticket's service names), `note` (shown to the patient), `file_name`, `file_mime`, `file_size`, `file_data` bytea NOT NULL (`select: false`), `created_by_id` FK SET NULL; indexes (`patient_id`, `created_at`) and `queue_ticket_id` |
| `telegram_chats` | Private chats with the lab results bot | `telegram_user_id` bigint UNIQUE, `chat_id` bigint, `username`, `language` (uz/ru), `phone` + `phone_tail` (last 9 digits, indexed) once the user shared **their own** contact, `verified_at`, `is_active` (false after the user blocked the bot), `last_seen_at`. No patient id is stored: a chat sees the patients whose **current** phone ends with `phone_tail` |
| `lab_result_deliveries` | A result sent to a chat | `lab_result_id` FK CASCADE, `telegram_chat_id` FK CASCADE, UNIQUE (`lab_result_id`, `telegram_chat_id`) — never sent twice, `message_ids` int[] (to take the message back when the result is deleted), `sent_at`, `error` |

### Account type vs. roles

`users.role` stays an enum, but it is the **account type** (`SUPER_ADMIN`, `STAFF`, `DOCTOR`, `KIOSK`): a doctor cabinet and a kiosk device
need different behaviour (own queue, no permissions) that a permission set cannot express. What a `STAFF`/`DOCTOR` may do comes from the
dynamic `roles` / `role_permissions` tables plus direct `user_permissions`. The 66 permission codes live in code
(`permissions.catalog.ts`); the database stores them as `varchar` and every read is filtered through the catalog, so no `permissions`
lookup table has to be kept in sync. Effective permissions are loaded on each authenticated request (see [roles-permissions.md](roles-permissions.md)).

## Indexes (hot paths)

| Query | Index |
|---|---|
| Login by login | `uq_users_login` |
| Patient search | GIN trigram on `lower(first_name)`, `lower(last_name)`, `phone`; btree on `phone`, `passport`, `created_at` |
| Doctor's queue today | `idx_queue_tickets_doctor_date_status (doctor_id, queue_date, status)` |
| Board / queue lists | `idx_queue_tickets_date_status (queue_date, status)` |
| Payment lists & reports | `payments (created_at)`, `(status)`, `(method)`, `(patient_id)`; `payment_items (payment_id / service_id / doctor_id / department_id)` |
| Revenue reports | `idx_payment_transactions_created_method (created_at, method)` |
| Kiosk inbox | `idx_kiosk_requests_status_created (status, created_at)` |
| Audit | `(created_at)`, `(user_id, created_at)`, `(entity, entity_id)`, `(module, action)`; visibility filter `is_super_admin = false` |
| Contracts | `uq_contract_clients_contract_patient (contract_id, patient_id)`, `idx_contract_clients_patient`, `idx_payments_contract`, `idx_guarantee_letters_kind_created`, `idx_guarantee_letters_contract` |
| Day close | `uq_day_closures_date`, `idx_day_closure_items_closure`, `idx_day_closure_items_payment`; soft-deleted payments `idx_payments_deleted_at`; `idx_users_role_id`, `uq_roles_name` |
| Login history | `(user_id, login_at)`, `(login_at)` |

## Referential integrity

Financial and clinical data use `ON DELETE RESTRICT` (payments, items, transactions, tickets, visits):
nothing that has ever been billed can disappear. Staff/departments/services are *deactivated*, never
deleted. Actor references (`created_by_id`, `changed_by_id`, `edited_by_id`, `deleted_by_id`, `granted_by_id`, audit `user_id`) use `ON DELETE SET NULL` (`day_closures.closed_by_id` is `RESTRICT`). A payment is never hard-deleted: "delete" sets `deleted_at` (tickets and visits keep their `RESTRICT` link). Day-closure lines reference payments with `RESTRICT`; `contract_clients` rows disappear with their contract or patient (CASCADE); `role_permissions` with their role.

## Transactions & locking

| Operation | Isolation / locks |
|---|---|
| Checkout (`POST /registrations`) | Single transaction: kiosk request `SELECT … FOR UPDATE` → patient insert → payment + items + transaction → per-doctor ticket numbers via counter upsert (row lock) → kiosk request PROCESSED → audit rows. Any error rolls back everything. |
| Ticket numbers | `INSERT INTO queue_counters … ON CONFLICT (queue_date, prefix) DO UPDATE SET last_number = last_number + 1 RETURNING last_number` — atomic, row-locked until commit. Prefixes are allocated in sorted order to avoid deadlocks. `UNIQUE(queue_date, ticket_number)` is the final guard. |
| Duplicate payment | `payments.idempotency_key` UNIQUE. The service first looks the key up; a concurrent duplicate hits the unique violation (Postgres waits for the first transaction), rolls back and returns the winner's result. |
| Payment top-up / refund / cancel | Payment row `FOR UPDATE`, status recomputed by `computePaymentState()`; every money movement is a `payment_transactions` row. |
| Queue transitions | Ticket row `FOR UPDATE`; state machine validated server-side; "one IN_PROGRESS per doctor" checked inside the transaction. |
| Kiosk claim | Request row `FOR UPDATE`; claim expires after 10 minutes. |
| Payment edit / delete | Payment row `FOR UPDATE`, then the per-day advisory lock (`day-close:<date>`, taken in sorted order), then tickets; `DayCloseService.assertOpen` rejects closed days (`DAY_CLOSED`). The edit corrects the single PAYMENT movement in place (date and author kept), so day and cash-flow reports stay exact. |
| Day close | Advisory lock per day; the close stores the ids of the payments and movements it saw, so later money is flagged `closedAfter`. A close and an edit of the same day serialize on the lock. |
| Role / grant changes | Role row `FOR UPDATE` while its permission set is replaced; target user row `FOR UPDATE` for a grant change. |
| Patient import | Bulk lock, de-duplication against the DB and the insert run in one transaction (`dryRun` only reads). |

Audit rows for these operations are written **with the same `EntityManager`**, so they commit or roll
back together with the business change.

## Migrations & seed

```bash
cd backend
npm run migration:generate -- src/database/migrations/<Name>   # after entity changes
npm run migration:run
npm run migration:revert
npm run seed                                                    # idempotent
```

In Docker the entrypoint runs `migration:run` (`RUN_MIGRATIONS=true`) and the seed (`RUN_SEED=true`).
All pending migrations run in one transaction (`migrationsTransactionMode: 'all'`): a failing migration rolls back completely, which the auto-update agent relies on.
The seed always creates `admin01` (SUPER_ADMIN) and `panel01` (KIOSK) plus the preset roles; `registrar01`, `manager01` and `doctor01`–`doctor05` only when `SEED_DEMO_DATA=true`. It only creates what is missing.

### Migration list (apply in this order)

| # | Migration | What it does |
|---|---|---|
| 1 | `1790797071549-InitialSchema` | Base schema: users, doctors, departments, services, patients, kiosk, payments, queue, visits, audit, login history, settings, contracts |
| 2 | `1792093000000-PatientContracts` | `patient_contracts`, `patient_contract_items`, `patient_contract_counters`, `patient_contract_usages`; `payments.patient_contract_id`, `queue_tickets.contract_usage_id`, `queue_ticket_services.contract_item_id` |
| 3 | `1793000000000-RolesPermissions` | `user_role` values renamed (`ADMIN` → `SUPER_ADMIN`, `REGISTRAR` → `STAFF`); new `audit_action` values; tables `roles`, `role_permissions`, `user_permissions`; `users.role_id`; `is_super_admin` on `audit_logs` and `login_history`; creates the Administrator and Registrator presets, attaches former registrars to Registrator and flags the history of former admins as super-admin-only |
| 4 | `1793000100000-PaymentTransferAndEdits` | `payment_method` value `TRANSFER`; `payments.edited_at/edited_by_id/edit_reason`, `deleted_at/deleted_by_id/delete_reason`, `idx_payments_deleted_at` |
| 5 | `1793000200000-DayClose` | `day_closures`, `day_closure_items` |
| 6 | `1793000300000-OrganizationContracts` | `contracts` columns (period, `is_active`, file, `clients_file_name`, `created_by_id`, `updated_at`, `chk_contracts_period`); `contract_clients`; `idx_payments_contract` |
| 7 | `1793000400000-GuaranteeLetters` | enum `guarantee_letter_kind`, `guarantee_letters` |
| 8 | `1793000500000-RoleGrantable` | Role-level delegation: role codes flagged `can_grant` |
| 9 | `1793000600000-AuditSuperAdminOnly` | The audit log became super-admin-only: AUDIT_VIEW codes and grants removed |
| 10 | `1793000700000-WebsiteArticles` | `website_articles`; WEBSITE_MANAGE for the Administrator preset |
| 11 | `1793000800000-WebsiteVideoSettings` | Article video, per-article expiry; WEBSITE_SETTINGS for the Administrator preset |
| 12 | `1793000900000-WebsiteVideoQualities` | Website video qualities, processing status / progress |
| 13 | `1793001100000-WebsiteArticleImages` | Article picture gallery (`images` jsonb) |
| 14 | `1793002600000-LabResultsTelegram` | `lab_results`, `telegram_chats`, `lab_result_deliveries`; `departments.issues_results` (on for LAB and UZI); `audit_action` value `BOT_ACCESS`; LAB_RESULTS_VIEW / LAB_RESULTS_MANAGE for the Administrator preset |
| … | `1793004300000-Branches` | `branches`, `geo_regions`, `geo_units`; `branch_id`, trigger and row-level security on every branch table, role `clinika_app` — see [branches.md](branches.md) |
| – | `1793007000000-StaffTwoFactor` | The three two-factor tables; `login_challenges.method` (`TELEGRAM` / `APP`), `code_hash` nullable |
| – | `1793007200000-StaffBot` | `staff_telegram_links`, `staff_telegram_codes` — see [telegram-bots.md](telegram-bots.md) |

Enum values added by migrations (`TRANSFER`, new audit actions) are never dropped by `down` — PostgreSQL cannot remove an enum value.

## Bemor shartnomalari

| Jadval | Asosiy ustunlar |
|---|---|
| `patient_contracts` | `contract_number` (UNIQUE, `IS-YYYY/NNNN`), `patient_id`, `diagnosis`, `status` (DRAFT/ACTIVE/COMPLETED/CANCELLED), `total_amount`, `paid_amount` (sof), `payment_status` (UNPAID/PARTIAL/PAID), `allow_credit`, `payer_contract_id → contracts` (faqat mavjud faol tashkilot shartnomasi; erkin matndan avtomatik yaratish olib tashlangan), `valid_until`, `payment_terms`, `verification_token` (UNIQUE), `cancel_reason`, `activated_at`, `completed_at`, `cancelled_at` |
| `patient_contract_items` | `contract_id`, `service_id` (shartnomada UNIQUE), `doctor_id`, `service_name/code` (snapshot), `quantity`, `catalog_price`, `price_at_moment` (≤ katalog), `used_quantity` (≤ quantity), `payment_item_id` |
| `patient_contract_counters` | `year` PK, `last_number` — atomik raqamlash |
| `patient_contract_usages` | `contract_id`, `idempotency_key` (UNIQUE) — talon berish operatsiyalari |

Qo‘shimcha ustunlar: `payments.patient_contract_id` (UNIQUE), `queue_tickets.contract_usage_id`, `queue_ticket_services.contract_item_id`.
Talon bekor qilinsa `used_quantity` qaytariladi (`contract-usage-release.ts`).
