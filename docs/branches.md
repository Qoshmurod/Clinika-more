# Branches

One installation serves a network of clinics. Every patient, payment, queue ticket, contract, result and stock movement
belongs to exactly one branch, and people of one branch cannot see or change the data of another.

## Who sees what

| Account | Branch | Sees | Can change |
|---|---|---|---|
| Super admin | none (head office) | all branches, or the one chosen in the sidebar | everything; branch data only inside a chosen branch |
| Staff without a branch | none (head office) | same, limited by their permissions | same, limited by their permissions |
| Staff with a branch | one | that branch | that branch |
| Doctor, kiosk | always one | that branch | that branch |

- **All branches** is a reading mode: lists show a Branch column and reports add everything up. To register a patient,
  take a payment or close a day, choose a branch first (`BRANCH_REQUIRED` otherwise).
- **Shared by the network**: departments, services and prices, packages, lab tests, organisms and
  antibiotics, laboratory journal forms, requirement sets, hygiene training programs, visit note templates, roles, the
  two-factor rule, settings and the website. Only the head office changes them (`HEAD_OFFICE_ONLY` for others).
- **A patient belongs to the branch that registered them.** The same person visiting two branches has two cards. This
  keeps medical data inside the branch that is responsible for it.
- **Online booking (Telegram bot):** when doctors of several branches take bookings, the bot asks for the branch first and shows
  its address. The limit of three bookings per phone number is counted in each branch.
- **Online payments and SMS:** one Payme / Click merchant and one Eskiz account serve the whole network. A payment is found by its
  order number and booked in its own branch; an SMS carries the name and phone of the patient's branch.
- Doctors cannot be moved to another branch, because their visits stay where they were. Create a new account there.
- Closing a branch keeps its data and locks its employees out. The main branch cannot be closed.
- With a single branch the interface looks the same as before branches existed.

## Setting up

1. Sign in as a super admin and open **Branches** (`/admin/branches`): name, code (`SAM-1`), region, district, address, phone.
2. In **Staff**, create the employees and the kiosk account and pick their branch. Create the doctors there too.
3. Open the queue screen of the branch as `/display?branch=CODE` (the monitor icon in the list has the link). Without a code
   the screen asks for one as soon as there is more than one open branch.

## How isolation works

Isolation is done by PostgreSQL row-level security, not by filters in the code, so a forgotten `WHERE` cannot leak data.

- The API connects with its usual user. A superuser would bypass row-level security, so the connection switches to the role `clinika_app`.
- `BranchScopeGuard` decides the scope of each request. Every database connection receives it at checkout
  (`app.scope`, `app.branch_id`, `app.head_office`). **Without a scope no rows are visible.**
- The trigger `branch_guard` fills `branch_id` on insert and rejects rows whose parents are in another branch.
- Realtime rooms are per branch: `board:<branch>`, `perm:CODE:<branch>`; the head office listens to `perm:CODE:all`.

| Handler decorator | Meaning |
|---|---|
| none | reads in any scope, changes need a branch |
| `@AnyBranch()` | changes work in the "all" scope too (users, roles, branches, profile, auth) |
| `@BranchRequired()` | reads need a branch too (day close, reagents, lab control, contract documents, temperature log, ELISA / PCR runs, referrals, disposals, journals) |
| `@HeadOfficeOnly()` | network-wide data; branch employees get 403 |
| `@SystemScope()` | public endpoint that has to look in every branch (sign-in, verification of printed documents, payment provider callbacks) |

Background jobs have no request: wrap them in `runInBranch(id, …)` or `runAsSystem(…)`.

**Adding a table:** list it in a branch list or in `NETWORK_TABLES` (`backend/src/database/reference/branch-tables.ts`)
and give a branch table the same column, trigger and policy in its own migration. `branches.smoke.mjs` fails for a table that is
in neither list.

## Upgrading an existing clinic

Migration `1793004300000-Branches` changes the schema only by adding to it; no rows are deleted.

- All existing data goes to the main branch (`MAIN`, "Asosiy filial"); rename it in **Branches**.
- Super admins become head office. So do employees who hold a network-wide permission (`SERVICES_MANAGE`,
  `LAB_TESTS_MANAGE`, `WEBSITE_MANAGE`, `WEBSITE_SETTINGS`, `PAYMENT_VALIDITY_SET`, `SYSTEM_UPDATE`), so that nobody loses
  access. **Review them in Staff before opening a second branch**: head office accounts see every branch.
- Everyone else goes to the main branch.

`1793007100000-BranchModules` does the same for the later modules (appointments, visit notes, online payments, SMS, laboratory
journals, hygiene training). Both work whether or not the database already has those modules.

`MEDICAL_TEMPLATES_MANAGE` works only for head office accounts. An employee of a branch who holds it cannot edit templates until the
branch is cleared in **Staff**; that also lets them see every branch, so nobody is moved automatically.

**Rolling back.** The previous version does not work on the new schema (its queue counter conflicts with the new key). Restore
the backup taken before the update, or run `migration:revert` before starting the old version. The revert works only while
there is one branch; it stops otherwise rather than mix the data.

## Operations

- **Connection pooler:** the scope is a session setting. PgBouncer in *transaction* mode is not supported; use session mode or none.
- **Restoring to a new server:** the role `clinika_app` must exist first. `docker/postgres/init.sql` creates it.
- **Backups:** run `pg_dump` as a superuser (the Docker setup does). A database owner that is not a superuser is under
  row-level security too, and `pg_dump` stops with an error instead of writing a partial file.
- **Manual SQL:** in `psql` as a non-superuser run `SELECT set_config('app.scope', 'all', false);` first, or tables look empty.
- **Database user of the API:** a superuser (Docker default) or an ordinary owner of the database. Row-level security is forced for the owner,
  so both are isolated the same way.

## Regions, districts and cities

`geo_regions` and `geo_units` hold 14 regions (Karakalpakstan and Tashkent city included), 175 districts and 31 cities of
regional subordination. They are used in branch and patient addresses. The names are in Uzbek (Latin, Cyrillic) and Russian.

Source: National Statistics Committee, indicator 2.01.02.0001, last modified 2026-11-12
([PDF](https://api.siat.stat.uz/media/uploads/sdmx/sdmx_data_246.pdf)). Cyrillic names are transliterated from the Latin ones.
The Russian name of Uychi district is ours, because the source has none.

Known limits, as of December 2026:

- **Samarqand district** is still in the official list, although the Senate decided on 8 August 2026 to abolish it. No effective date
  was found, so it is kept.
- **Yangi Toshkent** received its own administration in November 2026, but its status is not settled. It is not included.
- **Davlatobod and Yangi Namangan**, districts inside Namangan city, are not in the source list. They are not included.
- **Mahallas and SOATO / MHOBT codes** are not included: no source could be verified. The street and mahalla go into the address line.

To change the list, write a migration: add new units with new ids, and set `is_active = false` for abolished ones. Never reuse
an id, old addresses point to it.
