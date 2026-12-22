# Test protocols (results of site samples)

The result of a [site sample](sampling-acts.md) is a **test protocol**: every indicator with its requirement, the measured
value and whether it conforms.

## Set-up

1. `Laboratory → Test catalog`: add the indicators (name, unit, number / choice / text).
2. In the same tab, `Requirements for site samples`: make a list per kind of sample and use, with the normative document it
   comes from and the limits (`LAB_TESTS_MANAGE`). **The application ships no limits.** The laboratory enters them
   from the documents it works by.
3. `Settings → Laboratory and control`: the accreditation certificate, if it should be printed.

## Flow

1. `Laboratory → Protocols` lists accepted samples without a protocol. `Start protocol` copies the indicators and limits of
   the chosen list; the sample moves to "in analysis" (`LAB_REPORTS_ENTER`).
2. Enter every result, the test dates and conditions, and send it for approval.
3. Another person with `LAB_REPORTS_APPROVE` approves it or returns it with a reason. Approval gives the number
   (`0007/2026`, counted per year), the QR code and the stored PDF, and the sample becomes ready.
4. An approved protocol can be revoked with a reason. The QR code of printed copies stops being valid. The number stays, and
   the next approval prints the revision.

## Conformity

- Limits are inclusive: "not less than", "not more than", or both. For a choice or text the expected answer is compared.
- `<0.01` and `>300` are accepted for numbers. They are judged only when the bound decides it: `<0.01` conforms to "not more
  than 0.05", while `<0.1` does not decide it and prints "—".
- Without a requirement the row prints "—". The application draws no overall conclusion.

## Form

The fields follow the food test protocol of the Cabinet of Ministers
[Resolution No. 720 of 13 November 2025](https://lex.uz/docs/7840540) (annex 5). The laboratory should confirm the
printed layout, and whether water, air, swabs and sterility use another form.

## Rules

- One protocol per sample. A sample with a protocol cannot be rejected; delete the draft first.
- The limits are a copy: editing a list later does not change a started protocol.
- An approved PDF is stored and always printed as issued.
- The public QR page shows the number, date, organization, sample name and approver, never the results.

## Reagents

- A requirement list names the lab services done per sample and how many (`Services performed`). Only services with
  reagent norms or an analyzer are offered. Starting a protocol copies them, counted on that day. While the protocol
  is a draft the laboratory can change them: a repeated analysis, one not done, or the last stage reached.
- They are counted like registered patient tests by the daily norm write-off, the per-staff and per-analysis reports
  (for whoever started the analysis) and the analyzer check. See [warehouse-norms.md](warehouse-norms.md).
- A change after the day was written off needs a reason, is recounted at once and is reported to the security chat
  (`SITE_TESTS_CHANGED`). Lines older than 31 days cannot be changed.
- Deleting a draft stops counting its analyses and gives back what was written off. Revoking a protocol changes nothing.
- A list without services writes nothing off, as before.
