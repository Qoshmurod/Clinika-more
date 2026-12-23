# Warehouse expense logic (lab norms)

How the lab warehouse is written off in Clinica Full. Built on the existing `lab-control` module
(reagent norms, daily deduction, two-person stock counts, approved write-offs). Source: the Virology and
Bacteriology (Muborak district) workbooks from 21.12.2026.

## Rule

Expenses are not entered by hand. Each lab service has a **norm**: which items one analysis uses, and how much.

```
write-off = norm per analysis × (patient tests + site sample tests + control runs)
expected closing = opening + receipts − write-offs
```

A physical count (`Stock counts` tab, two people) shows the difference between the shelf and the calculated
stock. A shortage is the anti-theft signal.

## Norms

- `Lab control → Reagent use → Reagent use per test`. Needs `REAGENT_NORMS_MANAGE`.
- Up to 6 decimals, so fractions of a kit work (0.008 набор = one kit for 125 tests).
- **Culture media (bacteriology)**: enter liters of prepared medium per test and grams of dry powder per liter.
  The stock item is the dry powder in `g` or `kg`; the per-test amount is `liters × g/l` (÷ 1000 for kg).
  Example: Eijkman lactose broth 0.035 l × 28.5 g/l = 0.000998 kg per test. The same medium used by several
  tests is one stock item; each service has its own norm line for it.
  Note: the workbook column "Расход жами мл" actually holds liters (0.035 × 6 = 0.21 l); the formula
  `kg = l × g/l ÷ 1000` only holds with liters.
- Every change is audit-logged (old and new values). Changing an existing norm is reported to the security
  Telegram chat (`NORM_CHANGED`), because a raised norm can hide stolen reagent.

## Control runs (nazorat)

- `Lab control → Control runs`. Needs `CONTROL_RUNS_ENTER`. Only services with norms are offered.
- Kit controls, calibrators and QC samples consume reagent like patient tests; the daily deduction counts them.
- Entries for today are the normal case. An entry for a past day that was already deducted is deducted at once
  and reported to the security chat (`CONTROL_RUNS_LATE`): fake late control runs are the easiest way to cover
  a theft.
- An entry can be cancelled (reason required, author only) only until its day is deducted. After that, fix
  differences with a stock count. Cancellations are reported (`CONTROL_RUNS_CANCELLED`).
- Entries further back than 31 days or in the future are refused.

## Deduction

- Runs hourly for finished days (and on `Calculate now`). One row per reagent and day in `reagent_norm_runs`
  makes it idempotent.
- The exact expected use is stored with 6 decimals; the stock moves in 3 decimals. Each deduction takes
  `round(Σ exact expected) − Σ already taken`, so small daily amounts (0.0001 kg of medium) are never lost to
  rounding.
- If the stock is short, only what exists is taken and the rest is a `shortfall` (alerted).

## Yearly balance and Excel

- `Lab control → Stock balance (year)`, `GET /lab-control/reagents/balance?year=&departmentId=`. Needs
  `CONTROL_REPORTS_VIEW`.
- Per item: opening stock, receipts per month (Jan–Dec), usage per month (norms, by hand, write-offs), count
  differences and closing stock, like the `reaktiv` / `умумий матириаллар` sheets. Closing equals the real stock.
- Norm usage is booked the day after the tests, so tests of 31 December appear in January.
- `GET /lab-control/reagents/balance/export` returns `ombor-qoldiq-YYYY.xlsx` (sheets `Kirim` and `Chiqim`);
  each export is audit-logged.

## Norm import from the workbooks

`Lab control → Reagent use → Import from Excel` (permission `REAGENT_NORMS_MANAGE`).

1. **Preview** (`POST /lab-control/norms/import/preview`, multipart `file`, xlsx / xls): every sheet is read in the
   sandboxed parser worker (same size, row and zip limits as other uploads, at most 40 sheets). Nothing is written.
   Two layouts are recognised:
   - standard tables (`материал сарфи меъёри`, `ПЦР гепатит`, the staff sheets): header «Перечень / Ед. измер. /
     Количество»; a numbered row starts an analysis, its materials follow until «Итого»;
   - culture media (bacteriology `Озика мухут`): header «1 Анализ расходи литр» + «1000мл сувдаги сўхой препарат»; a text-only
     row is the test type, rows below it are media with liters per analysis and g/L. The «Расход жами мл» column is
     really liters and is not used.
   Identical blocks on several sheets (the 12 monthly sheets) are shown once. Each block gets a suggested service
   (name or Russian name) and each line a suggested reagent (exact name, else word overlap). Warnings: `MEDIUM_UNIT`
   (medium on a reagent not kept in g / kg), `UNIT_DIFFERS`, `LITERS_SUSPICIOUS` (> 2 L per analysis, e.g. the January
   «Определение протеев» typo of 40 L), `ROUNDED` (> 6 decimals).
2. **Apply** (`POST /lab-control/norms/import/apply`): the person sends only what they ticked, per service `merge`
   (add / update) or `replace`. The server validates every line again, writes all services in one transaction (one bad
   line rolls back everything), audit-logs each service like a manual edit plus one `IMPORT` entry with the file name
   and sha256, and sends one `NORM_CHANGED` alert when existing norms changed.

Reagents are not created by the import: create missing ones in Reagent stock first, then pick them in the preview.

## Per-staff report

`Lab control → By staff` and `GET /lab-control/reagents/staff-usage?dateFrom&dateTo&departmentId` (≤ 1 year,
`CONTROL_REPORTS_VIEW`), Excel via `/export` (summary sheet + one sheet per person, audit-logged).
An analysis counts for whoever started its sample's analysis (or marked it ready); without a sample, the ticket's
doctor. A control run counts for whoever entered it. Used = current norm × (analyses + controls), so a period before a
norm change is an estimate; the stock itself is still deducted by the daily runs above.

## Batches and expiry dates

- A receipt (`IN`) may carry `expiresOn` (and an optional `lotNumber`); that records a batch (`reagent_lots`). An
  already expired batch is refused (`LOT_EXPIRED`). Stock received without a date stays "untracked".
- Every decrease (manual use, norm deduction, approved write-off, negative count difference) takes from the batches
  first-expired-first-out. A write-off request may name a batch (`lotId`, e.g. an expired one); on approval that batch
  is taken first.
- `GET /reagents/:id/lots`, `GET /reagents/expiring?days=30`; the reagent list shows the next expiry and a banner.
- Hourly check: one Telegram message lists batches that newly reached "expires within 30 days" or "expired" (once per
  batch and level).

## Reports in the workbook layout

The Excel files follow the labs' signed workbooks. Every sheet has the approval block («Tasdiqlayman», organisation
and director from the clinic settings, blank date line) at the top right and the lab head's signature at the end.

- **Prices.** A receipt (IN) can carry the price of one unit (`unitPrice`, so‘m, 2 decimals, audit-logged). A
  report's price is the weighted average of the priced receipts up to its end; sums = quantity × price. Items without
  a priced receipt show empty sums.
- **Yearly** (`GET lab-control/reagents/balance/export`): «Yillik» (price, opening / receipts / usage / closing as
  quantity and sum, count differences, «Jami»), «Kirim» (receipts by month), «Chiqim» (usage by month and kind).
- **Monthly** (`GET lab-control/reagents/balance/monthly[/export]`): «Oylik» (as «Yillik» for one month), «Kunlik
  sarf» (usage per day 1..31), «Tahlillar bo‘yicha» (per analysis: reagent, per-test use, medium liters and g/L,
  analyses, controls, total; totals per reagent). Usage is by movement date: norm use is booked the day after the tests.
- **Per staff** (`GET lab-control/reagents/staff-usage/export`): per person, analysis × month with a «tahlil» and a
  «nazorat» row, «Jami» and «Jami K/A» (analyses + controls), then the norm use per reagent.
- Not covered: time norms and service cost calculation («вакт меъёри»).

## Analysis stages

Some analyses (bacteriology) run in ordered stages, and a result at an early stage means the later stages are never
done, so their media are not used. Example for Salmonella: 1 enrichment (peptone water, selenite), 2 plating (SS agar,
bismuth sulfite, Endo), 3 confirmation (Kligler, Simmons citrate, biochemistry).

- **Set-up.** In the norm editor a service gets 2..10 named stages (`reagent_norm_stages`) and each norm line a stage
  (`reagent_norms.stage`). Fewer than 2 stages means no stages: every line is back on stage 1 and the service works as
  before. Saved through the same permission-gated, audit-logged norm save; a stage change is listed in `NORM_CHANGED`.
- **Marking.** On the «Bosqichlar» tab (`CONTROL_RUNS_ENTER`) the lab marks, per registered test, the last stage done
  (`lab_stage_stops`, one row per ticket service line). An unmarked test counts every stage.
- **Deduction.** A norm line of stage *s* counts only the tests whose mark is ≥ *s* (`STAGE_REACHED_SQL`). Control runs
  always count every stage. A test another laboratory does counts only up to its mark, or not at all without one
  ([lab-referrals.md](lab-referrals.md#reagents)). The per-staff, monthly and yearly reports use the same rule.
- **Late changes.** Marks are allowed up to 31 days back. Changing or removing an existing mark needs a reason. When the
  day was already deducted, the day is recounted at once: extra use is taken from stock, and use that is no longer due
  first clears the day's shortfall and the rest goes back to stock as an `IN` movement with source `NORM` (reports
  treat it as negative use, not a receipt). Every mark is audit-logged (`LabStageStop`), and a changed or removed mark,
  or one set after the deduction, sends `STAGE_STOP_CHANGED` to the security chat.

## Site samples

The analyses of water, food, air and other site samples come from their test protocols (`test_protocol_services`,
`SITE_TESTS_FROM_SQL`), counted on the day the protocol was started. The last stage done is chosen in the protocol, not on
the «Bosqichlar» tab. See [test-protocols.md](test-protocols.md#reagents).
